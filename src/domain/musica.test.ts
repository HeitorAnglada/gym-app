import assert from 'node:assert/strict';
import { test } from 'node:test';

import { musicView, type SpotifyState } from './musica.ts';

const track = { title: 'Música', artist: 'Artista', playing: false, canNext: true, canPrevious: true, art: null };
const state = (over: Partial<SpotifyState> = {}): SpotifyState => ({ installed: true, access: true, track, ...over });

test('barra de música: some sem módulo, sem Spotify ou desligada nos ajustes', () => {
  assert.equal(musicView(true, null), 'nada');
  assert.equal(musicView(true, state({ installed: false })), 'nada');
  assert.equal(musicView(false, state()), 'nada');
});

test('barra de música: convida a conectar, avisa que está parado ou mostra a faixa (mesmo pausada)', () => {
  assert.equal(musicView(true, state({ access: false, track: null })), 'conectar');
  assert.equal(musicView(true, state({ track: null })), 'parado');
  assert.equal(musicView(true, state()), 'tocando');
});
