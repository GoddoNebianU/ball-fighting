import { inject, pageview } from "@vercel/analytics";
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

// Keep invitation IDs, query strings and fragments out of pageview URLs.
export function analyticsPath(url: URL): string | null {
  if (invitedRoom(url)) {
    return /\/play\/?$/.test(url.pathname) ? "/rooms/[id]/play" : "/rooms/[id]";
  }
  if (url.pathname === "/") return "/";
  return /^\/rooms\/?$/.test(url.pathname) ? "/rooms" : null;
}

let lastPage: string | null = null;

export function recordPage(url: URL): void {
  if (!import.meta.env.PROD || import.meta.env.VITE_PLATFORM !== "web") return;
  if (
    url.hostname !== "bf.lernu.cc" &&
    url.hostname !== "hansolo.best" &&
    !url.hostname.endsWith(".vercel.app")
  )
    return;
  const path = analyticsPath(url);
  if (!path || path === lastPage) return;
  // Navigation uses replaceState, so both initial and in-game views are explicit.
  if (!lastPage) {
    inject({
      // The tunnel may still cache the old SPA fallback at the unversioned URL.
      scriptSrc: "/_vercel/insights/script.js?v=2",
      disableAutoTrack: true,
      beforeSend(event) {
        const { origin, pathname } = new URL(event.url);
        return { ...event, url: origin + pathname };
      },
    });
  }
  lastPage = path;
  pageview({ path });
}

export function showPath(path: string): void {
  if (isCrazyGamesBuild()) return;
  const url = new URL(location.href);
  if (url.pathname === path && !url.searchParams.has("room")) return;
  url.pathname = path;
  url.searchParams.delete("room");
  history.replaceState(history.state, "", url);
  recordPage(url);
}
