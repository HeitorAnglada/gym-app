/**
 * Desenho do corpo da animação: troncos, braços e pernas com volume e os músculos por cima,
 * o alvo em açaí forte (pulsando com a contração) e os auxiliares em açaí escuro.
 * Tudo vira uma lista de caminhos SVG (`Shape`), então o mesmo código desenha no app e em
 * qualquer página: sem imagem, sem internet.
 */
import { figureAt, skeletonAt, VIEW, type MuscleId, type Movement, type Pt, type Side, type Skeleton } from './movimento.ts';

export interface Shape {
  d: string;
  fill?: string;
  stroke?: string;
  sw?: number;
  op?: number;
}

export const PAL = {
  body: '#77717F',
  bodyHi: '#958E9E',
  bodyFar: '#46414D',
  edge: '#242128',
  hair: '#2B2731',
  shorts: '#34303B',
  shortsFar: '#26232B',
  shoe: '#D8D4DE',
  shoeFar: '#6A6572',
  prop: '#A5A1AC',
  propDark: '#29262E',
  frame: '#4A4651',
  bench: '#3B3643',
  benchHi: '#575062',
  primary: '#9B55CC',
  glow: '#D29BF5',
  secondary: '#6A3399',
};

// ---------------------------------------------------------------------------
// geometria

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const plus = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const len = (a: Pt) => Math.hypot(a[0], a[1]) || 1;
const unit = (a: Pt): Pt => mul(a, 1 / len(a));
/** Gira 90° no sentido do relógio da tela (y para baixo). */
const rotCW = (a: Pt): Pt => [-a[1], a[0]];
const rotCCW = (a: Pt): Pt => [a[1], -a[0]];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const f = (n: number) => (Math.round(n * 10) / 10).toString();
const P = (p: Pt) => `${f(p[0])} ${f(p[1])}`;

export function circle(c: Pt, r: number): string {
  return `M${f(c[0] - r)} ${f(c[1])}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
}

/** Cápsula afinando de a (meia-largura wa) até b (wb). */
export function capsule(a: Pt, b: Pt, wa: number, wb: number): string {
  const u = unit(sub(b, a));
  const n = rotCW(u);
  const a1 = plus(a, mul(n, wa)), a2 = plus(a, mul(n, -wa));
  const b1 = plus(b, mul(n, wb)), b2 = plus(b, mul(n, -wb));
  return `M${P(a1)}L${P(b1)}A${f(wb)} ${f(wb)} 0 0 0 ${P(b2)}L${P(a2)}A${f(wa)} ${f(wa)} 0 0 0 ${P(a1)}Z`;
}

/** Contorno fechado e suave passando perto dos pontos. */
function smooth(pts: Pt[]): string {
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${P(mid(pts[pts.length - 1], pts[0]))}`;
  for (let i = 0; i < pts.length; i++) d += `Q${P(pts[i])} ${P(mid(pts[i], pts[(i + 1) % pts.length]))}`;
  return d + 'Z';
}

/** Barriga do músculo: lente de a até b, estufando `out` para o lado n e `inn` para o outro. */
function lens(a: Pt, b: Pt, n: Pt, out: number, inn: number): string {
  const d = sub(b, a);
  const p = unit(rotCW(d));
  if (Math.abs(dot(p, n)) > 0.05 && dot(p, n) < 0) {
    // mesmo desenho começando pela outra ponta: todas as lentes giram para o mesmo lado,
    // então dá para juntar várias num caminho só sem abrir furo onde se cruzam
    return lens(b, a, n, out, inn);
  }
  const k = 1.33;
  const c1 = plus(plus(a, mul(d, 0.3)), mul(p, out * k)), c2 = plus(plus(a, mul(d, 0.7)), mul(p, out * k));
  const c3 = plus(plus(a, mul(d, 0.7)), mul(p, -inn * k)), c4 = plus(plus(a, mul(d, 0.3)), mul(p, -inn * k));
  return `M${P(a)}C${P(c1)} ${P(c2)} ${P(b)}C${P(c3)} ${P(c4)} ${P(a)}Z`;
}

// ---------------------------------------------------------------------------
// segmentos do corpo

type Seg = 'torso' | 'uarm' | 'farm' | 'thigh' | 'shin';

