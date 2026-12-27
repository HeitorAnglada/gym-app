/** Widgets da tela inicial com os dias treinados (módulo nativo modules/kargo-widgets, só Android). */
import { requireOptionalNativeModule } from 'expo';
import { usePathname } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { widgetState } from '../db/widgets.ts';
import { dayKey } from '../domain/dates.ts';

/** null no iOS, na web e no Expo Go. */
const native = requireOptionalNativeModule<{ update(state: string): Promise<void> }>('KargoWidgets');

let sent = '';
let queue: Promise<void> = Promise.resolve();

/** Uma conferida por vez, para uma leitura velha não cobrir a nova. Nunca lança erro. */
function syncWidgets(db: SQLiteDatabase): void {
  if (native) queue = queue.then(() => send(db)).catch(() => {});
}

async function send(db: SQLiteDatabase): Promise<void> {
  const json = JSON.stringify(await widgetState(db));
  // o dia entra na conta para abrir o app sempre acertar um widget parado em ontem
  const version = `${dayKey(new Date())} ${json}`;
  if (version === sent) return;
  await native?.update(json);
  sent = version;
}

/**
 * Mantém os widgets iguais ao histórico. Confere a cada troca de tela e ao sair do app: finalizar,
 * apagar e importar backup passam sempre por um dos dois.
 */
export function useWidgetSync() {
  const db = useSQLiteContext();
  const pathname = usePathname();
  useEffect(() => {
    syncWidgets(db);
  }, [db, pathname]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', () => syncWidgets(db));
    return () => sub.remove();
  }, [db]);
}
