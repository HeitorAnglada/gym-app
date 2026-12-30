import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CATALOG } from '../data/catalog.ts';
import { decodeProgram, encodeProgram, exerciseNumber, findCode, shareMessage, type SharedProgram } from './compartilhar.ts';

const program: SharedProgram = {
  name: 'Força & Glúteo 🍑',
  routines: [
    {
      code: 'A1', name: 'peito e tríceps', weekday: 0,
      slots: [
        {
          main: { key: 'supino-reto-barra' }, sets: 4, repsMin: 6, repsMax: 10, restSec: 300, priority: true,
          subs: [{ key: 'supino-maquina' }, { name: 'Supino máquina hammer', muscle: 'peito', equipment: 'maquina', kind: 'carga' }],
        },
        { main: { name: 'Supino máquina hammer', muscle: 'peito', equipment: 'maquina', kind: 'carga' }, subs: [], sets: 3, repsMin: 12, repsMax: 12, restSec: 60, priority: false },
      ],
    },
    { code: 'B', name: '', weekday: null, slots: [] },
  ],
};

describe('código da ficha', () => {
  test('vai e volta igual', () => {
    assert.deepEqual(decodeProgram(encodeProgram(program)), program);
  });

  test('números do catálogo não se repetem', () => {
    assert.equal(new Set(CATALOG.map((c) => exerciseNumber(c.key))).size, CATALOG.length);
  });

  test('o número de um exercício publicado nunca muda (links antigos dependem dele)', () => {
    assert.equal(exerciseNumber('supino-reto-barra'), 49225);
  });

  test('link gerado quando o catálogo tinha 108 exercícios continua abrindo', () => {
    const old = decodeProgram('AEDEC3TUNFTWCAABAFAQABYCYBEQGCAMABNAD5VOIBJAGCAMABNAAZ6C');
    assert.equal(old.name, 'Antiga');
    assert.deepEqual(old.routines[0].slots.map((x) => [x.main, ...x.subs]), [[{ key: 'supino-reto-barra' }, { key: 'flexao-braco' }], [{ key: 'prancha' }]]);
  });

  test('acha o código na mensagem inteira, mesmo com o nome da ficha em maiúsculas', () => {
    const p = { ...program, name: 'HIPERTROFIAMAXIMATOTAL' };
    const code = encodeProgram(p);
    assert.equal(findCode(`[27/12 10:00] Heitor: ${shareMessage(p, code)}\nolha aí`), code);
    assert.equal(findCode('oi, tudo bem?'), null);
  });

  test('link cortado ou trocado dá erro claro, não uma ficha errada', () => {
    const code = encodeProgram(program);
    assert.throws(() => decodeProgram(code.slice(0, -10)), /incompleto/);
    assert.throws(() => decodeProgram((code[0] === 'A' ? 'B' : 'A') + code.slice(1)), /incompleto/);
    assert.throws(() => decodeProgram(''), /incompleto/);
  });

  test('nome comprido com emoji é cortado sem quebrar', () => {
    const long = decodeProgram(encodeProgram({ name: '💪'.repeat(100) + '\ud83d', routines: [] }));
    assert.equal(long.name, '💪'.repeat(63));
  });
});
