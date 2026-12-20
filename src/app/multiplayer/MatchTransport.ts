import {
  SERVER_EVENTS,
  type InputPayload,
  type TransportOffer,
} from "@shared/net/protocol";

// Retain a small reordering window. A missing fragment never holds up a newer frame.
export class SnapshotFrames {
  private latest = 0;
  private readonly pending = new Map<number, Map<number, Uint8Array>>();
  private readonly decoder = new TextDecoder();

  public add(packet: Uint8Array): string | null {
    if (packet.length <= 6 || packet.length > 1106) return null;
    const id = new DataView(packet.buffer, packet.byteOffset, 4).getUint32(0);
    const index = packet[4],
      count = packet[5];
    if (id <= this.latest || index >= count || count > 56) return null;
    for (const key of this.pending.keys()) {
      if (key >= id + 4) return null;
      if (key + 4 <= id) this.pending.delete(key);
    }
    const parts = this.pending.get(id) ?? new Map<number, Uint8Array>();
    this.pending.set(id, parts);
    parts.set(index, packet.subarray(6));
    if (parts.size !== count) return null;
    const bytes = new Uint8Array(count * 1100);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const part = parts.get(i);
      if (!part) return null;
      bytes.set(part, offset);
      offset += part.length;
    }
    this.latest = id;
    for (const key of this.pending.keys())
      if (key <= id) this.pending.delete(key);
    return this.decoder.decode(bytes.subarray(0, offset));
  }
}

type Wire = { event: string; data: unknown };
export type EventRecord = [number, Wire];

export class MatchTransport {
  private transport?: WebTransport;
  private writer?: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>;
  private readonly encoder = new TextEncoder();
  private readonly frames = new SnapshotFrames();
  private timer?: number;
  private lastFrame = performance.now();
  private missedProbes = 0;
  private ready = false;
  private ack = 0;

  constructor(
    private readonly receive: (event: string, data: unknown) => void,
    private readonly fallback: () => void,
  ) {}

  public async open(host: string, offer: TransportOffer) {
    try {
      const transport = new WebTransport(
        `https://${host}:${offer.port}${offer.path}`,
        {
          serverCertificateHashes: [
            { algorithm: "sha-256", value: new Uint8Array(offer.hash) },
          ],
          requireUnreliable: true,
        },
      );
      this.transport = transport;
      void transport.closed.then(this.fail, this.fail);
      // Count probes actually sent. A blocked main thread during arena
      // initialization is not a series of lost round trips.
      this.timer = window.setInterval(() => {
        const stale = performance.now() - this.lastFrame;
        if (
          stale > 3000 ||
          (this.ready && (this.missedProbes >= 4 || stale > 1000))
        ) {
          this.fail();
        } else this.probe();
      }, 200);
      await transport.ready;
      if (!this.transport) return;
      transport.datagrams.incomingHighWaterMark = 128;
      transport.datagrams.outgoingMaxAge = 80;
      this.writer = transport.datagrams.writable.getWriter();
      this.probe();
      await Promise.race([
        this.readEvents(transport),
        this.readFrames(transport),
      ]);
      this.fail();
    } catch {
      this.fail();
    }
  }

  private probe() {
    if (!this.writer) return;
    this.missedProbes++;
    void this.writer
      .write(
        this.encoder.encode(
          JSON.stringify({ ack: this.ack, ready: this.ready }),
        ),
      )
      .catch(this.fail);
  }

  public input(payload: InputPayload): boolean {
    if (!this.ready || !this.writer) return false;
    if ((this.writer.desiredSize ?? 0) <= 0) return false;
    void this.writer
      .write(this.encoder.encode(JSON.stringify(payload)))
      .catch(this.fail);
    return true;
  }

  private async readFrames(transport: WebTransport) {
    const reader = transport.datagrams.readable.getReader();
    while (this.transport) {
      const { value, done } = await reader.read();
      if (done || !this.transport) return;
      if (value.length === 1 && value[0] === 0) {
        this.missedProbes = 0;
        if (!this.ready) {
          this.ready = true;
          this.lastFrame = performance.now();
          this.probe();
        }
        continue;
      }
      const frame = this.frames.add(value);
      if (!frame) continue;
      const message = JSON.parse(frame) as Wire;
      if (message.event !== SERVER_EVENTS.gameSnapshot) return;
      this.lastFrame = performance.now();
      this.receive(message.event, message.data);
    }
  }

  private async readEvents(transport: WebTransport) {
    const { value, done } = await transport.incomingUnidirectionalStreams
      .getReader()
      .read();
    if (done || !this.transport) return;
    const reader = value.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (this.transport) {
      const chunk = await reader.read();
      if (chunk.done || !this.transport) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) this.event(JSON.parse(line));
    }
  }

  // WS replay can race the final QUIC read. Keep the cursor after close.
  public event([seq, message]: EventRecord) {
    if (seq !== this.ack + 1 || message.event !== SERVER_EVENTS.gameEvents)
      return;
    this.ack = seq;
    this.receive(message.event, message.data);
  }

  private readonly fail = () => {
    if (!this.transport) return;
    this.close();
    this.fallback();
  };

  public close() {
    window.clearInterval(this.timer);
    this.ready = false;
    this.writer = undefined;
    this.transport?.close();
    this.transport = undefined;
  }
}