interface Frame { o: Pt; u: Pt; L: number; n: Pt }

/**
 * Referencial de um segmento: origem, direção ao longo dele e normal.
 * De lado, a normal aponta para a frente do corpo. De frente/costas, para fora (lado do braço).
 */
function frame(k: Skeleton, side: Side, seg: Seg, dir: 1 | -1): Frame {
  const ends: Record<Seg, [Pt, Pt]> = {
    torso: [k.hip, k.sh], uarm: [side.sh, side.el], farm: [side.el, side.ha], thigh: [side.hip, side.kn], shin: [side.kn, side.an],
  };
  const [o, e] = ends[seg];
  const d = sub(e, o);
  const u = unit(d);
  let n: Pt;
  if (!k.front) n = seg === 'torso' ? rotCW(u) : rotCCW(u);
  else {
    n = rotCW(u);
    if (n[0] * dir < 0 || (Math.abs(n[0]) < 0.05 && seg === 'torso' && dir < 0)) n = mul(n, -1);
  }
  return { o, u, L: len(d), n };
}

const at = (fr: Frame, s: number, lat: number): Pt => plus(plus(fr.o, mul(fr.u, fr.L * s)), mul(fr.n, lat));

/** Contorno: [posição ao longo, meia-largura na frente (ou fora), nas costas (ou dentro)]. */
type Profile = [number, number, number][];

const TORSO_SIDE: Profile = [
  [-0.1, 6, 8], [0.02, 7.5, 10.5], [0.16, 7.5, 9.5], [0.34, 7, 7], [0.52, 8.5, 8], [0.7, 12, 10], [0.84, 12.5, 10.5], [0.97, 8.5, 8.5], [1.05, 4, 5],
];
const TORSO_FRONT: Profile = [
  [-0.12, 10, 10], [0.04, 11.5, 11.5], [0.2, 10.8, 10.8], [0.38, 10.2, 10.2], [0.6, 13, 13], [0.8, 15.8, 15.8], [0.95, 17, 17], [1.03, 12, 12], [1.1, 5, 5],
];

/** Membros com o desenho dos músculos no contorno (coxa cheia em cima, panturrilha atrás…). */
const LIMB: Record<Exclude<Seg, 'torso'>, Profile> = {
  uarm: [[0, 6.6, 6.6], [0.22, 7, 6.8], [0.5, 6.2, 6.2], [0.8, 4.8, 5], [1, 4.6, 4.8]],
  farm: [[0, 4.7, 4.7], [0.25, 5.6, 5.2], [0.6, 4.3, 4.1], [1, 3.1, 3.1]],
  thigh: [[0, 9.4, 10.2], [0.3, 10, 9.2], [0.68, 7.8, 7.2], [0.92, 6.4, 5.8], [1, 6, 5.8]],
  shin: [[0, 6, 5.6], [0.26, 5, 7.6], [0.55, 4.3, 5.6], [0.85, 3.5, 3.5], [1, 3.4, 3.6]],
};
/** De frente as pernas ficam perto uma da outra: mais finas por dentro. */
const LIMB_FRONT: typeof LIMB = {
  ...LIMB,
  thigh: [[0, 7.4, 7], [0.3, 7.8, 7], [0.68, 6.6, 6], [1, 5.4, 5.2]],
  shin: [[0, 5.2, 5], [0.28, 6.2, 5.4], [0.6, 4.4, 4], [1, 3.4, 3.4]],
};

function outline(fr: Frame, prof: Profile, from = 0, to = 1): string {
  const pick = prof.filter(([t]) => t >= from && t <= to);
  const cap = (t: number, k: number, dir: 1 | -1) => plus(at(fr, t, 0), mul(fr.u, dir * k));
  const front = pick.map(([t, a]) => at(fr, t, a));
  const back = pick.map(([t, , b]) => at(fr, t, -b)).reverse();
  const [t0, a0, b0] = pick[0], [t1, a1, b1] = pick[pick.length - 1];
  return smooth([cap(t0, (a0 + b0) / 2.4, -1), ...front, cap(t1, (a1 + b1) / 2.4, 1), ...back]);
}

/** Tronco de frente: os dois lados são iguais, então a normal é sempre a horizontal. */
function torsoFrame(k: Skeleton): Frame {
  const fr = frame(k, k.near, 'torso', 1);
  return k.front ? { ...fr, n: [1, 0] } : fr;
}

