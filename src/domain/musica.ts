/** Apps de música que a barra controla (os mesmos ids do módulo nativo kargo-spotify). */
export type Player = 'spotify' | 'ytmusic';

export const PLAYER_NAME: Record<Player, string> = { spotify: 'Spotify', ytmusic: 'YouTube Music' };

/** O que o celular conta sobre a música (vem do módulo nativo kargo-spotify). */
export interface MusicState {
  installed: Player[];
  /** A pessoa liberou o acesso do kargo nas configurações do Android. */
  access: boolean;
  track: Track | null;
}

export interface Track {
  player: Player;
  title: string;
  artist: string;
  playing: boolean;
  canNext: boolean;
  canPrevious: boolean;
  /** Capa em data URI, quando o app manda. */
  art: string | null;
}

/** O que a barra de música do treino mostra. */
export type MusicView = 'nada' | 'conectar' | 'parado' | 'tocando';

/** `state` null = sem módulo nativo (iOS, web) ou ainda carregando. */
export function musicView(enabled: boolean, state: MusicState | null): MusicView {
  if (!enabled || !state?.installed.length) return 'nada';
  if (!state.access) return 'conectar';
  return state.track ? 'tocando' : 'parado';
}

/** "Spotify", "YouTube Music" ou "Spotify e YouTube Music", conforme o que está instalado. */
export function playerNames(installed: Player[]): string {
  return installed.map((p) => PLAYER_NAME[p]).join(' e ');
}
