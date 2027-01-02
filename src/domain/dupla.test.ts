import assert from 'node:assert/strict';
import { test } from 'node:test';

import { duoLine, duoLink, duoMessage, duoSignature, findDuo, type DuoMine, type DuoProgress } from './dupla.ts';
import { inviteLink } from './grupos.ts';

const T = 1_800_000_000_000;
const code = 'ABCDEFGHIJKLMNOPQRSTUVWXY2';
const his = (n: number, at: number, next: string | null = 'Supino'): DuoProgress => ({ sets: n, last: { key: 'supino', name: 'Supino', n, of: 4, at }, next, end: null, cheer: false });
const mine = (m: Partial<DuoMine> = {}): DuoMine => ({ key: 'supino', inSet: false, lastAt: null, lastKey: null, ...m });
const line = (p: DuoProgress | null, m: DuoMine, now = T + 70_000) => duoLine('Caio T.', p, m, now);

test('a vez no aparelho segue quem terminou a série por último', () => {
  assert.equal(line(null, mine()).detail, 'ainda não terminou a primeira série');
  // ele fez a dele e eu ainda não fiz nenhuma, ou a minha foi antes: minha vez
  assert.equal(line(his(1, T), mine()).myTurn, true);
  assert.deepEqual(line(his(2, T), mine({ lastAt: T - 60_000, lastKey: 'supino' })), { title: 'Caio · fez 2 de 4', detail: 'aparelho livre, sua vez', short: 'Caio 2/4, sua vez', myTurn: true });
  // a minha foi depois: vez dele, a não ser que ele já tenha acabado
  assert.equal(line(his(2, T), mine({ lastAt: T + 50_000, lastKey: 'supino' })).detail, 'vez de Caio');
  assert.equal(line(his(4, T, 'Remada'), mine({ lastAt: T + 50_000, lastKey: 'supino' })).detail, 'indo para Remada · há 1 min');
  // durante a minha série não há vez a avisar
  assert.equal(line(his(2, T), mine({ inSet: true })).myTurn, false);
  // em aparelhos diferentes cada um segue o seu
  assert.equal(line(his(2, T), mine({ key: 'remada' })).detail, 'Supino · há 1 min');
});

test('fim, saída e silêncio', () => {
  const end = { exercises: 6, minutes: 50, records: [] };
  assert.equal(line({ ...his(4, T), end: { how: 'fim', ...end } }, mine()).title, 'Caio terminou o treino');
  assert.equal(line({ ...his(4, T), end: { how: 'saiu', ...end } }, mine()).title, 'Caio saiu do treino');
  const quiet = line(his(2, T), mine(), T + 20 * 60_000);
  assert.equal(quiet.detail, 'sem série nova há 20 min');
  assert.equal(quiet.myTurn, false);
});

test('só uma série nova, o fim ou a força valem uma gravação', () => {
  const p = his(2, T);
  assert.equal(duoSignature({ ...p, next: 'Remada', last: { ...p.last!, at: T + 5 } }), duoSignature(p));
  assert.notEqual(duoSignature(his(3, T)), duoSignature(p));
  assert.notEqual(duoSignature({ ...p, cheer: true }), duoSignature(p));
});

test('o convite de treino não se confunde com o de grupo', () => {
  assert.equal(findDuo(duoMessage('A1', code)), code);
  assert.equal(findDuo(duoLink(code)), code);
  assert.equal(findDuo(inviteLink(code)), null);
  assert.equal(findDuo(`${duoLink(code)}A`), null);
});
