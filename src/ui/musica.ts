/** Ponte com o módulo nativo modules/kargo-spotify (só Android). */
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { MusicState, Player } from '../domain/musica.ts';

interface MusicModule {
  getState(): Promise<MusicState>;
  command(name: 'play' | 'pause' | 'next' | 'previous'): Promise<boolean>;
  openPlayer(id: Player): Promise<boolean>;
  openAccessSettings(): Promise<boolean>;
  openAppInfo(): Promise<boolean>;
  addListener(event: 'onChange', listener: (state: MusicState) => void): { remove(): void };
}

/** null no iOS, na web e no Expo Go. */
export const music = requireOptionalNativeModule<MusicModule>('KargoSpotify');

/** A música do celular ao vivo. Relê ao voltar para o app, porque o acesso é liberado fora dele. */
export function useMusic(): MusicState | null {
  const [state, setState] = useState<MusicState | null>(null);
  useEffect(() => {
    if (!music) return;
    let alive = true;
    const read = () => music?.getState().then((v) => alive && setState(v)).catch(() => {});
    const change = music.addListener('onChange', setState);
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