const torsoPath = (k: Skeleton) => outline(torsoFrame(k), k.front ? TORSO_FRONT : TORSO_SIDE);

function limb(k: Skeleton, side: Side, seg: Exclude<Seg, 'torso'>, dir: 1 | -1, from = 0, to = 1): string {
  return outline(frame(k, side, seg, dir), (k.front ? LIMB_FRONT : LIMB)[seg], from, to);
}

function arm(k: Skeleton, s: Side, dir: 1 | -1): string[] {
  return [limb(k, s, 'uarm', dir), circle(s.el, 4.6), limb(k, s, 'farm', dir)];
}
/** Punho fechado (segurando) ou mão aberta apoiada no chão. */
function hand(s: Side, palm: boolean): string {
  if (palm) return capsule([s.ha[0] - 2.5, s.ha[1] + 0.5], [s.ha[0] + 7, s.ha[1] + 2], 3.4, 1.9);
  const u = unit(sub(s.ha, s.el));
  return capsule(plus(s.ha, mul(u, -2)), plus(s.ha, mul(u, 2.4)), 3.7, 4.1);
}
function leg(k: Skeleton, s: Side, dir: 1 | -1): string[] {
  return [limb(k, s, 'thigh', dir), circle(s.kn, k.front ? 5.2 : 5.7), limb(k, s, 'shin', dir)];
}

/** Tênis: o corpo e a sola, com a sola do lado oposto ao joelho. */
function shoe(k: Skeleton, s: Side): { body: string; sole: string } {
  if (k.front) {
    const c = plus(s.an, [0, 1.6]);
    return {
      body: smooth([[c[0] - 5, c[1] + 3.4], [c[0] - 4.8, c[1] - 1.5], [c[0], c[1] - 6], [c[0] + 4.8, c[1] - 1.5], [c[0] + 5, c[1] + 3.4]]),
      sole: `M${P([c[0] - 4, c[1] + 3])}L${P([c[0] + 4, c[1] + 3])}`,
    };
  }
  const u = unit(sub(s.toe, s.an));
  let d = rotCW(u);
  if (dot(d, sub(s.an, s.kn)) < 0) d = mul(d, -1);
  const q = (x: number, y: number) => plus(s.an, plus(mul(u, x), mul(d, y)));
  return {
    body: smooth([q(-5.6, 4), q(-6, -1), q(-4.5, -5.5), q(3.6, -5.5), q(7, -2), q(14.5, -0.4), q(17, 2.2), q(16, 4)]),
    sole: `M${P(q(-4.4, 3.4))}L${P(q(14.6, 3.4))}`,
  };
}

/** Cabeça com perfil de rosto (de lado), cabelo e orelha. */
function headShapes(k: Skeleton, back: boolean): { head: string; hair: string; ear?: string } {
  const up = k.front ? ([0, -1] as Pt) : unit(sub(k.head, k.sh));
  const n: Pt = k.front ? [1, 0] : rotCW(up);
  const q = (y: number, x: number) => plus(k.head, plus(mul(up, y), mul(n, x)));
  if (k.front) {
    return {
      head: smooth([q(-11, -3), q(-11, 3), q(-5, 7.6), q(3, 8.6), q(9.5, 5), q(9.5, -5), q(3, -8.6), q(-5, -7.6)]),
      hair: back
        ? smooth([q(-6.5, -4), q(-6.5, 4), q(-2, 8), q(4, 9), q(11, 5), q(11, -5), q(4, -9), q(-2, -8)])
        : smooth([q(1, -9), q(5, -6), q(6.5, 0), q(5, 6), q(1, 9), q(7, 9.4), q(12, 4), q(12, -4), q(7, -9.4)]),
    };
  }
  return {
    head: smooth([q(-10.5, 6.5), q(-9, 1), q(-5, -4), q(-3, -8.5), q(4, -10), q(10, -4), q(9.5, 4), q(4, 8.4), q(1.5, 7.6), q(-2, 11.4), q(-4, 7.8), q(-7, 8.6)]),
    hair: smooth([q(-3.5, -4.5), q(-4.5, -8.5), q(3, -11), q(11, -6), q(11.5, 3), q(7.5, 9), q(6, 3), q(2.5, 0), q(-0.5, -2)]),
    ear: circle(q(-0.8, -0.8), 1.9),
  };
}

