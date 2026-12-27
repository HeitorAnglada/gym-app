import type { SQLiteDatabase } from 'expo-sqlite';

import { hasGroups } from '../db/grupos.ts';

/**
 * Sincroniza sem ninguém esperar. Quem não participa de grupo nem chega a carregar o Firebase,
 * e uma falha (sem internet, por exemplo) fica para a próxima vez.
 */
export async function syncInBackground(db: SQLiteDatabase) {
  try {
    if (!(await hasGroups(db))) return;
    const [{ cloud, currentMe }, { syncGroups }] = await Promise.all([import('./conta.ts'), import('./sync.ts')]);
    const me = await currentMe();
    if (me) await syncGroups(db, cloud, me);
  } catch {
    // tenta de novo na próxima abertura do app
  }
}
