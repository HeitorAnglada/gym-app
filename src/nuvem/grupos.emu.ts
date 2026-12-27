/**
 * Grupos de ponta a ponta com o emulador do Firestore e as regras de verdade (firestore.rules):
 * cada "celular" tem o próprio SQLite e a própria conta. Roda com `npm run test:regras`.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, increment, setDoc, setLogLevel, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore/lite';

import { HEITOR_PROGRAM } from '../data/heitor.ts';
import { backupFromPlan } from '../db/backup.ts';
import { getGroupsState, saveShare } from '../db/grupos.ts';
import { importBackup, initDatabase, newId } from '../db/index.ts';
import { listPrograms, listRoutines } from '../db/queries.ts';
import { deleteWorkout, finishWorkout, loadWorkout, logSet, startWorkout } from '../db/workout.ts';
import { board, inviteCode, type MemberStats } from '../domain/grupos.ts';
import { openTestDatabase } from '../test/sqlite.ts';
import * as g from './grupos.ts';
import { myStats, rememberGroups, syncGroups } from './sync.ts';

const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
setLogLevel('silent'); // as recusas são de propósito
const PROJECT = 'demo-kargo';
const newCode = () => inviteCode(randomBytes(26));
const denied = (p: Promise<unknown>) => assert.rejects(p, (e) => g.isDenied(e) || e instanceof g.GroupError);

interface Phone { me: g.Me; fs: Firestore; db: SQLiteDatabase }
const apps: FirebaseApp[] = [];
const cleanups: (() => void)[] = [];

function account(uid: string): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'x' }, `${uid}-${newId()}`);
  apps.push(app);
  const fs = getFirestore(app);
  connectFirestoreEmulator(fs, host, Number(port), { mockUserToken: { sub: uid } });
  return fs;
}
async function phone(uid: string, name: string): Promise<Phone> {
  const t = openTestDatabase();
  cleanups.push(t.cleanup);
  await initDatabase(t.db);
  await importBackup(t.db, backupFromPlan(HEITOR_PROGRAM, newId, '2026-11-20T00:00:00.000Z'));
  return { me: { uid, name, photo: null }, fs: account(uid), db: t.db };
}
async function train(p: Phone, load: number): Promise<string> {
  const [program] = await listPrograms(p.db);
  const [routine] = await listRoutines(p.db, program.id);
  const id = await startWorkout(p.db, routine.id, false);
  const d = await loadWorkout(p.db, id);
  await logSet(p.db, d!.exercises[0].id, 0, { load, reps: 8 }, null, new Date().toISOString(), null, false);
  await finishWorkout(p.db, id);
  return id;
}
const sync = (p: Phone) => syncGroups(p.db, p.fs, p.me);
async function create(p: Phone, name = 'Galera') {
  const ref = await g.createGroup(p.fs, p.me, name, await myStats(p.db));
  await rememberGroups(p.db, p.me.uid, (l) => [...l, ref]);
  return ref;
}
async function invite(p: Phone, gid: string) {
  return g.currentInvite(p.fs, p.me, (await g.fetchGroup(p.fs, gid))!, newCode);
}
async function join(p: Phone, code: string) {
  const ref = await g.joinGroup(p.fs, p.me, await g.fetchInvite(p.fs, code), await myStats(p.db));
  await rememberGroups(p.db, p.me.uid, (l) => [...l, ref]);
  return ref;
}

let ana: Phone, bia: Phone, caio: Phone, stats: MemberStats;
before(async () => {
  [ana, bia, caio] = await Promise.all([phone('ana', 'Ana S.'), phone('bia', 'Bia R.'), phone('caio', 'Caio T.')]);
  stats = await myStats(caio.db);
});
beforeEach(async () => {
  await fetch(`http://${host}:${port}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  for (const p of [ana, bia, caio]) await rememberGroups(p.db, p.me.uid, () => []);
});
after(async () => {
  await Promise.all(apps.map(deleteApp));
  cleanups.forEach((c) => c());
});

test('duas pessoas: criar, convidar, entrar, treinar, ver o placar e mandar força', async () => {
  const { id } = await create(ana);
  const code = await invite(ana, id);
  assert.equal(await invite(ana, id), code, 'o convite que vale é reaproveitado');
  await join(bia, code);
  assert.equal((await g.fetchGroup(bia.fs, id))!.memberCount, 2);
  assert.deepEqual((await g.fetchMyGroups(bia.fs, 'bia')).map((x) => x.name), ['Galera']);

  await train(bia, 40);
  const w = await train(bia, 50);
  await sync(bia);
  const rows = board(await g.fetchMembers(ana.fs, id), new Date());
  assert.deepEqual(rows.map((r) => [r.position, r.name, r.weekCount]), [[1, 'Bia R.', 2], [2, 'Ana S.', 0]]);
  assert.deepEqual(rows[0].record, { exercise: 'Supino reto com barra', load: null }, 'carga começa escondida');

  let events = await g.fetchEvents(ana.fs, id);
  assert.equal(events.length, 2);
  await g.setLike(ana.fs, 'ana', id, `bia_${w}`, true);
  await saveShare(bia.db, { exercises: true, loads: true });
  await sync(bia);
  events = await g.fetchEvents(ana.fs, id);
  const last = events.find((e) => e.workoutId === w)!;
  assert.deepEqual(last.records, [{ exercise: 'Supino reto com barra', load: 50 }]);
  assert.deepEqual(last.likes, ['ana'], 'corrigir o treino não apaga as forças');
  await g.setLike(ana.fs, 'ana', id, `bia_${w}`, false);

  await deleteWorkout(bia.db, w);
  await sync(bia);
  assert.equal((await g.fetchEvents(ana.fs, id)).length, 1, 'treino apagado some do grupo');
});

test('sem mudança nada é mandado de novo', async () => {
  const { id } = await create(ana);
  await train(ana, 30);
  await sync(ana);
  const saved = JSON.stringify(await getGroupsState(ana.db, 'ana'));
  const broken = account('intruso'); // qualquer escrita daqui seria recusada e o estado mudaria
  await syncGroups(ana.db, broken, ana.me);
  assert.equal(JSON.stringify(await getGroupsState(ana.db, 'ana')), saved);
  assert.equal((await g.fetchEvents(ana.fs, id)).length, 1);
});

test('quem está fora não vê nem escreve nada', async () => {
  const { id } = await create(ana);
  await train(ana, 30);
  await sync(ana);
  const [e] = await g.fetchEvents(ana.fs, id);
  assert.equal(await g.fetchGroup(caio.fs, id), null);
  await denied(g.fetchMembers(caio.fs, id));
  await denied(g.fetchEvents(caio.fs, id));
  await denied(getDocs(collection(caio.fs, 'invites')));
  await denied(getDocs(collection(caio.fs, 'groups')));
  await denied(getDocs(collection(caio.fs, 'users', 'ana', 'groups')));
  await denied(g.setLike(caio.fs, 'caio', id, e.id, true));
  await denied(g.joinGroup(caio.fs, caio.me, { code: newCode(), groupId: id, groupName: 'Galera', by: 'x', expired: false }, stats));
  await denied(updateDoc(doc(caio.fs, 'groups', id), { memberCount: increment(1) }));
  await denied(setDoc(doc(caio.fs, 'groups', id, 'members', 'caio'), { name: 'Caio', photo: null, ...stats, invite: null, joinedAt: Timestamp.now() }));
});

test('quem está dentro não mexe no que é dos outros', async () => {
  const { id } = await create(ana);
  await join(bia, await invite(ana, id));
  await train(ana, 35);
  await sync(ana);
  const [e] = await g.fetchEvents(bia.fs, id);
  await denied(g.sendStats(bia.fs, ana.me, id, { ...stats, weekCount: 50 }));
  await denied(updateDoc(doc(bia.fs, 'groups', id, 'events', e.id), { minutes: 1 }));
  await denied(updateDoc(doc(bia.fs, 'groups', id, 'events', e.id), { 'likes.caio': true }));
  await denied(g.deleteEvent(bia.fs, 'ana', id, e.workoutId));
  await denied(updateDoc(doc(bia.fs, 'groups', id), { name: 'Outro' }));
  await denied(updateDoc(doc(bia.fs, 'groups', id), { ownerId: 'bia' }));
  await denied(g.removeMember(bia.fs, (await g.fetchGroup(bia.fs, id))!, 'ana'));
  await denied(updateDoc(doc(bia.fs, 'groups', id, 'members', 'bia'), { photo: 'https://espiao.com/x.png' }));
  await denied(updateDoc(doc(bia.fs, 'groups', id, 'members', 'bia'), { name: 'x'.repeat(41) }));
  await denied(updateDoc(doc(bia.fs, 'groups', id), { memberCount: 1 }));
  await denied(updateDoc(doc(ana.fs, 'groups', id, 'events', e.id), { 'likes.bia': true }));
});

test('dono tira alguém e o convite antigo para de valer', async () => {
  const { id } = await create(ana);
  const code = await invite(ana, id);
  await join(bia, code);
  await train(bia, 20);
  await sync(bia);
  await g.removeMember(ana.fs, (await g.fetchGroup(ana.fs, id))!, 'bia');
  assert.equal((await g.fetchEvents(ana.fs, id)).length, 0);
  assert.equal(await g.fetchGroup(bia.fs, id), null);
  await sync(bia); // não quebra
  await denied(join(bia, code));
  await join(bia, await invite(ana, id));
  assert.equal((await g.fetchMembers(ana.fs, id)).length, 2);
});

test('sair: o dono passa o grupo adiante e o último a sair acaba com ele', async () => {
  const { id } = await create(ana);
  const code = await invite(ana, id);
  await join(bia, code);
  await join(caio, code);
  await train(ana, 25);
  await sync(ana);
  await g.leaveGroup(ana.fs, 'ana', id);
  const after = (await g.fetchGroup(bia.fs, id))!;
  assert.equal(after.ownerId, 'bia');
  assert.equal(after.memberCount, 2);
  assert.equal((await g.fetchEvents(bia.fs, id)).length, 0);
  assert.deepEqual(await g.fetchMyGroups(ana.fs, 'ana'), []);
  await g.leaveGroup(caio.fs, 'caio', id);
  await g.leaveGroup(bia.fs, 'bia', id);
  assert.equal((await getDoc(doc(bia.fs, 'invites', code))).exists(), false);
  await denied(g.fetchInvite(caio.fs, code));
});

test('convite vencido e grupo cheio não deixam entrar', async () => {
  const { id } = await create(ana);
  const code = newCode();
  const old = Timestamp.fromMillis(Date.now() - 1000);
  const batch = writeBatch(ana.fs);
  batch.update(doc(ana.fs, 'groups', id), { invite: code, inviteExpires: old });
  batch.set(doc(ana.fs, 'invites', code), { groupId: id, groupName: 'Galera', by: 'Ana', expires: old });
  await batch.commit();
  assert.equal((await g.fetchInvite(bia.fs, code)).expired, true);
  await denied(join(bia, code));

  const good = await invite(ana, id);
  for (let i = 0; i < 19; i++) {
    const uid = `p${i}`;
    const fs = account(uid);
    await g.joinGroup(fs, { uid, name: uid, photo: null }, await g.fetchInvite(fs, good), stats);
  }
  await denied(join(bia, good));
  assert.equal((await g.fetchMembers(ana.fs, id)).length, 20);
});
