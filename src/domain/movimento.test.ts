import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CATALOG } from '../data/catalog.ts';
import { figureAt, movementFor, MOVEMENTS, phase, poseT, skeletonAt, VIEW, type Movement, type MovementName } from './movimento.ts';

describe('animação dos exercícios', () => {
  test('todo exercício do catálogo tem animação', () => {
    for (const c of CATALOG) assert.ok(movementFor(c.name, c.muscle), c.key);
  });

  test('pelo nome, com acento ou não, e pelo grupo quando o nome não ajuda', () => {
    assert.equal(movementFor('Crossover na polia média/alta', 'peito'), 'crossover');
    assert.equal(movementFor('Supino reto com halteres', 'peito'), 'supino');
    assert.equal(movementFor('Tríceps testa (barra W ou halteres)', 'triceps'), 'tricepsTesta');
    assert.equal(movementFor('Triceps corda na polia', 'triceps'), 'tricepsPolia');
    assert.equal(movementFor('Flexão de braço', 'peito'), 'flexao');
    assert.equal(movementFor('Cadeira flexora', 'posterior'), 'flexora');
    assert.equal(movementFor('Meu exercício', 'costas'), 'remada');
    assert.equal(movementFor('Meu exercício', null), null);
  });

  test('o boneco fica dentro do quadro em todo o movimento', () => {
    for (const [name, m] of Object.entries(MOVEMENTS)) {
      for (let i = 0; i <= 10; i++) {
        const f = figureAt(m, i / 10);
        for (const [a, b] of f.bones) {
          for (const [x, y] of [a, b]) {
            assert.ok(Number.isFinite(x) && Number.isFinite(y), name);
            assert.ok(x >= -2 && x <= VIEW.w + 2 && y >= -2 && y <= VIEW.h + 2, `${name} t=${i / 10}: (${x.toFixed(0)}, ${y.toFixed(0)})`);
          }
        }
      }
    }
  });

  test('variações usam o próprio movimento, não o de outro exercício', () => {
    const cases: [string, string, MovementName][] = [
      ['Mesa flexora', 'posterior', 'mesaFlexora'],
      ['Flexora vertical unilateral em pé', 'posterior', 'flexoraEmPe'],
      ['Flexão nórdica', 'posterior', 'nordica'],
      ['Agachamento búlgaro no banco', 'quadriceps', 'bulgaro'],
      ['Passada / afundo com halteres', 'quadriceps', 'afundo'],
      ['Levantamento terra', 'posterior', 'terraConvencional'],
      ['RDL / terra romeno com halteres', 'posterior', 'terra'],
      ['Panturrilha sentado', 'panturrilha', 'panturrilhaSentado'],
      ['Panturrilha no leg press', 'panturrilha', 'panturrilhaLegPress'],
      ['Abdução na máquina', 'gluteo', 'abducao'],
      ['Glúteo coice na polia', 'gluteo', 'coiceGluteo'],
      ['Tríceps coice na polia baixa', 'triceps', 'tricepsCoice'],
      ['Tríceps no banco (mergulho)', 'triceps', 'tricepsBanco'],
      ['Tríceps testa no banco inclinado', 'triceps', 'tricepsTestaInclinado'],
      ['Crucifixo / Peck deck (voador)', 'peito', 'crucifixo'],
      ['Crucifixo reto com halteres', 'peito', 'crucifixoReto'],
      ['Crucifixo invertido no peck deck', 'ombro', 'peckInvertido'],
      ['Crucifixo invertido com halteres (banco 45°)', 'ombro', 'crucifixoInvertido'],
      ['Abdominal infra na paralela', 'core', 'abdominalInfra'],
      ['Supino declinado com barra', 'peito', 'supinoDeclinado'],
      ['Supino máquina articulada', 'peito', 'supinoMaquina'],
      ['Supino inclinado na máquina articulada', 'peito', 'supinoInclinado'],
      ['Crucifixo inclinado com halteres', 'peito', 'crucifixoInclinado'],
      ['Remada articulada pronada', 'costas', 'remadaMaquina'],
      ['Hack squat na máquina', 'quadriceps', 'hack'],
      ['Abdominal na máquina', 'core', 'abdominalMaquina'],
      ['Dips na máquina', 'triceps', 'dipsMaquina'],
      ['Paralelas / Dips', 'peito', 'paralelas'],
      ['Rosca no banco Scott', 'biceps', 'roscaScott'],
      ['Rosca no banco inclinado 45°', 'biceps', 'roscaInclinada'],
      ['Agachamento com halteres', 'quadriceps', 'agachamentoHalteres'],
      ['Agachamento sem peso', 'quadriceps', 'agachamentoSemPeso'],
      ['Agachamento frontal com barra', 'quadriceps', 'agachamentoFrontal'],
      ['Agachamento búlgaro no Smith', 'quadriceps', 'bulgaroSmith'],
      ['Leg press horizontal', 'quadriceps', 'legPressHorizontal'],
      ['Subida no banco (step-up) com halteres', 'quadriceps', 'subidaBanco'],
      ['Afundo reverso com halteres', 'quadriceps', 'afundoReverso'],
      ['Stiff unilateral com halteres', 'posterior', 'stiffUnilateral'],
      ['Levantamento terra sumô', 'gluteo', 'terraSumo'],
      ['Ponte de glúteo no chão', 'gluteo', 'ponteGluteo'],
      ['Cadeira adutora', 'gluteo', 'adutora'],
      ['Cadeira abdutora', 'gluteo', 'abducao'],
      ['Extensão lombar no banco romano', 'costas', 'extensaoLombar'],
      ['Superman no chão', 'costas', 'superman'],
      ['Remada invertida na barra', 'costas', 'remadaInvertida'],
      ['Remada com peito apoiado no banco', 'costas', 'remadaApoiada'],
      ['Pullover com halter', 'costas', 'pullover'],
      ['Pullover na polia', 'costas', 'pulldownBracoReto'],
      ['Crossover na polia baixa', 'peito', 'crossoverBaixo'],
      ['Crucifixo invertido na polia', 'ombro', 'crucifixoInvertidoPolia'],
      ['Desenvolvimento Arnold com halteres', 'ombro', 'desenvolvimentoArnold'],
      ['Flexão diamante', 'triceps', 'flexao'],
      ['Flexão inclinada (mãos no banco)', 'peito', 'flexaoInclinada'],
      ['Flexão declinada (pés no banco)', 'peito', 'flexaoDeclinada'],
      ['Elevação de pernas na barra', 'core', 'elevacaoPernasBarra'],
      ['Prancha lateral', 'core', 'pranchaLateral'],
      ['Abdominal bicicleta', 'core', 'abdominalBicicleta'],
      ['Escalador (mountain climber)', 'core', 'escalador'],
    ];
    for (const [name, muscle, mv] of cases) assert.equal(movementFor(name, muscle), mv, name);
  });

  /** Esqueleto com o músculo alongado (0) até contraído (1). */
  const at = (k: MovementName, c: number) => { const m: Movement = MOVEMENTS[k]; return skeletonAt(m, poseT(m, c)); };

  test('mão ou pé apoiado não sai do lugar', () => {
    const fixed: [MovementName, 'ha' | 'an' | 'toe'][] = [
      ['flexao', 'ha'], ['flexao', 'toe'], ['prancha', 'ha'], ['tricepsBanco', 'ha'], ['tricepsBanco', 'an'],
      ['elevacaoPelvica', 'an'], ['afundo', 'an'], ['bulgaro', 'an'], ['panturrilhaLegPress', 'an'], ['barraFixa', 'ha'],
    ];
    for (const [k, j] of fixed) {
      const p0 = at(k, 0).near[j];
      for (let i = 1; i <= 10; i++) {
        const p = at(k, i / 10).near[j];
        // na barra fixa vista de frente só a altura é presa
        const d = k === 'barraFixa' ? Math.abs(p[1] - p0[1]) : Math.hypot(p[0] - p0[0], p[1] - p0[1]);
        assert.ok(d < 1, `${k}: ${j} andou ${d.toFixed(1)}`);
      }
    }
  });

  test('o esforço vai para o lado certo', () => {
    assert.ok(at('elevacaoPelvica', 1).hip[1] < at('elevacaoPelvica', 0).hip[1] - 15, 'quadril sobe na elevação pélvica');
    for (const k of ['agachamento', 'afundo', 'bulgaro', 'goblet', 'terraConvencional', 'tricepsBanco'] as const) {
      assert.ok(at(k, 1).hip[1] < at(k, 0).hip[1] - 10, `${k}: contrai subindo`);
    }
    for (let i = 0; i <= 10; i++) {
      const s = at('facePull', i / 10);
      assert.ok(s.near.el[1] > s.head[1], 'face pull: cotovelo não passa por cima da cabeça');
    }
  });

  test('vai e volta', () => {
    assert.equal(phase(0, 2), 0);
    assert.ok(Math.abs(phase(1, 2) - 1) < 1e-9);
    assert.ok(phase(2, 2) < 1e-9);
  });
});
