export interface CrazyGamesSettings {
  disableChat?: boolean;
  muteAudio?: boolean;
}

export interface CrazyGamesRoomUpdate {
  roomId?: string;
  isJoinable?: boolean;
  inviteParams?: Record<string, string>;
}

export interface CrazyGamesGame {
  settings?: CrazyGamesSettings;
  isInstantMultiplayer?: boolean;
  inviteParams?: Record<string, string> | null;
  updateRoom?(input: CrazyGamesRoomUpdate): void;
  leftRoom?(): void;
  inviteLink?(params: Record<string, string>): string;
  addJoinRoomListener?(
    listener: (params: Record<string, string>) => void,
  ): void;
  removeJoinRoomListener?(
    listener: (params: Record<string, string>) => void,
  ): void;
  addSettingsChangeListener?(
    listener: (settings: CrazyGamesSettings) => void,
  ): void;
  removeSettingsChangeListener?(
    listener: (settings: CrazyGamesSettings) => void,
  ): void;
  gameplayStart?(): void;
  gameplayStop?(): void;
}

export interface CrazyGamesUser {
  isUserAccountAvailable?: boolean;
  getUser?(): Promise<{ username?: string } | null>;
}

export interface CrazyGamesSdk {
  init(): Promise<void>;
  game: CrazyGamesGame;
  user?: CrazyGamesUser;
}

declare global {
  interface Window {
    CrazyGames?: { SDK?: CrazyGamesSdk };
  }
}