// ---------------------------------------------------------------------------
// músculos: onde ficam em cada vista

/** [segmento, início, fim, lateral no início, lateral no fim, estufa para o lado n, estufa para o outro]. */
type Belly = [Seg, number, number, number, number, number, number];
type View = 'side' | 'front' | 'back';

const SIDE_MAP: Partial<Record<MuscleId, Belly[]>> = {
  peitoral: [['torso', 0.55, 0.97, 7, 7.5, 6, 4]],
  peitoralSup: [['torso', 0.75, 0.99, 7, 7, 5, 3]],
  abdomen: [['torso', 0.04, 0.56, 4, 4.5, 3.8, 2.5]],
  dorsal: [['torso', 0.38, 0.9, -5, -5.5, 2.5, 5.5]],
  lombar: [['torso', 0.02, 0.42, -5, -5, 2.5, 3.8]],
  trapezio: [['torso', 0.8, 1.13, -5.5, -2, 2.5, 4.5]],
  deltAnt: [['uarm', -0.12, 0.42, 2, 2, 4.8, 2.5]],
  deltLat: [['uarm', -0.2, 0.46, 0, 0, 6, 6]],
  deltPost: [['uarm', -0.12, 0.42, -2, -2, 2.5, 4.8]],
  biceps: [['uarm', 0.24, 0.9, 2.5, 2.5, 4.2, 2.6]],
  triceps: [['uarm', 0.12, 0.86, -2.5, -2.5, 2.6, 4.8]],
  antebraco: [['farm', 0.02, 0.62, 0, 0, 4.2, 3.8]],
  quadriceps: [['thigh', 0.08, 0.92, 3, 2.5, 6.5, 4.5]],
  posterior: [['thigh', 0.14, 0.9, -4, -3, 2.5, 5.5]],
  gluteo: [['thigh', -0.3, 0.3, -5, -4.5, 3.5, 7.5]],
  panturrilha: [['shin', 0.05, 0.58, -2.4, -2.4, 2.8, 5.2]],
};

const FRONT_MAP: Partial<Record<MuscleId, Belly[]>> = {
  peitoral: [['torso', 0.8, 0.78, 1.5, 14, 4.5, 7.5]],
  peitoralSup: [['torso', 0.88, 0.86, 1.5, 14, 3.5, 4.5]],
  abdomen: [['torso', 0.06, 0.6, 4, 4.5, 3.5, 3.5]],
  dorsal: [['torso', 0.45, 0.82, 9, 13.5, 3.5, 2]],
  trapezio: [['torso', 1.0, 0.98, 3.5, 14, 3.5, 2]],
  deltAnt: [['uarm', -0.16, 0.34, 0, 0, 5, 4.5]],
  deltLat: [['uarm', -0.18, 0.38, 1, 1, 6, 4]],
  biceps: [['uarm', 0.3, 0.9, 0, 0, 3.8, 3.8]],
  antebraco: [['farm', 0.02, 0.62, 0, 0, 4, 3.5]],
  quadriceps: [['thigh', 0.06, 0.92, 0, 0, 6, 6]],
  panturrilha: [['shin', 0.08, 0.55, 2, 2, 2.5, 1.5]],
};

const BACK_MAP: Partial<Record<MuscleId, Belly[]>> = {
  dorsal: [['torso', 0.32, 0.88, 2, 15, 6.5, 4]],
  trapezio: [['torso', 1.08, 0.55, 0.5, 0.5, 11, 0], ['torso', 0.98, 0.96, 3, 14, 3.5, 2.5]],
  lombar: [['torso', 0.04, 0.42, 3, 3, 3, 3]],
  deltPost: [['uarm', -0.16, 0.34, 0, 0, 5, 4.5]],
  deltLat: [['uarm', -0.18, 0.38, 1, 1, 6, 4]],
  triceps: [['uarm', 0.3, 0.9, 0, 0, 4, 4]],
  antebraco: [['farm', 0.02, 0.62, 0, 0, 4, 3.5]],
  gluteo: [['torso', -0.08, -0.12, 1, 12.5, 4, 8]],
  posterior: [['thigh', 0.12, 0.9, 0, 0, 5.5, 5.5]],
  panturrilha: [['shin', 0.04, 0.58, 0, 0, 5, 5]],
};

