/**
 * Manda para os grupos o que mudou no celular: os números da semana e os treinos novos,
 * corrigidos ou apagados. Sem internet nada se perde: a próxima chamada manda o que faltou.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Firestore } from 'firebase/firestore/lite';

import { getGroupsState, getShare, saveGroupsState, type GroupRef } from '../db/grupos.ts';
import { loadResumo } from '../db/resumo.ts';
import { memberEvents, memberStats, type MemberStats } from '../domain/grupos.ts';
import { deleteEvent, isDenied, sendEvent, sendStats, type Me } from './grupos.ts';

export async function myStats(db: SQLiteDatabase, now = new Date()): Promise<MemberStats> {
  return memberStats(await loadResumo(db), now, await getShare(db));
}

/** Uma de cada vez: duas ao mesmo tempo mandariam tudo em dobro e brigariam pelo estado salvo. */
let queue: Promise<unknown> = Promise.resolve();
function inLine<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

export function syncGroups(db: SQLiteDatabase, fs: Firestore, me: Me, now = () => new Date()): Promise<void> {
  return inLine(async () => {
    const state = await getGroupsState(db, me.uid);
    if (state.groups.length === 0) return;
    const today = now();
    const data = await loadResumo(db);
    const share = await getShare(db);
    const stats = memberStats(data, today, share);
    const statsHash = JSON.stringify([me.name, me.photo, stats]);
    for (const g of state.groups) {
      const sent = (state.sent[g.id] ??= { stats: '', events: {} });
      try {
        if (sent.stats !== statsHash) {
          await sendStats(fs, me, g.id, stats);
          sent.stats = statsHash;
        }
        const events = memberEvents(data, g.joinedAt, today, share);
        for (const e of events) {
          const hash = JSON.stringify(e);
          if (sent.events[e.workoutId]=== hash) continue;
          await sendEvent(fs, me.uid, g.id, e);
          sent.events[e.workoutId] = hash;
        }
        // treino apagado no celular, ou velho demais: sai do grupo também
        const alive = new Set(events.map((e) => e.workoutId));
        for (const id of Object.keys(sent.events)) {
          if (alive.has(id)) continue;
          await deleteEvent(fs, me.uid, g.id, id);
          delete sent.events[id];
        }
      } catch (e) {
        // tirada deste grupo: os outros continuam. A lista se corrige ao abrir a aba.
        if (!isDenied(e)) throw e;
      } finally {
        await saveGroupsState(db, state);
      }
    }
  });
}

/** Guarda a lista de grupos que veio do servidor, sem perder o que já foi mandado para cada um. */
export function rememberGroups(db: SQLiteDatabase, uid: string, change: (groups: GroupRef[]) => GroupRef[]): Promise<GroupRef[]> {
  return inLine(async () => {
    const state = await getGroupsState(db, uid);
    state.groups = change(state.groups);
    const ids = new Set(state.groups.map((g) => g.id));
    for (const id of Object.keys(state.sent)) if (!ids.has(id)) delete state.sent[id];
    await saveGroupsState(db, state);
    return state.groups;
  });
}
