const STORAGE_NAME_KEY = "bf_player_name";
export const PLAYER_NAME_MAX = 16;
export function loadPlayerName(): string {
  try {
    const stored = localStorage.getItem(STORAGE_NAME_KEY);
    if (stored && stored.trim().length > 0) {
      return stored.trim().slice(0, PLAYER_NAME_MAX);
    }
  } catch (error) {
    console.warn("[LobbyScreen] 无法读取本地玩家名", error);
  }

  const name = `Player${Math.floor(1000 + Math.random() * 9000)}`;
  persistPlayerName(name);
  return name;
}

export function persistPlayerName(name: string): void {
  try {
    localStorage.setItem(STORAGE_NAME_KEY, name);
  } catch (error) {
    console.warn("[LobbyScreen] 无法保存本地玩家名", error);
  }
}
