export interface PlatformSettings {
  disableChat: boolean;
  muteAudio: boolean;
}

export interface PlatformRoomUpdate {
  roomId: string;
  isJoinable: boolean;
  inviteParams: Record<string, string>;
}

export interface PlatformAdapter {
  readonly isActive: boolean;
  init(): Promise<void>;
  readonly username: string | null;
  readonly settings: PlatformSettings;
  isInstantMultiplayer(): boolean;
  consumeStartupInvite(): Record<string, string> | null;
  onJoinRequest(listener: (params: Record<string, string>) => void): () => void;
  updateRoom(state: PlatformRoomUpdate): void;
  leftRoom(): void;
  inviteLink(params: Record<string, string>): string | null;
  onSettingsChange(listener: (settings: PlatformSettings) => void): () => void;
  gameplayStart(): void;
  gameplayStop(): void;
}