const MAPS: Record<View, Partial<Record<MuscleId, Belly[]>>> = { side: SIDE_MAP, front: FRONT_MAP, back: BACK_MAP };

function bellies(k: Skeleton, view: View, id: MuscleId, swell: number, segs: Seg[]): { near: string[]; far: string[] } {
  const out = { near: [] as string[], far: [] as string[] };
  for (const [seg, s0, s1, l0, l1, o, i] of MAPS[view][id] ?? []) {
    if (!segs.includes(seg)) continue;
    const sides: [Side, 1 | -1, 'near' | 'far'][] = k.front ? [[k.near, 1, 'near'], [k.far, -1, 'near']] : [[k.near, 1, 'near'], [k.far, 1, 'far']];
    for (const [side, dir, where] of sides) {
      // o tronco de lado é um só: não desenha de novo do lado de trás
      if (seg === 'torso' && where === 'far') continue;
      const fr = frame(k, side, seg, dir);
      const torsoFront = seg === 'torso' && k.front;
      const a = torsoFront ? plus(at(fr, s0, 0), [dir * l0, 0]) : at(fr, s0, l0);
      const b = torsoFront ? plus(at(fr, s1, 0), [dir * l1, 0]) : at(fr, s1, l1);
      // músculo em pé no meio do tronco (trapézio): estufa para o lado de fora, um de cada lado
      const upright = Math.abs(l1 - l0) < 0.5;
      const n: Pt = torsoFront ? (upright ? [dir, 0] : fr.u) : fr.n;
      out[where].push(lens(a, b, n, o * swell, i * swell));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// cena

export interface SceneOpts {
  /** 0 = alongado, 1 = contraído. Controla a pose e o "pulsar" do músculo alvo. */
  contraction: number;
  /** Desenha os aparelhos (barra, banco…). */
  props?: boolean;
}

/** Fibras: duas curvas finas acompanhando a barriga do músculo. */
function fibers(d: string): string {
  const v = [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((x) => +x[0]);
  const a: Pt = [v[0], v[1]], c1: Pt = [v[2], v[3]], c2: Pt = [v[4], v[5]], b: Pt = [v[6], v[7]], c3: Pt = [v[8], v[9]], c4: Pt = [v[10], v[11]];
  const mix = (p: Pt, q: Pt, t: number): Pt => plus(mul(p, 1 - t), mul(q, t));
  const in0 = mix(a, b, 0.1), in1 = mix(a, b, 0.9);
  return [0.3, 0.68].map((t) => `M${P(in0)}C${P(mix(c1, c4, t))} ${P(mix(c2, c3, t))} ${P(in1)}`).join('');
}

/** Relevo do corpo parado: os músculos que aparecem em cada vista, em cinza claro. */
const RELIEF: Record<View, MuscleId[]> = {
  side: ['peitoral', 'dorsal', 'deltLat', 'triceps', 'antebraco', 'quadriceps', 'panturrilha'],
  front: ['peitoral', 'abdomen', 'deltLat', 'biceps', 'antebraco', 'quadriceps', 'panturrilha'],
  back: ['dorsal', 'deltPost', 'triceps', 'antebraco', 'posterior', 'panturrilha'],
};

function viewOf(m: Movement): View {
  return !m.front ? 'side' : m.back ? 'back' : 'front';
}

/** Tudo o que se desenha num quadro da animação, de trás para a frente. */
export function sceneAt(m: Movement, t: number, opts: SceneOpts): Shape[] {
  const k = skeletonAt(m, t);
  const fig = figureAt(m, t);
  const view = viewOf(m);
  const c = opts.contraction;
  const out: Shape[] = [];
  const showProps = opts.props ?? true;

  if (showProps) apparatus(fig, out);

  const muscles = m.muscles ?? { p: [], s: [] };
  const all: [MuscleId, boolean][] = [...muscles.s.map((id) => [id, false] as [MuscleId, boolean]), ...muscles.p.map((id) => [id, true] as [MuscleId, boolean])];
  const paint = (paths: string[], primary: boolean, far: boolean) => {
    for (const d of paths) {
      if (primary) {
        if (!far) out.push({ d, stroke: PAL.glow, sw: 2 + 2.5 * c, op: 0.1 + 0.16 * c });
        out.push({ d, fill: PAL.primary, op: (far ? 0.45 : 1) * (0.78 + 0.22 * c) });
        if (!far) out.push({ d: fibers(d), stroke: PAL.glow, sw: 0.7, op: 0.35 + 0.45 * c });
      } else out.push({ d, fill: PAL.secondary, op: far ? 0.45 : 0.9 });
    }
  };
  const muscleLayer = (where: 'near' | 'far', segs: Seg[]) => {
    for (const [id, primary] of all) paint(bellies(k, view, id, primary ? 1 + 0.18 * c : 1, segs)[where], primary, where === 'far');
  };
  const relief = (segs: Seg[]) => {
    const d = RELIEF[view].flatMap((id) => bellies(k, view, id, 0.8, segs).near).join('');
    if (d) out.push({ d, fill: PAL.bodyHi, op: 0.34 });
  };
  /** Contorno escuro por baixo e cor por cima: o membro inteiro vira uma forma só, sem emenda na junta. */
  const solid = (paths: string[], fill: string) => {
    out.push({ d: paths.join(''), stroke: PAL.edge, sw: 2.2 });
    for (const d of paths) out.push({ d, fill });
  };
  const wear = (s: Side, dir: 1 | -1, far: boolean) => {
    const sh = shoe(k, s);
    out.push({ d: sh.body, fill: far ? PAL.shoeFar : PAL.shoe, stroke: PAL.edge, sw: 0.8 });
    out.push({ d: sh.sole, stroke: far ? PAL.shortsFar : PAL.primary, sw: 1.5 });
    out.push({ d: limb(k, s, 'thigh', dir, 0, 0.35), fill: far ? PAL.shortsFar : PAL.shorts, stroke: far ? PAL.shortsFar : PAL.shorts, sw: 1.6 });
  };
  const waist = outline(torsoFrame(k), k.front ? TORSO_FRONT : TORSO_SIDE, -0.2, 0.2);
  const face = () => {
    const h = headShapes(k, view === 'back');
    solid([capsule(k.sh, plus(k.sh, mul(sub(k.head, k.sh), 0.8)), 5.4, 4.8), h.head], PAL.body);
    out.push({ d: h.hair, fill: PAL.hair });
    if (h.ear) out.push({ d: h.ear, fill: PAL.bodyHi });
  };
  const palm = !!m.palm;

  if (!k.front) {
    solid(leg(k, k.far, 1), PAL.bodyFar);
    wear(k.far, 1, true);
    solid([...arm(k, k.far, 1), hand(k.far, palm)], PAL.bodyFar);
    muscleLayer('far', ['uarm', 'farm', 'thigh', 'shin']);
    if (showProps) heldProps(fig, out, 'far');
    face();
    solid([torsoPath(k)], PAL.body);
    relief(['torso']);
    solid(leg(k, k.near, 1), PAL.body);
    out.push({ d: waist, fill: PAL.shorts });
    wear(k.near, 1, false);
    relief(['shin']);
    muscleLayer('near', ['torso', 'thigh', 'shin']);
    if (showProps) heldProps(fig, out, 'behind');
    solid([...arm(k, k.near, 1), hand(k.near, palm)], PAL.body);
    relief(['uarm', 'farm']);
    muscleLayer('near', ['uarm', 'farm']);
  } else {
    solid([...leg(k, k.near, 1), ...leg(k, k.far, -1)], PAL.body);
    face();
    solid([torsoPath(k)], PAL.body);
    relief(['torso', 'shin']);
    out.push({ d: waist, fill: PAL.shorts });
    wear(k.near, 1, false);
    wear(k.far, -1, false);
    if (showProps) heldProps(fig, out, 'behind');
    // braço por trás do tronco quando a gente vê as costas e a mão está na frente do corpo
    solid([...arm(k, k.near, 1), hand(k.near, false)], PAL.body);
    solid([...arm(k, k.far, -1), hand(k.far, false)], PAL.body);
    relief(['uarm', 'farm']);
    muscleLayer('near', ['torso', 'uarm', 'farm', 'thigh', 'shin']);
  }
  if (showProps) heldProps(fig, out, 'front');
  return out;
}

/** Aparelhos parados, atrás do corpo: estofados, pés, colunas e polias. */
function apparatus(fig: ReturnType<typeof figureAt>, out: Shape[]) {
  const G = VIEW.ground;
  const foot = (x: number) => out.push({ d: `M${P([x - 8, G - 1.5])}L${P([x + 8, G - 1.5])}`, stroke: PAL.frame, sw: 3 });
  for (const [a, b0] of fig.props.lines) {
    // pé que encosta no chão ganha uma base
    const down = b0[1] >= 172;
    const b: Pt = down ? [b0[0], G - 1.5] : b0;
    out.push({ d: `M${P(a)}L${P(b)}`, stroke: PAL.frame, sw: 4 });
    if (down && Math.abs(a[0] - b[0]) < 1) foot(b[0]);
  }
  for (const t of fig.props.towers) {
    out.push({ d: roundRect(t.x - 4, t.top, 8, G - t.top, 2.5), fill: PAL.frame });
    // pilha de pesos
    out.push({ d: roundRect(t.x - 6, G - 44, 12, 42, 2), fill: PAL.propDark, stroke: PAL.frame, sw: 1 });
    let slots = '';
    for (let y = G - 38; y < G - 4; y += 6) slots += `M${P([t.x - 4.5, y])}L${P([t.x + 4.5, y])}`;
    out.push({ d: slots, stroke: PAL.frame, sw: 1.2 });
    out.push({ d: `M${P([t.x, t.wheel[1]])}L${P(t.wheel)}`, stroke: PAL.frame, sw: 4 });
  }
  for (const r of fig.props.rects) {
    out.push({ d: roundRect(r.x, r.y, r.w, r.h, Math.min(3.5, r.w / 2, r.h / 2)), fill: PAL.bench });
    if (r.w > r.h) out.push({ d: `M${P([r.x + 4, r.y + 1.6])}L${P([r.x + r.w - 4, r.y + 1.6])}`, stroke: PAL.benchHi, sw: 1.4 });
  }
  for (const [a, b] of fig.props.slabs) {
    out.push({ d: `M${P(a)}L${P(b)}`, stroke: PAL.bench, sw: 9 });
    out.push({ d: `M${P(a)}L${P(b)}`, stroke: PAL.benchHi, sw: 1.2, op: 0.7 });
  }
  for (const [a, b] of fig.props.cables) {
    out.push({ d: `M${P(a)}L${P(b)}`, stroke: PAL.prop, sw: 1.3 });
    out.push({ d: circle(a, 4), fill: PAL.propDark, stroke: PAL.prop, sw: 1.6 });
  }
  for (const [a, b] of fig.props.levers) {
    out.push({ d: `M${P(a)}L${P(b)}`, stroke: PAL.frame, sw: 4 });
    out.push({ d: circle(a, 3.4), fill: PAL.prop });
  }
}

function hexagon(c: Pt, r: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${i ? 'L' : 'M'}${P([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)])}`;
  }).join('') + 'Z';
}

function heldProps(fig: ReturnType<typeof figureAt>, out: Shape[], layer: 'far' | 'behind' | 'front') {
  if (layer === 'far') {
    // o halter da outra mão
    for (const c of fig.props.farDots) out.push({ d: hexagon(c, 6.6), fill: PAL.propDark, stroke: PAL.frame, sw: 1.6 });
    return;
  }
  if (layer === 'behind') {
    for (const [a, b] of fig.props.bars) {
      out.push({ d: `M${P(a)}L${P(b)}`, stroke: PAL.edge, sw: 4.4 }, { d: `M${P(a)}L${P(b)}`, stroke: PAL.prop, sw: 2.8 });
    }
    for (const [a, b] of fig.props.plates) {
      // duas anilhas de cada lado: a maior por dentro
      const outward = a[0] < 100 ? -1 : 1;
      out.push({ d: roundRect(a[0] - 2.5, a[1] - 5, 5, b[1] - a[1] + 10, 2), fill: PAL.prop, stroke: PAL.edge, sw: 1 });
      out.push({ d: roundRect(a[0] + outward * 5.5 - 2, a[1], 4, b[1] - a[1], 1.6), fill: PAL.frame, stroke: PAL.edge, sw: 1 });
    }
    for (const c of fig.props.flat) {
      out.push({ d: `M${P([c[0] - 9, c[1]])}L${P([c[0] + 9, c[1]])}`, stroke: PAL.prop, sw: 2.6 });
      for (const x of [-9, 9]) out.push({ d: roundRect(c[0] + x - 3.2, c[1] - 6, 6.4, 12, 2), fill: PAL.prop, stroke: PAL.edge, sw: 1 });
    }
    return;
  }
  for (const dt of fig.props.dots) {
    if (dt.kind === 'bar') {
      // anilha translúcida: dá para ver o músculo atrás dela
      out.push({ d: circle(dt.c, 13), fill: PAL.propDark, op: 0.5 });
      out.push({ d: circle(dt.c, 12.4), stroke: PAL.prop, sw: 2.6 });
      out.push({ d: circle(dt.c, 7.6), stroke: PAL.frame, sw: 1.8 });
      out.push({ d: circle(dt.c, 3), fill: PAL.prop, stroke: PAL.edge, sw: 1 });
    } else if (dt.kind === 'dumbbell') {
      out.push({ d: hexagon(dt.c, 7.4), fill: PAL.propDark, stroke: PAL.prop, sw: 2 });
      out.push({ d: circle(dt.c, 2.2), fill: PAL.prop });
    } else if (dt.kind === 'wheel') {
      out.push({ d: circle(dt.c, 7), fill: PAL.propDark, stroke: PAL.prop, sw: 2.4 });
      out.push({ d: circle(dt.c, 2.2), fill: PAL.prop });
    } else out.push({ d: circle(dt.c, 5), fill: PAL.benchHi, stroke: PAL.prop, sw: 1.4 });
  }
}

export function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}V${f(y + h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}H${f(x + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y + h - r)}V${f(y + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}Z`;
}

// ---------------------------------------------------------------------------
// mapa do corpo (frente e costas, parado) com os músculos do exercício

const MAP_FRONT: Movement = {
  front: true, anchor: 'an', at: [null, 170],
  a: { torso: -90, uarm: 80, farm: 86, thigh: 94, shin: 90 }, b: { torso: -90, uarm: 80, farm: 86, thigh: 94, shin: 90 },
};

export function bodyMap(muscles: { p: MuscleId[]; s: MuscleId[] }, back: boolean): Shape[] {
  return sceneAt({ ...MAP_FRONT, back, muscles }, 0, { contraction: 0.6, props: false });
}

/**
 * Quadro (viewBox) que cabe o movimento inteiro com folga, para o corpo ocupar o espaço
 * em vez de ficar pequeno no canto. Sempre inclui o chão. Proporção fixa `ratio` (largura/altura).
 */
export function fitBox(m: Movement, ratio: number, pad = 12): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (p: Pt, r = 0) => {
    x0 = Math.min(x0, p[0] - r); x1 = Math.max(x1, p[0] + r);
    y0 = Math.min(y0, p[1] - r); y1 = Math.max(y1, p[1] + r);
  };
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const k = skeletonAt(m, t);
    const fig = figureAt(m, t);
    take(k.head, 10);
    for (const s of [k.near, k.far]) for (const p of Object.values(s)) take(p as Pt, 9);
    for (const d of fig.props.dots) take(d.c, d.kind === 'bar' ? 13 : 7);
    for (const r of fig.props.rects) { take([r.x, r.y]); take([r.x + r.w, r.y + r.h]); }
    for (const [a, b] of [...fig.props.slabs, ...fig.props.bars]) { take(a, 5); take(b, 5); }
    for (const [a] of fig.props.levers) take(a, 5);
    for (const w of fig.props.towers) { take([w.x, w.top], 6); take(w.wheel, 4); }
  }
  y1 = Math.max(y1, 178);
  x0 -= pad; x1 += pad; y0 -= pad; y1 += 4;
  let w = x1 - x0, h = y1 - y0;
  if (w / h < ratio) { const nw = h * ratio; x0 -= (nw - w) / 2; w = nw; }
  else { const nh = w / ratio; y0 -= nh - h; h = nh; }
  return [x0, y0, w, h];
}
