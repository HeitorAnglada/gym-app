/** O que o celular conta sobre o Spotify (vem do módulo nativo kargo-spotify). */
export interface SpotifyState {
  installed: boolean;
  /** A pessoa liberou o acesso do kargo nas configurações do Android. */
  access: boolean;
  track: SpotifyTrack | null;
}

export interface SpotifyTrack {
  title: string;
  artist: string;
  playing: boolean;
  canNext: boolean;
  canPrevious: boolean;
  /** Capa em data URI, quando o Spotify manda. */
  art: string | null;
}

/** O que a barra de música do treino mostra. */
export type MusicView = 'nada' | 'conectar' | 'parado' | 'tocando';

/** `state` null = sem módulo nativo (iOS, web) ou ainda carregando. */
export function musicView(enabled: boolean, state: SpotifyState | null): MusicView {
  if (!enabled || !state?.installed) return 'nada';
  if (!state.access) return 'conectar';
  return state.track ? 'tocando' : 'parado';
}
