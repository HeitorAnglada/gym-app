/**
 * Treino junto com o emulador do Firestore e as regras de verdade. Roda com `npm run test:regras`.
 * "Ana" usa o código do app inteiro (mandar e escutar); "Bia" grava direto, como o outro celular.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { after, before, test } from 'node:test';

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator as connectLive, getFirestore as getLive, setLogLevel as setLiveLog, terminate } from 'firebase/firestore';
import { connectFirestoreEmulator, doc, getFirestore, setLogLevel, updateDoc, type Firestore } from 'firebase/firestore/lite';

import { HEITOR_PROGRAM } from '../data/heitor.ts';
import { backupFromPlan } from '../db/backup.ts';
import { encodeRoutine, getDuo, saveDuo, type Duo } from '../db/dupla.ts';
import { importBackup, initDatabase } from '../db/index.ts';
import { listPrograms, listRoutines } from '../db/queries.ts';
import { endSet, startSet } from '../db/treino.ts';
import { finishWorkout, loadWorkout, startWorkout } from '../db/workout.ts';
import type { DuoProgress } from '../domain/dupla.ts';
import { inviteCode } from '../domain/grupos.ts';
import { openTestDatabase } from '../test/sqlite.ts';
import * as d from './dupla.ts';
import { GroupError, isDenied, type Me } from './grupos.ts';

const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
setLogLevel('silent');
setLiveLog('silent');
const apps: FirebaseApp[] = [];
function account(uid: string): { app: FirebaseApp; fs: Firestore } {
  const app = initializeApp({ projectId: 'demo-kargo', apiKey: 'x' }, `${uid}-${randomUUID()}`);
  apps.push(app);
  const fs = getFirestore(app);
  connectFirestoreEmulator(fs, host, Number(port), { mockUserToken: { sub: uid } });
  return { app, fs };
}
const who = (uid: string, name: string): Me => ({ uid, name, photo: null });
const [ana, bia, caio] = [account('ana'), account('bia'), account('caio')];
const [ANA, BIA, CAIO] = [who('ana', 'Ana S.'), who('bia', 'Bia R.'), who('caio', 'Caio T.')];
const denied = (p: Promise<unknown>) => assert.rejects(p, (e) => isDenied(e) || e instanceof GroupError);
const newCode = () => inviteCode(randomBytes(26));
const set = (n: number, at = Date.now()): DuoProgress => ({ sets: n, last: { key: 'supino', name: 'Supino', n, of: 4, at }, next: 'Supino', end: null, cheer: false });
async function until(what: string, ok: () => unknown) {
  for (let i = 0; i < 100; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`não aconteceu: ${what}`);
}

// conta.ts usa o login nativo do Google: aqui a conta da Ana entra no lugar
const liveDb = getLive(ana.app);
connectLive(liveDb, host, Number(port), { mockUserToken: { sub: 'ana' } });
Object.assign(globalThis, { testAccount: { cloud: ana.fs, cloudApp: ana.app, currentMe: async () => ANA } });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === './conta.ts'
      ? { url: 'data:text/javascript,export const { cloud, cloudApp, currentMe } = globalThis.testAccount;', shortCircuit: true }
      : next(specifier, context),
});
let live: typeof import('./duplaAoVivo.ts');
before(async () => {
  live = await import('./duplaAoVivo.ts');
});
after(async () => {
  await terminate(liveDb);
  await Promise.all(apps.map(deleteApp));
});

test('chamar, entrar, começar: só cabe um amigo e só ele vê', async () => {
  const code = newCode();
  await d.createRoom(ana.fs, ANA, code, 'A1', 'FICHA');
  assert.equal((await d.fetchRoom(bia.fs, code)).host.name, 'Ana S.');
  await denied(d.startRoom(ana.fs, code)); // ninguém entrou
  await denied(d.joinRoom(ana.fs, ANA, code));
  await denied(d.joinRoom(bia.fs, CAIO, code)); // em nome de outro
  await d.joinRoom(bia.fs, BIA, code);
  await denied(d.joinRoom(caio.fs, CAIO, code));
  await denied(d.fetchRoom(caio.fs, code));
  await d.leaveRoom(bia.fs, code);
  await d.joinRoom(bia.fs, BIA, code);
  await denied(d.startRoom(bia.fs, code));
  await denied(d.sendProgress(bia.fs, code, 'b', set(1))); // ainda não começou
  await d.startRoom(ana.fs, code);
  await denied(d.startRoom(ana.fs, code));
  await denied(d.leaveRoom(bia.fs, code));

  const now = Date.now();
  await d.sendProgress(bia.fs, code, 'b', set(2), now);
  await denied(d.sendProgress(bia.fs, code, 'b', set(1), now - 1)); // atrasado
  await denied(d.sendProgress(bia.fs, code, 'a', set(1)));
  await denied(d.sendProgress(caio.fs, code, 'b', set(3)));
  await denied(d.sendProgress(bia.fs, code, 'b', { ...set(3), next: 'x'.repeat(61) }));
  await denied(updateDoc(doc(bia.fs, 'duplas', code), { ficha: 'OUTRA' }));
  await denied(d.closeRoom(bia.fs, code));
  assert.equal((await d.fetchRoom(ana.fs, code)).b?.sets, 2);
  await d.closeRoom(ana.fs, code);
  await denied(d.fetchRoom(bia.fs, code));
});

test('treino inteiro: uma gravação por série, e as do amigo chegam sozinhas', async () => {
  const { db, cleanup } = openTestDatabase();
  await initDatabase(db);
  await importBackup(db, backupFromPlan(HEITOR_PROGRAM, randomUUID, '2026-11-20T00:00:00.000Z'));
  const [program] = await listPrograms(db);
  const [routine] = await listRoutines(db, program.id);
  const code = newCode();
  const sent = await encodeRoutine(db, program.id, routine.id);
  await d.createRoom(ana.fs, ANA, code, sent.code, sent.ficha);
  await d.joinRoom(bia.fs, BIA, code);
  await d.startRoom(ana.fs, code);
  const id = await startWorkout(db, routine.id, false);
  const duo: Duo = { code, uid: 'ana', side: 'a', friend: BIA, workoutId: id, startedAt: Date.now(), skew: 0, cheer: false, sent: '', theirs: null };
  await saveDuo(db, duo);

  const arrivals: number[] = [];
  const writes = new Set<number>();
  const stopCount = live.openRoom(code, (room) => { if (room?.a) writes.add(room.a.sent); }, () => {});
  const stop = live.follow(db, duo, (n) => n.duo.theirs && arrivals.push(n.duo.theirs.sets));
  const data = async () => (await loadWorkout(db, id))!;
  const publish = async () => live.publish(db, await data());

  await publish(); // abriu a tela: nada a contar ainda
  for (let i = 0; i < 3; i++) {
    await startSet(db, await data());
    await publish();
    await endSet(db, await data());
    await publish();
    await publish();
    await until('a minha série chegou', async () => (await d.fetchRoom(bia.fs, code)).a?.sets === i + 1);
  }
  await until('contei as gravações', () => writes.size === 3);

  // o relógio do celular da Bia está 1 hora adiantado
  const ahead = Date.now() + 3600_000;
  await d.sendProgress(bia.fs, code, 'b', set(1, ahead), ahead);
  await until('a série da Bia chegou', () => arrivals.includes(1));
  const at = (await getDuo(db))!.theirs!.last!.at;
  assert.ok(Math.abs(at - Date.now()) < 5000, 'a hora dela foi passada para o meu relógio');

  await finishWorkout(db, id);
  await publish();
  const end = (await d.fetchRoom(bia.fs, code)).a!;
  assert.deepEqual([end.end?.how, end.sets, end.next], ['fim', 3, null]);
  await until('o fim é mais uma gravação só', () => writes.size === 4);

  stop();
  stopCount();
  await live.closeOld(db);
  assert.equal(await getDuo(db), null);
  await denied(d.fetchRoom(bia.fs, code));
  cleanup();
});

test('desistir no meio avisa o amigo', async () => {
  const { db, cleanup } = openTestDatabase();
  await initDatabase(db);
  const code = newCode();
  await d.createRoom(ana.fs, ANA, code, 'A1', 'FICHA');
  await d.joinRoom(bia.fs, BIA, code);
  await d.startRoom(ana.fs, code);
  await saveDuo(db, { code, uid: 'ana', side: 'a', friend: BIA, workoutId: 'w', startedAt: Date.now(), skew: 0, cheer: false, sent: '', theirs: null });
  await live.leave(db, 'w');
  assert.equal((await d.fetchRoom(bia.fs, code)).a?.end?.how, 'saiu');
  assert.equal(await getDuo(db), null);
  cleanup();
});
