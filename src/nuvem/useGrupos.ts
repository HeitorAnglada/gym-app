import { useFocusEffect } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getGroupsState, type GroupRef } from '../db/grupos.ts';
import type { Member } from '../domain/grupos.ts';
import { cloud, cloudError, useMe } from './conta.ts';
import { fetchEvents, fetchGroup, fetchMembers, fetchMyGroups, isDenied, leaveGroup, type Group, type GroupEvent, type Me } from './grupos.ts';
import { rememberGroups, syncGroups } from './sync.ts';

export interface GroupData {
  group: Group;
  members: Member[];
  events: GroupEvent[];
}

/** O último que veio de cada grupo: a tela abre na hora e se atualiza por cima. */
const cache = new Map<string, GroupData>();
/** Para a lista não buscar tudo de novo a cada ida e volta entre telas. */
let listAt = 0;
const FRESH_MS = 60_000;

/** Depois de entrar, sair, criar ou trocar de conta: a próxima lista busca de novo. */
export function forgetGroups(gid?: string) {
  if (gid) cache.delete(gid);
  else cache.clear();
  listAt = 0;
}

async function fetchData(gid: string): Promise<GroupData | null> {
  const group = await fetchGroup(cloud, gid);
  if (!group) {
    cache.delete(gid);
    return null;
  }
  const [members, events] = await Promise.all([fetchMembers(cloud, gid), fetchEvents(cloud, gid)]);
  const data = { group, members, events };
  cache.set(gid, data);
  return data;
}

/** O grupo acabou ou a pessoa foi tirada: some da lista dela também. */
async function dropGroup(db: SQLiteDatabase, uid: string, gid: string) {
  await leaveGroup(cloud, uid, gid).catch(() => {});
  await rememberGroups(db, uid, (list) => list.filter((g) => g.id !== gid));
}

/** Busca ao abrir a tela e quando a pessoa puxa para baixo; um erro não apaga o que já estava lá. */
function useLoad(load: (force: boolean) => Promise<void>, enabled: boolean) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pulling, setPulling] = useState(false);
  const last = useRef(0);
  const run = useCallback(
    async (force: boolean) => {
      const turn = ++last.current;
      setLoading(true);
      try {
        await load(force);
        if (turn === last.current) setError(null);
      } catch (e) {
        if (turn === last.current) setError(cloudError(e));
      } finally {
        if (turn === last.current) setLoading(false);
      }
    },
    [load],
  );
  useFocusEffect(
    useCallback(() => {
      if (enabled) run(false);
    }, [enabled, run]),
  );
  const refresh = useCallback(async () => {
    setPulling(true);
    await run(true);
    setPulling(false);
  }, [run]);
  return { error, loading: enabled && loading, pulling, refresh, reload: () => run(true) };
}

export function useMyGroups() {
  const db = useSQLiteContext();
  const me = useMe();
  const [groups, setGroups] = useState<{ ref: GroupRef; data: GroupData | null }[] | null>(null);

  const load = useCallback(
    async (force: boolean) => {
      if (!me) return;
      const show = (refs: GroupRef[]) => setGroups(refs.map((ref) => ({ ref, data: cache.get(ref.id) ?? null })));
      show((await getGroupsState(db, me.uid)).groups);
      if (!force && Date.now() - listAt < FRESH_MS) return;
      const refs = await fetchMyGroups(cloud, me.uid);
      await rememberGroups(db, me.uid, () => refs);
      await syncGroups(db, cloud, me);
      const gone: string[] = [];
      await Promise.all(refs.map(async (r) => (await fetchData(r.id)) || gone.push(r.id)));
      for (const id of gone) await dropGroup(db, me.uid, id);
      show(refs.filter((r) => !gone.includes(r.id)));
      listAt = Date.now();
    },
    [db, me],
  );
  const state = useLoad(load, !!me);
  return { me, groups: me ? groups : null, ...state };
}

export function useGroup(gid: string) {
  const db = useSQLiteContext();
  const me = useMe();
  const [data, setData] = useState<GroupData | null>(cache.get(gid) ?? null);
  const [gone, setGone] = useState(false);

  const load = useCallback(
    async () => {
      if (!me) return;
      if (cache.has(gid)) setData(cache.get(gid)!);
      await syncGroups(db, cloud, me).catch((e) => {
        if (!isDenied(e)) throw e;
      });
      const next = await fetchData(gid);
      if (next) setData(next);
      else {
        await dropGroup(db, me.uid, gid);
        setGone(true);
      }
    },
    [db, me, gid],
  );
  const state = useLoad(load, !!me);

  /** Muda na tela na hora, sem esperar o servidor. */
  const patch = (change: (d: GroupData) => GroupData) => {
    const now = cache.get(gid);
    if (!now) return;
    const next = change(now);
    cache.set(gid, next);
    setData(next);
  };
  return { me, data, gone, patch, ...state };
}

/** Só o que já está na memória (perfil de alguém aberto a partir do grupo). */
export const cachedGroup = (gid: string) => cache.get(gid) ?? null;

/** Espera a conta ser lida do aparelho antes de decidir o que mostrar. */
export function useMeReady(): { ready: boolean; me: Me | null } {
  const me = useMe();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 3000);
    return () => clearTimeout(t);
  }, []);
  return { ready: me !== undefined || late, me: me ?? null };
}
