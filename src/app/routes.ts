import { isCrazyGamesBuild } from "./platform/config";

const roomPath = /^\/rooms\/(room_[A-Za-z0-9_-]{1,32})(?:\/play)?\/?$/;

export function invitedRoom(url: URL): string | null {
  const legacy = url.searchParams.get("room");
  return (
    roomPath.exec(url.pathname)?.[1] ??
    (legacy && /^room_[A-Za-z0-9_-]{1,32}$/.test(legacy) ? legacy : null)
  );
}

export function roomPathFor(id: string, playing = false): string {
  return "/rooms/" + encodeURIComponent(id) + (playing ? "/play" : "");
}

export function showPath(path: string): void {
  if (isCrazyGamesBuild()) return;
  const url = new URL(location.href);
  if (url.pathname === path && !url.searchParams.has("room")) return;
  url.pathname = path;
  url.searchParams.delete("room");
  history.replaceState(history.state, "", url);
}
