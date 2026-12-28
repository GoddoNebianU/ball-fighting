const TOKEN = "bf_session_token";
const ROOM = "bf_session_room";

// Keep reconnects working in memory when the browser denies storage.
export class RoomSession {
  token: string | null = null;
  roomId: string | null = null;
  constructor(
    private readonly storage: () => Pick<
      Storage,
      "getItem" | "setItem" | "removeItem"
    > = () => sessionStorage,
  ) {
    try {
      const store = this.storage();
      this.token = store.getItem(TOKEN);
      this.roomId = store.getItem(ROOM);
    } catch {
      /* Storage is optional. */
    }
  }
  save(token: string, roomId: string) {
    this.token = token;
    this.roomId = roomId;
    try {
      const store = this.storage();
      store.setItem(ROOM, roomId);
      store.setItem(TOKEN, token);
    } catch {
      /* The in-memory session remains valid. */
    }
  }
  clear() {
    this.token = this.roomId = null;
    try {
      const store = this.storage();
      store.removeItem(TOKEN);
      store.removeItem(ROOM);
    } catch {
      /* No persistent storage. */
    }
  }
}
