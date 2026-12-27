/** O que o celular lembra dos grupos: de quais a pessoa participa e o que já foi mandado. */
import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_SHARE, type Share } from '../domain/grupos.ts';
import { newId, nowIso } from './index.ts';

export interface GroupRef {
  id: string;
  name: string;
  joinedAt: number;
}

export interface GroupsState {
  /** Conta dona deste estado. Outra conta no mesmo celular começa do zero. */
  uid: string | null;
  groups: GroupRef[];
  /** Por grupo: o último resumo mandado e, por treino, o último evento (para só mandar o que mudou). */
  sent: Record<string, { stats: string; events: Record<string, string> }>;
}

const STATE_KEY = 'grupos';
const SHARE_KEY = 'gruposMostra';

async function read<T>(db: SQLiteDatabase, key: string): Promise<T | null> {
  const row = await db.getFirstAsync<{ value: string }>(`SELECT value FROM setting WHERE key = ? AND deleted_at IS NULL`, key);
  try {
    return row ? (JSON.parse(row.value) as T) : null;
  } catch {
    return null;
  }
}

async function write(db: SQLiteDatabase, key: string, value: unknown) {
  const now = nowIso();
  await db.runAsync(
    `INSERT INTO setting (id, created_at, updated_at, key, value) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, deleted_at = NULL`,
    newId(), now, now, key, JSON.stringify(value),
  );
}

export async function getGroupsState(db: SQLiteDatabase, uid: string): Promise<GroupsState> {
  const st = await read<GroupsState>(db, STATE_KEY);
  return st?.uid === uid ? st : { uid, groups: [], sent: {} };
}

/** Barato: diz se vale a pena carregar o Firebase para sincronizar. */
export const hasGroups = async (db: SQLiteDatabase) => !!(await read<GroupsState>(db, STATE_KEY))?.groups.length;

export const saveGroupsState = (db: SQLiteDatabase, state: GroupsState) => write(db, STATE_KEY, state);

export const getShare = async (db: SQLiteDatabase): Promise<Share> => ({ ...DEFAULT_SHARE, ...(await read<Partial<Share>>(db, SHARE_KEY)) });

export const saveShare = (db: SQLiteDatabase, share: Share) => write(db, SHARE_KEY, share);
