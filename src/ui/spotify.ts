/** Ponte com o módulo nativo modules/kargo-spotify (só Android). */
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { SpotifyState } from '../domain/musica.ts';

interface KargoSpotify {
  getState(): Promise<SpotifyState>;
  command(name: 'play' | 'pause' | 'next' | 'previous'): Promise<boolean>;
  openSpotify(): Promise<boolean>;
  openAccessSettings(): Promise<boolean>;
  openAppInfo(): Promise<boolean>;
  addListener(event: 'onChange', listener: (state: SpotifyState) => void): { remove(): void };
}

/** null no iOS, na web e no Expo Go. */
export const spotify = requireOptionalNativeModule<KargoSpotify>('KargoSpotify');

/** Estado do Spotify ao vivo. Relê ao voltar para o app, porque o acesso é liberado fora dele. */
export function useSpotify(): SpotifyState | null {
  const [state, setState] = useState<SpotifyState | null>(null);
  useEffect(() => {
    if (!spotify) return;
    let alive = true;
    const read = () => spotify?.getState().then((v) => alive && setState(v)).catch(() => {});
    const change = spotify.addListener('onChange', setState);
    const app = AppState.addEventListener('change', (v) => v === 'active' && read());
    read();
    return () => {
      alive = false;
      change.remove();
      app.remove();
    };
  }, []);
  return state;
}
