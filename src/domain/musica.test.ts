import assert from 'node:assert/strict';
import { test } from 'node:test';

import { musicView, playerNames, type MusicState } from './musica.ts';

const track = { player: 'ytmusic' as const, title: 'Música', artist: 'Artista', playing: false, canNext: true, canPrevious: true, art: null };
const state = (over: Partial<MusicState> = {}): MusicState => ({ installed: ['spotify'], access: true, track, ...over });

test('barra de música: some sem módulo, sem app de música ou desligada nos ajustes', () => {
  assert.equal(musicView(true, null), 'nada');
  assert.equal(musicView(true, state({ installed: [] })), 'nada');
  assert.equal(musicView(false, state()), 'nada');
});

test('barra de música: convida a conectar, avisa que está parado ou mostra a faixa (mesmo pausada)', () => {
  assert.equal(musicView(true, state({ access: false, track: null })), 'conectar');
  assert.equal(musicView(true, state({ track: null })), 'parado');
  assert.equal(musicView(true, state()), 'tocando');
});

test('nomes dos apps de música instalados', () => {
  assert.equal(playerNames(['ytmusic']), 'YouTube Music');
  assert.equal(playerNames(['spotify', 'ytmusic']), 'Spotify e YouTube Music');
});
