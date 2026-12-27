import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

import { CATALOG } from './catalog.ts';

const DIR = new URL('../../assets/exercicios/', import.meta.url);

test('vídeos dos exercícios: arquivo, lista e catálogo batem, e cada um é leve', () => {
  const src = readFileSync(new URL('./videos.ts', import.meta.url), 'utf8');
  const listed = [...src.matchAll(/^ {2}'([^']+)': require\('\.\.\/\.\.\/assets\/exercicios\/([^']+)\.mp4'\)/gm)].map((m) => {
    assert.equal(m[1], m[2], 'a key e o nome do arquivo são os mesmos');
    return m[1];
  });
  const files = readdirSync(DIR).filter((f) => f.endsWith('.mp4')).map((f) => f.replace('.mp4', ''));
  assert.deepEqual([...listed].sort(), files.sort());
  const keys = new Set(CATALOG.map((c) => c.key));
  for (const k of listed) {
    assert.ok(keys.has(k), `${k} não existe no catálogo`);
    const kb = statSync(new URL(`${k}.mp4`, DIR)).size / 1024;
    assert.ok(kb < 300, `${k}.mp4 tem ${kb.toFixed(0)} KB (limite 300)`);
  }
});
