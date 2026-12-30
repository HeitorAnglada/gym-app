/**
 * Animação dos exercícios: um boneco desenhado em SVG que vai e volta entre duas poses.
 * Tudo é calculado aqui, sem arquivo de imagem, então funciona offline e vale para
 * exercícios criados pelo usuário (pelo nome ou, sem acerto, pelo grupo muscular).
 *
 * Ângulos em graus no sistema do SVG (y para baixo): 0 = direita, 90 = baixo, -90 = cima, 180 = esquerda.
 * O boneco de lado olha para a direita. Cada segmento tem ângulo absoluto, não relativo ao anterior.
 */

/** `ground` é a sola do tênis: o tornozelo de quem está em pé fica 4 px acima. */
export const VIEW = { w: 200, h: 180, ground: 176 } as const;

const LEN = { torso: 45, neck: 14, uarm: 27, farm: 25, thigh: 36, shin: 34, foot: 13, shoulder: 14, hip: 8 } as const;

export type Pt = [number, number];
type Joint = 'hip' | 'sh' | 'el' | 'ha' | 'kn' | 'an' | 'toe' | 'head';

interface Pose {
  torso: number;
  uarm: number;
  farm: number;
  thigh: number;
  shin: number;
  foot?: number;
  /** Sobe os ombros (encolhimento), em px. */
  lift?: number;
}

type Prop =
  | { kind: 'bar' | 'dumbbell' | 'pad' | 'wheel'; at: Joint; dx?: number; dy?: number; /** Halter visto de lado (cabo na horizontal). */ flat?: boolean; /** Barra de frente: quanto passa da mão, em px (padrão 22). */ reach?: number }
  | { kind: 'cable'; from: Pt; to: Joint }
  /** Braço da máquina, do eixo até a mão. */
  | { kind: 'lever'; from: Pt; to: Joint }
  /** Encosto que anda com o tronco (hack). */
  | { kind: 'backpad' }
  | { kind: 'plate'; at: Joint; angle: number }
  | { kind: 'line'; from: Pt; to: Pt }
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  /** Estofado inclinado (encosto do banco inclinado). */
  | { kind: 'slab'; from: Pt; to: Pt };

/**
 * Braço ou perna guiado por pontos na tela (não por ângulos): a ponta (mão ou tornozelo) anda em linha
 * reta de end[0] a end[1]. Serve para mão ou pé que não pode sair do lugar (chão, banco, plataforma).
 * Sem `mid`, o cotovelo/joelho sai da conta de dois ossos, dobrando para o lado `bend`.
 * Com `mid`, ele também anda em linha reta: é o membro que vem na direção de quem olha e aparece
 * mais curto (crucifixo, face pull). De frente, os pontos são do lado direito e o outro é espelhado.
 */
interface Limb {
  end: [Pt, Pt];
  mid?: [Pt, Pt];
  /** 1 = dobra no sentido horário a partir da linha ombro-mão (ou quadril-pé), -1 = anti-horário. */
  bend?: 1 | -1;
}

export interface Movement {
  /** Vista de frente (braços e pernas espelhados) ou de lado. */
  front?: boolean;
  /** Ponto que fica parado no lugar (o pé no agachamento, a mão na barra fixa…). */
  anchor: Joint;
  /** Onde fica o ponto fixo. null no x = não mexe na horizontal. */
  at: [number | null, number];
  /** Onde o ponto fixo termina (pose b), quando ele também anda. */
  atB?: Pt;
  arm?: Limb;
  leg?: Limb;
  /** Perna de trás com caminho próprio (afundo). */
  farLeg?: Limb;
  /** Braço de trás com caminho próprio (prancha lateral). */
  farArm?: Limb;
  /** Tamanho do tronco nas poses a e b: menor quando ele inclina na direção de quem olha (terra sumô de frente). */
  trunk?: [number, number];
  /** Corpo deitado de lado, com o rosto virado para quem olha (prancha lateral). */
  faceViewer?: boolean;
  /** Mão aberta apoiada no chão. */
  palm?: boolean;
  a: Pose;
  b: Pose;
  props?: Prop[];
  /** Segundos de uma ida e volta. */
  period?: number;
  /** Pose fixa do braço/perna de trás (ou esquerdo), quando não acompanha o da frente (serrote). */
  far?: Partial<Pose>;
  /** Onde a perna/braço de trás termina (pose b), quando também se mexe por conta própria (bicicleta). */
  farB?: Partial<Pose>;
  /** Pose do músculo contraído (fim da subida). Padrão: b. */
  peak?: 'a' | 'b';
  /** Vista de frente, mas mostrando as costas (barra fixa, puxada). */
  back?: boolean;
  /** Músculos trabalhados: p = alvo, s = auxiliares. */
  muscles?: { p: MuscleId[]; s: MuscleId[] };
}

export type MuscleId =
  | 'peitoral' | 'peitoralSup' | 'deltAnt' | 'deltLat' | 'deltPost' | 'trapezio' | 'dorsal' | 'lombar'
  | 'abdomen' | 'obliquo' | 'adutor' | 'biceps' | 'triceps' | 'antebraco' | 'quadriceps' | 'posterior' | 'gluteo' | 'panturrilha';

export const MUSCLE_NAME: Record<MuscleId, string> = {
  peitoral: 'peitoral', peitoralSup: 'peitoral superior', deltAnt: 'ombro (frente)', deltLat: 'ombro (lateral)',
  deltPost: 'ombro (posterior)', trapezio: 'trapézio', dorsal: 'dorsal', lombar: 'lombar', abdomen: 'abdômen',
  biceps: 'bíceps', triceps: 'tríceps', antebraco: 'antebraço', quadriceps: 'quadríceps', posterior: 'posterior de coxa',
  gluteo: 'glúteo', panturrilha: 'panturrilha', obliquo: 'oblíquos', adutor: 'adutores',
};

/**
 * Ritmo de uma repetição: sobe (concêntrica) mais rápido, segura em cima, desce devagar, respira embaixo.
 * Devolve quanto já foi do caminho até o músculo contraído (0 = alongado, 1 = contraído).
 */
export function tempo(seconds: number, period: number): number {
  const x = (((seconds / period) % 1) + 1) % 1;
  const ease = (v: number) => (1 - Math.cos(Math.PI * v)) / 2;
  const UP = 0.32, TOP = 0.13, DOWN = 0.45; // o resto (0,10) é a pausa embaixo
  if (x < UP) return ease(x / UP);
  if (x < UP + TOP) return 1;
  if (x < UP + TOP + DOWN) return 1 - ease((x - UP - TOP) / DOWN);
  return 0;
}

/** Pose (t de figureAt) para uma contração c (0..1). */
export const poseT = (m: Movement, c: number) => ((m.peak ?? 'b') === 'b' ? c : 1 - c);

export interface Figure {
  bones: [Pt, Pt][];
  head: Pt;
  props: {
    lines: [Pt, Pt][]; cables: [Pt, Pt][]; levers: [Pt, Pt][]; bars: [Pt, Pt][]; plates: [Pt, Pt][]; slabs: [Pt, Pt][];
    dots: { c: Pt; r: number; kind: 'bar' | 'dumbbell' | 'pad' | 'wheel' }[];
    /** Halteres da mão de trás (de lado) e halteres com o cabo na horizontal (de frente). */
    farDots: Pt[]; flat: Pt[];
    rects: { x: number; y: number; w: number; h: number }[];
    /** Coluna da polia: x, topo e a roldana. */
    towers: { x: number; top: number; wheel: Pt }[];
  };
}

const rad = (d: number) => (d * Math.PI) / 180;
const step = (p: Pt, len: number, ang: number): Pt => [p[0] + len * Math.cos(rad(ang)), p[1] + len * Math.sin(rad(ang))];
const add = (p: Pt, d: Pt): Pt => [p[0] + d[0], p[1] + d[1]];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Espelha um ângulo no eixo vertical (braço/perna do outro lado, na vista de frente). */
const mirror = (ang: number) => 180 - ang;

function lerpPose(a: Pose, b: Pose, t: number): Required<Pose> {
  return {
    torso: lerp(a.torso, b.torso, t),
    uarm: lerp(a.uarm, b.uarm, t),
    farm: lerp(a.farm, b.farm, t),
    thigh: lerp(a.thigh, b.thigh, t),
    shin: lerp(a.shin, b.shin, t),
    foot: lerp(a.foot ?? 0, b.foot ?? 0, t),
    lift: lerp(a.lift ?? 0, b.lift ?? 0, t),
  };
}

/** Vai e volta suave: 0 → 1 → 0 em um período. */
export function phase(seconds: number, period: number): number {
  return (1 - Math.cos((2 * Math.PI * seconds) / period)) / 2;
}

/** Um lado do corpo: braço e perna. */
export interface Side { sh: Pt; el: Pt; ha: Pt; hip: Pt; kn: Pt; an: Pt; toe: Pt }

/**
 * Esqueleto no instante t. De lado, `near` é o lado que a gente vê e `far` o de trás
 * (mesma pose, um pouco deslocado, para dar profundidade). De frente, `near` = direita e `far` = esquerda.
 */
export interface Skeleton {
  front: boolean;
  hip: Pt;
  sh: Pt;
  head: Pt;
  near: Side;
  far: Side;
}

/** Dois ossos (l1, l2) de `from` até `to`: onde fica a dobra. Se `to` está longe demais, estica até onde dá. */
function reach(from: Pt, to: Pt, l1: number, l2: number, bend: number): [Pt, Pt] {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const dist = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(dx, dy)));
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const off = (Math.acos((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)) * 180) / Math.PI;
  return [step(from, l1, ang + bend * off), step(from, dist, ang)];
}

/** Deslocamento do lado de trás na vista de lado. */
const FAR: Pt = [-3, -2];

export function skeletonAt(m: Movement, t: number): Skeleton {
  const p = lerpPose(m.a, m.b, t);
  const hip: Pt = [100, 100];
  const sh = add(step(hip, m.trunk ? lerp(m.trunk[0], m.trunk[1], t) : LEN.torso, p.torso), [0, -p.lift]);
  const head = step(sh, LEN.neck, p.torso);
  if (m.front) head[1] = sh[1] - LEN.neck;

  const side = (dir: 1 | -1, p: Required<Pose>): Side => {
    const ang = (a: number) => (dir === 1 ? a : mirror(a));
    const s: Pt = m.front ? [sh[0] + dir * LEN.shoulder, sh[1]] : sh;
    const el = step(s, LEN.uarm, ang(p.uarm));
    const ha = step(el, LEN.farm, ang(p.farm));
    const h: Pt = m.front ? [hip[0] + dir * LEN.hip, hip[1]] : hip;
    const kn = step(h, LEN.thigh, ang(p.thigh));
    const an = step(kn, LEN.shin, ang(p.shin));
    const toe = step(an, LEN.foot, ang(p.foot));
    return { sh: s, el, ha, hip: h, kn, an, toe };
  };
  const near = side(1, p);
  const farPose = { ...p, ...(m.far && m.farB ? lerpPose({ ...m.a, ...m.far }, { ...m.b, ...m.farB }, t) : m.far) };
  let far = side(-1, farPose);
  if (!m.front) {
    const n = side(1, farPose);
    far = Object.fromEntries(Object.entries(n).map(([k, v]) => [k, add(v, FAR)])) as unknown as Side;
  }

  const joints: Record<Joint, Pt> = { hip, sh, el: near.el, ha: near.ha, kn: near.kn, an: near.an, toe: near.toe, head };
  const cur = joints[m.anchor];
  const goal: [number | null, number] = m.atB && m.at[0] != null ? [lerp(m.at[0], m.atB[0], t), lerp(m.at[1], m.atB[1], t)] : m.at;
  const d: Pt = [goal[0] == null ? 0 : goal[0] - cur[0], goal[1] - cur[1]];
  const mv = (q: Pt) => add(q, d);
  const mvSide = (s: Side): Side => ({ sh: mv(s.sh), el: mv(s.el), ha: mv(s.ha), hip: mv(s.hip), kn: mv(s.kn), an: mv(s.an), toe: mv(s.toe) });
  const n = mvSide(near), f = mvSide(far);
  // o lado de trás segue o mesmo caminho: espelhado de frente, um pouco deslocado de lado
  const other = (q: Pt): Pt => (m.front ? [VIEW.w - q[0], q[1]] : add(q, FAR));
  const place = (s: Side, limb: Limb | undefined, which: 'arm' | 'leg', map: (q: Pt) => Pt, flip: boolean) => {
    if (!limb) return;
    const along = (path: [Pt, Pt]) => map([lerp(path[0][0], path[1][0], t), lerp(path[0][1], path[1][1], t)]);
    const from = which === 'arm' ? s.sh : s.hip;
    const [l1, l2] = which === 'arm' ? [LEN.uarm, LEN.farm] : [LEN.thigh, LEN.shin];
    const bend = (limb.bend ?? 1) * (flip ? -1 : 1);
    const [mid, end] = limb.mid ? [along(limb.mid), along(limb.end)] : reach(from, along(limb.end), l1, l2, bend);
    if (which === 'arm') { s.el = mid; s.ha = end; } else {
      const foot: Pt = [s.toe[0] - s.an[0], s.toe[1] - s.an[1]];
      s.kn = mid; s.an = end; s.toe = add(end, foot);
    }
  };
  const same = (q: Pt) => q;
  place(n, m.arm, 'arm', same, false);
  place(n, m.leg, 'leg', same, false);
  if (m.farArm) place(f, m.farArm, 'arm', same, false);
  else place(f, m.arm, 'arm', other, !!m.front);
  if (m.farLeg) place(f, m.farLeg, 'leg', same, false);
  else place(f, m.leg, 'leg', other, !!m.front);
  return { front: !!m.front, hip: mv(hip), sh: mv(sh), head: mv(head), near: n, far: f };
}

/** O boneco e os aparelhos no instante t (0 = pose a, 1 = pose b). */
export function figureAt(m: Movement, t: number): Figure {
  const k = skeletonAt(m, t);
  const { near, far } = k;
  const bones: [Pt, Pt][] = [];
  const handsList: Pt[] = [near.ha];
  const anklesList: Pt[] = [near.an];
  const kneesList: Pt[] = [near.kn];
  if (m.front) {
    bones.push(
      [far.sh, near.sh], [far.hip, near.hip], [k.hip, k.sh],
      [near.sh, near.el], [near.el, near.ha], [far.sh, far.el], [far.el, far.ha],
      [near.hip, near.kn], [near.kn, near.an], [far.hip, far.kn], [far.kn, far.an],
    );
    handsList.push(far.ha);
    anklesList.push(far.an);
    kneesList.push(far.kn);
  } else {
    bones.push([k.hip, k.sh], [k.sh, near.el], [near.el, near.ha], [k.hip, near.kn], [near.kn, near.an], [near.an, near.toe]);
  }
  const joints: Record<Joint, Pt> = { hip: k.hip, sh: k.sh, el: near.el, ha: near.ha, kn: near.kn, an: near.an, toe: near.toe, head: k.head };
  const mv = (q: Pt) => q;

  const at = (j: Joint): Pt[] => {
    if (j === 'ha') return handsList.map(mv);
    if (j === 'an') return anklesList.map(mv);
    if (j === 'kn') return kneesList.map(mv);
    return [mv(joints[j])];
  };

  const props: Figure['props'] = { lines: [], cables: [], levers: [], bars: [], plates: [], slabs: [], dots: [], farDots: [], flat: [], rects: [], towers: [] };
  for (const pr of m.props ?? []) {
    switch (pr.kind) {
      case 'bar': {
        const pts = at(pr.at).map((q) => add(q, [pr.dx ?? 0, pr.dy ?? 0]));
        if (m.front && pts.length === 2) {
          const [r, l] = pts;
          const out = pr.reach ?? 22;
          props.bars.push([[l[0] - out, l[1]], [r[0] + out, r[1]]]);
          // barra de polia (puxada) não tem anilha
          if (!m.props?.some((q) => q.kind === 'cable')) props.plates.push([[l[0] - out + 10, l[1] - 9], [l[0] - out + 10, l[1] + 9]], [[r[0] + out - 10, r[1] - 9], [r[0] + out - 10, r[1] + 9]]);
        } else pts.forEach((q) => props.dots.push({ c: q, r: 6, kind: 'bar' }));
        break;
      }
      case 'dumbbell':
        at(pr.at).forEach((q) => {
          const c = add(q, [pr.dx ?? 0, pr.dy ?? 0]);
          if (pr.flat) props.flat.push(c);
          else props.dots.push({ c, r: 4.5, kind: 'dumbbell' });
        });
        if (!m.front && pr.at === 'ha' && !m.far) props.farDots.push(far.ha);
        break;
      case 'wheel':
        at(pr.at).forEach((q) => props.dots.push({ c: q, r: 7, kind: 'wheel' }));
        break;
      case 'pad':
        at(pr.at).forEach((q) => props.dots.push({ c: add(q, [pr.dx ?? 0, pr.dy ?? 0]), r: 5, kind: 'pad' }));
        break;
      case 'cable':
        at(pr.to).forEach((q, i) => {
          const from: Pt = m.front && i === 1 ? [VIEW.w - pr.from[0], pr.from[1]] : pr.from;
          props.cables.push([from, q]);
        });
        // de lado, a polia fica presa numa coluna com a pilha de pesos
        if (!m.front) props.towers.push({ x: pr.from[0] + (pr.from[0] > 100 ? 11 : -11), top: Math.min(pr.from[1] - 8, 70), wheel: pr.from });
        break;
      case 'plate':
        at(pr.at).forEach((q) => {
          // encostada na sola, cobrindo do calcanhar à ponta do pé
          const c = step(step(q, 6.5, pr.angle - 90), pr.at === 'an' ? 5 : 0, pr.angle + 180);
          props.lines.push([step(c, 16, pr.angle), step(c, 16, pr.angle + 180)]);
        });
        break;
      case 'line':
        props.lines.push([pr.from, pr.to]);
        break;
      case 'rect':
        props.rects.push({ x: pr.x, y: pr.y, w: pr.w, h: pr.h });
        break;
      case 'slab':
        props.slabs.push([pr.from, pr.to]);
        break;
      case 'lever':
        at(pr.to).forEach((q, i) => props.levers.push([m.front && i === 1 ? [VIEW.w - pr.from[0], pr.from[1]] : pr.from, q]));
        break;
      case 'backpad': {
        // 15 px atrás da linha quadril-ombro
        const u: Pt = [(k.sh[0] - k.hip[0]) / LEN.torso, (k.sh[1] - k.hip[1]) / LEN.torso];
        const off: Pt = [u[1] * 15, -u[0] * 15];
        props.slabs.push([add(k.hip, off), add(k.sh, off)]);
        break;
      }
    }
  }

  return { bones, head: k.head, props };
}

// ---------------------------------------------------------------------------
// Movimentos

const STAND: Pose = { torso: -90, uarm: 90, farm: 90, thigh: 90, shin: 90, foot: 0 };
const FRONT_LEGS = { thigh: 94, shin: 90 };
const BENCH: Prop = { kind: 'rect', x: 30, y: 143, w: 100, h: 9 };
const BENCH_LEGS: Prop[] = [
  { kind: 'line', from: [40, 152], to: [40, 172] },
  { kind: 'line', from: [120, 152], to: [120, 172] },
];
const SEAT = (x: number, y: number): Prop[] => [
  { kind: 'rect', x: x - 22, y, w: 44, h: 7 },
  { kind: 'line', from: [x, y + 7], to: [x, 172] },
];
const LYING = { anchor: 'hip' as const, at: [110, 134] as [number, number] };
const LYING_LEGS = { thigh: 0, shin: 90, foot: 0 };

/** Encosto da cadeira extensora/flexora. */
const BACKREST: Prop = { kind: 'slab', from: [71, 114], to: [67, 72] };
const LEG_PRESS: Prop[] = [
  { kind: 'slab', from: [63, 153], to: [22, 129] }, { kind: 'slab', from: [63, 153], to: [88, 152] },
  { kind: 'line', from: [58, 158], to: [58, 172] },
];
const SIT = { thigh: 0, shin: 90, foot: 0 };
const INCLINE: Prop[] = [
  { kind: 'rect', x: 104, y: 146, w: 34, h: 8 }, { kind: 'line', from: [120, 154], to: [120, 172] },
  { kind: 'slab', from: [108, 151], to: [62, 121] }, { kind: 'line', from: [72, 130], to: [72, 172] },
];
const HINGE = { thigh: 72, shin: 100, foot: 0 };

export const MOVEMENTS = {
  supino: {
    ...LYING,
    a: { torso: 180, uarm: 25, farm: -100, ...LYING_LEGS },
    b: { torso: 180, uarm: -85, farm: -90, ...LYING_LEGS },
    props: [BENCH, ...BENCH_LEGS, { kind: 'bar', at: 'ha' }],
  },
  crucifixo: {
    // peck deck: braços abertos na altura do peito, fecham na frente
    front: true, anchor: 'hip', at: [100, 118],
    a: { torso: -90, uarm: 0, farm: 0, thigh: 35, shin: 95 },
    b: { torso: -90, uarm: 0, farm: 0, thigh: 35, shin: 95 },
    arm: { mid: [[140, 78], [119, 86]], end: [[163, 74], [105, 82]] },
    props: [...SEAT(100, 120), { kind: 'rect', x: 82, y: 58, w: 36, h: 62 }, { kind: 'pad', at: 'ha' }],
  },
  crossover: {
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: -5, farm: -10, ...FRONT_LEGS },
    b: { torso: -90, uarm: 110, farm: 95, ...FRONT_LEGS },
    arm: { mid: [[140, 54], [124, 78]], end: [[163, 44], [104, 90]] },
    props: [{ kind: 'cable', from: [192, 8], to: 'ha' }, { kind: 'line', from: [192, 0], to: [192, 172] }, { kind: 'line', from: [8, 0], to: [8, 172] }],
  },
  flexao: {
    // mãos e pontas dos pés paradas no chão; o corpo sobe reto
    palm: true, anchor: 'toe', at: [30, 173],
    a: { torso: -6, uarm: 90, farm: 90, thigh: 174, shin: 174, foot: 120 },
    b: { torso: -20, uarm: 90, farm: 90, thigh: 160, shin: 160, foot: 120 },
    arm: { end: [[144, 172], [144, 172]], bend: 1 },
  },
  paralelas: {
    anchor: 'ha', at: [110, 70],
    a: { torso: -92, uarm: 90, farm: 90, thigh: 100, shin: 130, foot: 40 },
    b: { torso: -75, uarm: 170, farm: 80, thigh: 80, shin: 120, foot: 40 },
    props: [{ kind: 'line', from: [80, 70], to: [140, 70] }],
  },
  remada: {
    anchor: 'toe', at: [125, 172],
    a: { torso: -35, uarm: 92, farm: 90, thigh: 72, shin: 100, foot: 0 },
    b: { torso: -35, uarm: 172, farm: 95, thigh: 72, shin: 100, foot: 0 },
    props: [{ kind: 'bar', at: 'ha' }],
  },
  remadaSentada: {
    anchor: 'hip', at: [62, 145],
    a: { torso: -72, uarm: 5, farm: 0, thigh: -8, shin: 12, foot: -80 },
    b: { torso: -95, uarm: 160, farm: 0, thigh: -8, shin: 12, foot: -80 },
    arm: { end: [[126, 114], [78, 122]], bend: 1 },
    props: [...SEAT(62, 147), { kind: 'cable', from: [176, 122], to: 'ha' }, { kind: 'line', from: [139, 126], to: [139, 160] }],
  },
  puxada: {
    front: true, anchor: 'hip', at: [100, 118],
    a: { torso: -90, uarm: -75, farm: -85, thigh: 35, shin: 95 },
    b: { torso: -90, uarm: 35, farm: -80, thigh: 35, shin: 95 },
    props: [...SEAT(100, 120), { kind: 'bar', at: 'ha' }, { kind: 'cable', from: [100, 0], to: 'ha' }],
  },
  barraFixa: {
    front: true, anchor: 'ha', at: [null, 2],
    a: { torso: -90, uarm: -78, farm: -86, thigh: 92, shin: 92 },
    b: { torso: -90, uarm: 35, farm: -80, thigh: 92, shin: 92 },
    props: [{ kind: 'line', from: [40, 2], to: [160, 2] }],
  },
  pulldownBracoReto: {
    anchor: 'toe', at: [112, 172],
    a: { torso: -70, uarm: -40, farm: -40, thigh: 92, shin: 92, foot: 0 },
    b: { torso: -70, uarm: 100, farm: 100, thigh: 92, shin: 92, foot: 0 },
    props: [{ kind: 'cable', from: [168, 14], to: 'ha' }],
  },
  terra: {
    anchor: 'toe', at: [112, 172],
    a: { ...STAND },
    b: { torso: -12, uarm: 90, farm: 90, thigh: 68, shin: 96, foot: 0 },
    props: [{ kind: 'bar', at: 'ha' }],
  },
  agachamento: {
    anchor: 'toe', at: [112, 172],
    a: { ...STAND, uarm: 135, farm: -55 },
    b: { torso: -52, uarm: 175, farm: -20, thigh: 12, shin: 115, foot: 0 },
    props: [{ kind: 'bar', at: 'sh', dx: -7, dy: 1 }],
  },
  legPress: {
    anchor: 'hip', at: [70, 140],
    a: { torso: -150, uarm: 80, farm: 20, thigh: 0, shin: 0, foot: -122 },
    b: { torso: -150, uarm: 80, farm: 20, thigh: 0, shin: 0, foot: -122 },
    leg: { end: [[105, 116], [125, 102]], bend: -1 },
    props: [...LEG_PRESS, { kind: 'plate', at: 'an', angle: 58 }],
  },
  extensora: {
    anchor: 'hip', at: [85, 118],
    a: { torso: -95, uarm: 80, farm: 15, thigh: 0, shin: 95, foot: 5 },
    b: { torso: -95, uarm: 80, farm: 15, thigh: 0, shin: 5, foot: -85 },
    props: [...SEAT(88, 120), BACKREST, { kind: 'pad', at: 'an' }],
  },
  flexora: {
    anchor: 'hip', at: [85, 118],
    a: { torso: -95, uarm: 80, farm: 15, thigh: 0, shin: 8, foot: -82 },
    b: { torso: -95, uarm: 80, farm: 15, thigh: 0, shin: 110, foot: 20 },
    props: [...SEAT(88, 120), BACKREST, { kind: 'pad', at: 'an', dy: 5 }],
  },
  panturrilha: {
    // ponta do pé no degrau: o calcanhar desce abaixo dele e sobe
    anchor: 'toe', at: [112, 163],
    a: { ...STAND, foot: -22 },
    b: { ...STAND, foot: 32 },
    props: [{ kind: 'rect', x: 104, y: 166, w: 28, h: 6 }, { kind: 'dumbbell', at: 'ha' }],
    period: 2.2,
  },
  elevacaoPelvica: {
    // costas apoiadas no banco e pés parados: o quadril sai de baixo e sobe até alinhar
    anchor: 'sh', at: [60, 130],
    a: { torso: 212, uarm: 40, farm: 10, thigh: 0, shin: 90, foot: 0 },
    b: { torso: 180, uarm: 40, farm: 10, thigh: 0, shin: 90, foot: 0 },
    arm: { end: [[92, 143], [98, 121]], bend: 1 },
    leg: { end: [[138, 172], [138, 172]], bend: -1 },
    props: [{ kind: 'bar', at: 'hip', dy: -9 }, { kind: 'rect', x: 22, y: 142, w: 48, h: 8 }, { kind: 'line', from: [45, 150], to: [45, 172] }],
  },
  abdominal: {
    anchor: 'hip', at: [110, 166],
    a: { torso: 180, uarm: -110, farm: 104, thigh: -45, shin: 50, foot: 0 },
    b: { torso: 212, uarm: -78, farm: 136, thigh: -45, shin: 50, foot: 0 },
    period: 2,
  },
  prancha: {
    anchor: 'toe', at: [30, 173],
    a: { torso: -10, uarm: 90, farm: 0, thigh: 170, shin: 170, foot: 120 },
    b: { torso: -10, uarm: 90, farm: 0, thigh: 170, shin: 170, foot: 120 },
    period: 3,
  },
  rosca: {
    anchor: 'toe', at: [106, 172],
    a: { ...STAND, uarm: 92, farm: 90 },
    b: { ...STAND, uarm: 96, farm: -72 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  tricepsPolia: {
    anchor: 'toe', at: [100, 172],
    a: { ...STAND, torso: -84, uarm: 96, farm: -15 },
    b: { ...STAND, torso: -84, uarm: 96, farm: 88 },
    props: [{ kind: 'cable', from: [134, 24], to: 'ha' }],
  },
  tricepsTesta: {
    ...LYING,
    a: { torso: 180, uarm: -100, farm: 165, ...LYING_LEGS },
    b: { torso: 180, uarm: -100, farm: 265, ...LYING_LEGS },
    props: [BENCH, ...BENCH_LEGS, { kind: 'bar', at: 'ha' }],
  },
  tricepsFrances: {
    anchor: 'toe', at: [106, 172],
    a: { ...STAND, uarm: -100, farm: 115 },
    b: { ...STAND, uarm: -100, farm: 265 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  desenvolvimento: {
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 15, farm: -90, ...FRONT_LEGS },
    b: { torso: -90, uarm: -70, farm: -85, ...FRONT_LEGS },
    props: [{ kind: 'dumbbell', at: 'ha', flat: true }],
  },
  elevacaoLateral: {
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 80, farm: 84, ...FRONT_LEGS },
    b: { torso: -90, uarm: -5, farm: 0, ...FRONT_LEGS },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  elevacaoFrontal: {
    anchor: 'toe', at: [106, 172],
    a: { ...STAND, uarm: 90, farm: 90 },
    b: { ...STAND, uarm: 0, farm: 0 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  remadaAlta: {
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 96, farm: 96, ...FRONT_LEGS },
    b: { torso: -90, uarm: -20, farm: 160, ...FRONT_LEGS },
    props: [{ kind: 'bar', at: 'ha' }],
  },
  encolhimento: {
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 88, farm: 90, ...FRONT_LEGS },
    b: { torso: -90, uarm: 88, farm: 90, ...FRONT_LEGS, lift: 7 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
    period: 1.6,
  },
  supinoInclinado: {
    anchor: 'hip', at: [118, 136],
    a: { torso: -150, uarm: 55, farm: -90, thigh: 0, shin: 90, foot: 0 },
    b: { torso: -150, uarm: -100, farm: -95, thigh: 0, shin: 90, foot: 0 },
    props: [
      { kind: 'rect', x: 104, y: 141, w: 34, h: 9 }, { kind: 'line', from: [120, 150], to: [120, 172] },
      { kind: 'slab', from: [110, 150], to: [64, 120] }, { kind: 'line', from: [72, 128], to: [72, 172] },
      { kind: 'bar', at: 'ha' },
    ],
  },
  remadaUnilateral: {
    anchor: 'hip', at: [122, 100],
    a: { torso: -168, uarm: 92, farm: 90, thigh: 95, shin: 90, foot: 180 },
    b: { torso: -168, uarm: -22, farm: 100, thigh: 95, shin: 90, foot: 180 },
    far: { uarm: 90, farm: 90, thigh: 90, shin: 0, foot: 0 },
    props: [
      { kind: 'rect', x: 50, y: 140, w: 112, h: 9 }, { kind: 'line', from: [60, 149], to: [60, 172] }, { kind: 'line', from: [150, 149], to: [150, 172] },
      { kind: 'dumbbell', at: 'ha' },
    ],
  },
  roscaInclinada: {
    anchor: 'hip', at: [96, 136],
    a: { torso: -128, uarm: 100, farm: 100, thigh: 0, shin: 90, foot: 0 },
    b: { torso: -128, uarm: 100, farm: -55, thigh: 0, shin: 90, foot: 0 },
    props: [
      { kind: 'rect', x: 80, y: 141, w: 36, h: 9 }, { kind: 'line', from: [98, 150], to: [98, 172] },
      { kind: 'slab', from: [90, 145], to: [52, 98] },
      { kind: 'dumbbell', at: 'ha' },
    ],
  },
  facePull: {
    // cotovelos abrem para o lado (vêm na direção de quem olha) e a corda chega no rosto
    anchor: 'toe', at: [96, 172],
    a: { ...STAND, torso: -92, uarm: 0, farm: 0 },
    b: { ...STAND, torso: -92, uarm: 180, farm: 0 },
    arm: { mid: [[107, 54], [64, 52]], end: [[131, 50], [89, 44]] },
    props: [{ kind: 'cable', from: [178, 44], to: 'ha' }],
  },
  crucifixoReto: {
    // deitado: os braços abrem para os lados (na direção de quem olha) e fecham em cima do peito
    ...LYING,
    a: { torso: 180, uarm: 0, farm: 0, ...LYING_LEGS },
    b: { torso: 180, uarm: -90, farm: -90, ...LYING_LEGS },
    arm: { mid: [[68, 140], [68, 108]], end: [[73, 130], [67, 84]] },
    props: [BENCH, ...BENCH_LEGS, { kind: 'dumbbell', at: 'ha' }],
  },
  crucifixoInvertido: {
    anchor: 'toe', at: [125, 172],
    a: { torso: -25, uarm: 90, farm: 90, ...HINGE },
    b: { torso: -25, uarm: 90, farm: 90, ...HINGE },
    arm: { mid: [[149, 111], [143, 82]], end: [[147, 135], [136, 68]] },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  peckInvertido: {
    front: true, back: true, anchor: 'hip', at: [100, 118],
    a: { torso: -90, uarm: 0, farm: 0, thigh: 35, shin: 95 },
    b: { torso: -90, uarm: 0, farm: 0, thigh: 35, shin: 95 },
    arm: { mid: [[119, 80], [140, 76]], end: [[105, 78], [163, 74]] },
    props: [...SEAT(100, 120), { kind: 'pad', at: 'ha' }],
  },
  tricepsBanco: {
    // mãos paradas no banco atrás do corpo; o quadril desce e sobe na frente dele
    anchor: 'hip', at: [98, 147], atB: [98, 122],
    a: { torso: -92, uarm: 90, farm: 90, thigh: 0, shin: 0, foot: -55 },
    b: { torso: -92, uarm: 90, farm: 90, thigh: 0, shin: 0, foot: -55 },
    arm: { end: [[82, 128], [82, 128]], bend: 1 },
    leg: { end: [[148, 168], [148, 168]], bend: -1 },
    props: [{ kind: 'rect', x: 44, y: 132, w: 42, h: 9 }, { kind: 'line', from: [64, 141], to: [64, 172] }],
  },
  tricepsCoice: {
    anchor: 'toe', at: [105, 172],
    a: { torso: -32, uarm: 155, farm: 80, ...HINGE },
    b: { torso: -32, uarm: 155, farm: 158, ...HINGE },
    props: [{ kind: 'cable', from: [185, 160], to: 'ha' }],
  },
  terraConvencional: {
    // sai do chão com joelho dobrado e termina em pé
    anchor: 'toe', at: [112, 172],
    a: { ...STAND },
    b: { torso: -38, uarm: 90, farm: 90, thigh: 20, shin: 105, foot: 0 },
    props: [{ kind: 'bar', at: 'ha' }],
  },
  goodMorning: {
    anchor: 'toe', at: [112, 172],
    a: { ...STAND, uarm: 135, farm: -55 },
    b: { torso: -15, uarm: 205, farm: 15, thigh: 70, shin: 96, foot: 0 },
    props: [{ kind: 'bar', at: 'sh', dx: -5, dy: -5 }],
  },
  goblet: {
    anchor: 'toe', at: [112, 172],
    a: { ...STAND, uarm: 75, farm: -70 },
    b: { torso: -62, uarm: 70, farm: -55, thigh: 12, shin: 115, foot: 0 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  afundo: {
    anchor: 'hip', at: [100, 106], atB: [100, 136],
    a: { ...STAND }, b: { ...STAND },
    leg: { end: [[122, 172], [122, 172]], bend: -1 },
    far: { foot: 48 },
    farLeg: { end: [[72, 162], [72, 162]], bend: -1 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  bulgaro: {
    anchor: 'hip', at: [100, 106], atB: [100, 134],
    a: { ...STAND }, b: { ...STAND },
    leg: { end: [[122, 172], [122, 172]], bend: -1 },
    far: { foot: 172 },
    farLeg: { end: [[60, 143], [60, 143]], bend: -1 },
    props: [{ kind: 'rect', x: 34, y: 148, w: 36, h: 8 }, { kind: 'line', from: [52, 156], to: [52, 172] }, { kind: 'dumbbell', at: 'ha' }],
  },
  mesaFlexora: {
    anchor: 'hip', at: [100, 128],
    a: { torso: 0, uarm: 30, farm: 150, thigh: 180, shin: 178, foot: 120 },
    b: { torso: 0, uarm: 30, farm: 150, thigh: 180, shin: 280, foot: 222 },
    props: [{ kind: 'rect', x: 66, y: 139, w: 100, h: 8 }, { kind: 'line', from: [84, 147], to: [84, 172] }, { kind: 'line', from: [150, 147], to: [150, 172] }, { kind: 'pad', at: 'an' }],
  },
  flexoraEmPe: {
    anchor: 'hip', at: [90, 102],
    a: { torso: -85, uarm: 60, farm: 0, thigh: 90, shin: 96, foot: 5 },
    b: { torso: -85, uarm: 60, farm: 0, thigh: 90, shin: 190, foot: 100 },
    far: { thigh: 90, shin: 90, foot: 0 },
    props: [{ kind: 'line', from: [135, 50], to: [135, 172] }, { kind: 'pad', at: 'an' }],
  },
  nordica: {
    // joelhos no chão: o corpo desce reto para a frente e volta
    anchor: 'kn', at: [70, 170],
    a: { torso: -42, uarm: 60, farm: -30, thigh: 138, shin: 180, foot: 130 },
    b: { torso: -88, uarm: 60, farm: -30, thigh: 92, shin: 180, foot: 130 },
    props: [{ kind: 'pad', at: 'an', dy: -7 }],
  },
  panturrilhaBarra: {
    anchor: 'toe', at: [112, 163],
    a: { ...STAND, uarm: 135, farm: -55, foot: -22 },
    b: { ...STAND, uarm: 135, farm: -55, foot: 32 },
    props: [{ kind: 'rect', x: 104, y: 166, w: 28, h: 6 }, { kind: 'bar', at: 'sh', dx: -7, dy: 1 }],
    period: 2.2,
  },
  panturrilhaSentado: {
    anchor: 'hip', at: [80, 136],
    a: { torso: -88, uarm: 70, farm: 20, ...SIT, foot: 4 },
    b: { torso: -88, uarm: 70, farm: 20, ...SIT, foot: 38 },
    leg: { end: [[116, 171], [119, 163]], bend: -1 },
    props: [...SEAT(78, 146), { kind: 'bar', at: 'kn', dy: -9 }],
    period: 2.2,
  },
  panturrilhaLegPress: {
    anchor: 'hip', at: [70, 140],
    a: { torso: -150, uarm: 80, farm: 20, thigh: 0, shin: 0, foot: -138 },
    b: { torso: -150, uarm: 80, farm: 20, thigh: 0, shin: 0, foot: -78 },
    leg: { end: [[125, 102], [125, 102]], bend: -1 },
    props: [...LEG_PRESS, { kind: 'plate', at: 'toe', angle: 58 }],
    period: 2.2,
  },
  abducao: {
    front: true, back: true, anchor: 'hip', at: [100, 122],
    a: { torso: -90, uarm: 75, farm: 100, thigh: 78, shin: 90 },
    b: { torso: -90, uarm: 75, farm: 100, thigh: 28, shin: 90 },
    // coxas vêm na direção de quem olha: aparecem mais curtas
    leg: { mid: [[109, 140], [135, 136]], end: [[109, 170], [137, 167]] },
    props: [...SEAT(100, 126), { kind: 'pad', at: 'kn' }],
  },
  coiceGluteo: {
    anchor: 'hip', at: [92, 102],
    a: { torso: -62, uarm: 45, farm: 0, thigh: 80, shin: 100, foot: 10 },
    b: { torso: -62, uarm: 45, farm: 0, thigh: 148, shin: 152, foot: 70 },
    far: { thigh: 90, shin: 90, foot: 0 },
    props: [{ kind: 'cable', from: [160, 164], to: 'an' }],
  },
  abdominalPolia: {
    // ajoelhado, corda na altura da cabeça: enrola o tronco para baixo
    anchor: 'kn', at: [95, 170],
    a: { torso: -78, uarm: 0, farm: -110, thigh: 78, shin: 180, foot: 150 },
    b: { torso: -8, uarm: 70, farm: -40, thigh: 70, shin: 180, foot: 150 },
    props: [{ kind: 'cable', from: [152, 40], to: 'ha' }],
  },
  abdominalInfra: {
    anchor: 'sh', at: [88, 44],
    a: { torso: -90, uarm: 90, farm: 0, thigh: 90, shin: 92, foot: 60 },
    b: { torso: -94, uarm: 90, farm: 0, thigh: -8, shin: 70, foot: 40 },
    props: [{ kind: 'rect', x: 66, y: 34, w: 8, h: 66 }, { kind: 'rect', x: 80, y: 76, w: 38, h: 6 }, { kind: 'line', from: [70, 100], to: [70, 172] }],
  },
  abdominalRoda: {
    anchor: 'kn', at: [50, 170],
    a: { torso: -3, uarm: 0, farm: 0, thigh: 145, shin: 180, foot: 150 },
    b: { torso: -20, uarm: 0, farm: 0, thigh: 108, shin: 180, foot: 150 },
    arm: { end: [[168, 168], [125, 168]], bend: 1 },
    props: [{ kind: 'wheel', at: 'ha' }],
  },
  roscaScott: {
    anchor: 'hip', at: [75, 134],
    a: { torso: -80, uarm: 45, farm: 42, ...SIT },
    b: { torso: -80, uarm: 45, farm: -85, ...SIT },
    props: [...SEAT(75, 144), { kind: 'slab', from: [92, 110], to: [116, 134] }, { kind: 'line', from: [112, 134], to: [112, 172] }, { kind: 'dumbbell', at: 'ha' }],
  },
  roscaAranha: {
    // de bruços no banco inclinado, braços soltos na vertical
    anchor: 'hip', at: [80, 109],
    a: { torso: -45, uarm: 90, farm: 88, thigh: 120, shin: 110, foot: 20 },
    b: { torso: -45, uarm: 90, farm: -45, thigh: 120, shin: 110, foot: 20 },
    props: [{ kind: 'slab', from: [84, 128], to: [114, 98] }, { kind: 'line', from: [96, 118], to: [96, 172] }, { kind: 'dumbbell', at: 'ha' }],
  },
  roscaConcentrada: {
    anchor: 'hip', at: [75, 134],
    a: { torso: -52, uarm: 85, farm: 80, ...SIT },
    b: { torso: -52, uarm: 85, farm: -70, ...SIT },
    props: [...SEAT(75, 144), { kind: 'dumbbell', at: 'ha' }],
  },
  roscaBayesian: {
    anchor: 'toe', at: [116, 172],
    a: { ...STAND, torso: -84, uarm: 115, farm: 112 },
    b: { ...STAND, torso: -84, uarm: 112, farm: -55 },
    props: [{ kind: 'cable', from: [20, 162], to: 'ha' }],
  },
  roscaPunho: {
    anchor: 'hip', at: [75, 134],
    a: { torso: -72, uarm: 72, farm: 26, ...SIT },
    b: { torso: -72, uarm: 72, farm: 4, ...SIT },
    props: [...SEAT(75, 144), { kind: 'dumbbell', at: 'ha' }],
    period: 2.2,
  },
  supinoDeclinado: {
    // cabeça mais baixa que o quadril
    anchor: 'hip', at: [112, 124],
    a: { torso: 164, uarm: 20, farm: -98, thigh: 12, shin: 82, foot: 5 },
    b: { torso: 164, uarm: -88, farm: -92, thigh: 12, shin: 82, foot: 5 },
    props: [{ kind: 'slab', from: [124, 135], to: [52, 156] }, { kind: 'line', from: [108, 141], to: [108, 172] }, { kind: 'line', from: [66, 153], to: [66, 172] }, { kind: 'bar', at: 'ha' }],
  },
  supinoMaquina: {
    anchor: 'hip', at: [75, 134],
    a: { torso: -92, uarm: 90, farm: 0, ...SIT }, b: { torso: -92, uarm: 90, farm: 0, ...SIT },
    arm: { end: [[92, 99], [123, 97]], bend: 1 },
    props: [...SEAT(76, 145), { kind: 'slab', from: [58, 138], to: [56, 80] }, { kind: 'lever', from: [104, 26], to: 'ha' }, { kind: 'line', from: [104, 26], to: [44, 26] }, { kind: 'line', from: [44, 26], to: [44, 172] }, { kind: 'pad', at: 'ha' }],
  },
  remadaMaquina: {
    // peito apoiado: só os braços puxam
    anchor: 'hip', at: [80, 134],
    a: { torso: -86, uarm: 0, farm: 0, ...SIT }, b: { torso: -86, uarm: 0, farm: 0, ...SIT },
    arm: { end: [[132, 98], [98, 104]], bend: 1 },
    props: [...SEAT(80, 145), { kind: 'slab', from: [103, 88], to: [101, 114] }, { kind: 'lever', from: [130, 170], to: 'ha' }, { kind: 'pad', at: 'ha' }],
  },
  desenvolvimentoSentado: {
    front: true, anchor: 'hip', at: [100, 118],
    a: { torso: -90, uarm: 15, farm: -90, thigh: 35, shin: 95 },
    b: { torso: -90, uarm: -70, farm: -85, thigh: 35, shin: 95 },
    props: [...SEAT(100, 126), { kind: 'rect', x: 84, y: 56, w: 32, h: 66 }, { kind: 'pad', at: 'ha' }],
  },
  crucifixoInclinado: {
    anchor: 'hip', at: [118, 136],
    a: { torso: -150, uarm: 0, farm: 0, ...SIT }, b: { torso: -150, uarm: 0, farm: 0, ...SIT },
    arm: { mid: [[82, 121], [80, 87]], end: [[89, 111], [80, 63]] },
    props: [...INCLINE, { kind: 'dumbbell', at: 'ha' }],
  },
  tricepsTestaInclinado: {
    anchor: 'hip', at: [118, 136],
    a: { torso: -150, uarm: -100, farm: 165, ...SIT },
    b: { torso: -150, uarm: -100, farm: 265, ...SIT },
    props: [...INCLINE, { kind: 'bar', at: 'ha' }],
  },
  hack: {
    // costas no carrinho, que desliza no trilho inclinado
    anchor: 'hip', at: [102, 108], atB: [113, 138],
    a: { ...STAND, torso: -110, uarm: 70, farm: -60 }, b: { ...STAND, torso: -110, uarm: 70, farm: -60 },
    leg: { end: [[138, 164], [138, 164]], bend: -1 },
    props: [{ kind: 'line', from: [54, 26], to: [108, 172] }, { kind: 'rect', x: 124, y: 169, w: 42, h: 7 }, { kind: 'backpad' }],
  },
  sissy: {
    anchor: 'toe', at: [112, 172],
    a: { ...STAND, uarm: 40, farm: 0 },
    b: { torso: -128, uarm: 20, farm: 5, thigh: 52, shin: 140, foot: 35 },
  },
  abdominalMaquina: {
    anchor: 'hip', at: [80, 132],
    a: { torso: -94, uarm: 5, farm: -100, ...SIT },
    b: { torso: -48, uarm: 51, farm: -54, ...SIT },
    props: [...SEAT(80, 143), { kind: 'slab', from: [63, 138], to: [60, 78] }, { kind: 'pad', at: 'ha' }],
  },
  dipsMaquina: {
    anchor: 'hip', at: [82, 132],
    a: { torso: -84, uarm: 0, farm: 0, ...SIT }, b: { torso: -84, uarm: 0, farm: 0, ...SIT },
    arm: { end: [[98, 106], [100, 137]], bend: 1 },
    props: [...SEAT(82, 143), { kind: 'slab', from: [64, 136], to: [68, 80] }, { kind: 'lever', from: [152, 128], to: 'ha' }, { kind: 'line', from: [152, 128], to: [152, 172] }, { kind: 'pad', at: 'ha' }],
  },
  adutora: {
    // o contrário da abdução: começa aberta e fecha
    front: true, anchor: 'hip', at: [100, 122],
    a: { torso: -90, uarm: 75, farm: 100, thigh: 28, shin: 90 },
    b: { torso: -90, uarm: 75, farm: 100, thigh: 78, shin: 90 },
    leg: { mid: [[135, 136], [111, 140]], end: [[137, 167], [111, 170]] },
    props: [...SEAT(100, 126), { kind: 'rect', x: 84, y: 60, w: 32, h: 66 }, { kind: 'pad', at: 'kn' }],
  },
  terraSumo: {
    // pés bem abertos e mãos por dentro das pernas; o tronco inclina na direção de quem olha
    front: true, anchor: 'hip', at: [100, 105], atB: [100, 132], trunk: [45, 30],
    a: { ...STAND }, b: { ...STAND },
    arm: { mid: [[113, 87], [112, 129]], end: [[111, 111], [110, 154]] },
    leg: { mid: [[122, 137], [138, 136]], end: [[136, 170], [136, 170]] },
    props: [{ kind: 'bar', at: 'ha', reach: 52 }],
  },
  agachamentoFrontal: {
    // barra na frente dos ombros, cotovelos altos e tronco mais em pé
    anchor: 'toe', at: [112, 172],
    a: { ...STAND, uarm: 8, farm: -155 },
    b: { torso: -66, uarm: 2, farm: -160, thigh: 12, shin: 115, foot: 0 },
    props: [{ kind: 'bar', at: 'sh', dx: 9, dy: -5 }],
  },
  agachamentoHalteres: {
    anchor: 'toe', at: [112, 172],
    a: { ...STAND },
    b: { torso: -52, uarm: 90, farm: 90, thigh: 12, shin: 115, foot: 0 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  agachamentoSemPeso: {
    // braços sobem para a frente para equilibrar
    anchor: 'toe', at: [112, 172],
    a: { ...STAND },
    b: { torso: -52, uarm: -5, farm: -5, thigh: 12, shin: 115, foot: 0 },
  },
  legPressHorizontal: {
    anchor: 'hip', at: [66, 132],
    a: { torso: -112, uarm: 80, farm: 20, thigh: 0, shin: 0, foot: -90 },
    b: { torso: -112, uarm: 80, farm: 20, thigh: 0, shin: 0, foot: -90 },
    leg: { end: [[101, 114], [131, 114]], bend: -1 },
    props: [...SEAT(66, 143), { kind: 'slab', from: [47, 138], to: [28, 90] }, { kind: 'plate', at: 'an', angle: 90 }],
  },
  bulgaroSmith: {
    anchor: 'hip', at: [100, 106], atB: [100, 134],
    a: { ...STAND, uarm: 135, farm: -55 }, b: { ...STAND, uarm: 135, farm: -55 },
    leg: { end: [[122, 172], [122, 172]], bend: -1 },
    far: { foot: 172 },
    farLeg: { end: [[60, 143], [60, 143]], bend: -1 },
    props: [{ kind: 'line', from: [93, 24], to: [93, 172] }, { kind: 'rect', x: 34, y: 148, w: 36, h: 8 }, { kind: 'line', from: [52, 156], to: [52, 172] }, { kind: 'bar', at: 'sh', dx: -7, dy: 1 }],
  },
  subidaBanco: {
    // o pé da frente fica no banco; o de trás sai do chão e chega ao lado dele
    anchor: 'hip', at: [98, 106], atB: [120, 72],
    a: { ...STAND, torso: -82 }, b: { ...STAND },
    leg: { end: [[124, 140], [124, 140]], bend: -1 },
    farLeg: { end: [[86, 170], [116, 139]], bend: -1 },
    props: [{ kind: 'rect', x: 102, y: 144, w: 50, h: 8 }, { kind: 'line', from: [110, 152], to: [110, 172] }, { kind: 'line', from: [144, 152], to: [144, 172] }, { kind: 'dumbbell', at: 'ha' }],
  },
  afundoReverso: {
    // o pé da frente não sai do lugar; o de trás dá o passo e volta
    anchor: 'hip', at: [110, 103], atB: [98, 136],
    a: { ...STAND }, b: { ...STAND },
    leg: { end: [[118, 172], [118, 172]], bend: -1 },
    far: { foot: 0 }, farB: { foot: 48 },
    farLeg: { end: [[106, 170], [66, 162]], bend: -1 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  stiffUnilateral: {
    // em pé numa perna só: a outra sobe atrás enquanto o tronco desce
    anchor: 'toe', at: [112, 172],
    a: { ...STAND },
    b: { torso: -8, uarm: 90, farm: 90, thigh: 80, shin: 96, foot: 0 },
    far: { thigh: 92, shin: 96, foot: 10 }, farB: { thigh: 172, shin: 176, foot: 95 },
    props: [{ kind: 'dumbbell', at: 'ha' }],
  },
  ponteGluteo: {
    // costas no chão: só o quadril sobe
    anchor: 'sh', at: [50, 161],
    a: { torso: 180, uarm: 0, farm: 0, thigh: 0, shin: 90, foot: 0 },
    b: { torso: 156, uarm: 0, farm: 0, thigh: 0, shin: 90, foot: 0 },
    arm: { end: [[101, 170], [101, 170]], bend: 1 },
    leg: { end: [[128, 172], [128, 172]], bend: -1 },
  },
  extensaoLombar: {
    // quadril apoiado e pés presos: o tronco desce e sobe até alinhar com as pernas
    anchor: 'hip', at: [92, 96],
    a: { torso: 50, uarm: 188, farm: 28, thigh: 135, shin: 135, foot: 45 },
    b: { torso: -42, uarm: 96, farm: -64, thigh: 135, shin: 135, foot: 45 },
    props: [{ kind: 'slab', from: [102, 114], to: [86, 130] }, { kind: 'line', from: [96, 124], to: [96, 172] }, { kind: 'line', from: [30, 144], to: [62, 172] }, { kind: 'pad', at: 'an', dx: -7, dy: -4 }],
  },
  superman: {
    // de bruços: braços e pernas saem do chão juntos
    anchor: 'hip', at: [94, 166],
    a: { torso: 0, uarm: 0, farm: 0, thigh: 180, shin: 180, foot: 170 },
    b: { torso: -17, uarm: -24, farm: -22, thigh: 194, shin: 196, foot: 190 },
    period: 3.6,
  },
  remadaApoiada: {
    // peito no banco inclinado: só os braços puxam
    anchor: 'hip', at: [80, 109],
    a: { torso: -45, uarm: 90, farm: 88, thigh: 120, shin: 110, foot: 20 },
    b: { torso: -45, uarm: 172, farm: 92, thigh: 120, shin: 110, foot: 20 },
    props: [{ kind: 'slab', from: [84, 128], to: [114, 98] }, { kind: 'line', from: [96, 118], to: [96, 172] }, { kind: 'dumbbell', at: 'ha' }],
  },
  remadaInvertida: {
    // pendurado embaixo da barra, calcanhar no chão: o corpo sobe reto até o peito chegar nela
    anchor: 'an', at: [166, 168],
    a: { torso: 188, uarm: -90, farm: -90, thigh: 8, shin: 8, foot: -75 },
    b: { torso: 204, uarm: 0, farm: -90, thigh: 24, shin: 24, foot: -60 },
    arm: { end: [[62, 102], [62, 102]], bend: 1 },
    props: [{ kind: 'line', from: [62, 60], to: [62, 172] }, { kind: 'bar', at: 'ha' }],
  },
  pullover: {
    // deitado: o halter vem de trás da cabeça até em cima do peito, com o braço quase reto
    ...LYING,
    a: { torso: 180, uarm: 192, farm: 168, ...LYING_LEGS },
    b: { torso: 180, uarm: 262, farm: 274, ...LYING_LEGS },
    props: [BENCH, ...BENCH_LEGS, { kind: 'dumbbell', at: 'ha' }],
  },
  crossoverBaixo: {
    // cabos vêm de baixo: as mãos sobem e se encontram na altura do peito
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 60, farm: 50, ...FRONT_LEGS },
    b: { torso: -90, uarm: 60, farm: 50, ...FRONT_LEGS },
    arm: { mid: [[133, 74], [126, 74]], end: [[152, 91], [104, 58]] },
    props: [{ kind: 'cable', from: [188, 164], to: 'ha' }, { kind: 'line', from: [192, 0], to: [192, 172] }, { kind: 'line', from: [8, 0], to: [8, 172] }],
  },
  crucifixoInvertidoPolia: {
    // cabos cruzados na frente: a mão direita puxa o da esquerda
    front: true, back: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 0, farm: 0, ...FRONT_LEGS },
    b: { torso: -90, uarm: 0, farm: 0, ...FRONT_LEGS },
    arm: { mid: [[118, 60], [140, 56]], end: [[96, 56], [163, 55]] },
    props: [{ kind: 'cable', from: [12, 40], to: 'ha' }, { kind: 'line', from: [192, 0], to: [192, 172] }, { kind: 'line', from: [8, 0], to: [8, 172] }],
  },
  desenvolvimentoArnold: {
    // começa com os cotovelos fechados na frente e abre enquanto sobe
    front: true, anchor: 'an', at: [null, 170],
    a: { torso: -90, uarm: 86, farm: -98, ...FRONT_LEGS },
    b: { torso: -90, uarm: -70, farm: -85, ...FRONT_LEGS },
    props: [{ kind: 'dumbbell', at: 'ha', flat: true }],
  },
  flexaoInclinada: {
    // mãos no banco, pés no chão
    palm: true, anchor: 'toe', at: [30, 173],
    a: { torso: -23, uarm: 90, farm: 90, thigh: 157, shin: 157, foot: 120 },
    b: { torso: -38, uarm: 90, farm: 90, thigh: 142, shin: 142, foot: 120 },
    arm: { end: [[142, 131], [142, 131]], bend: 1 },
    props: [{ kind: 'rect', x: 124, y: 135, w: 48, h: 8 }, { kind: 'line', from: [132, 143], to: [132, 172] }, { kind: 'line', from: [164, 143], to: [164, 172] }],
  },
  flexaoDeclinada: {
    // pés no banco, mãos no chão
    palm: true, anchor: 'toe', at: [32, 138],
    a: { torso: 14, uarm: 90, farm: 90, thigh: 194, shin: 194, foot: 120 },
    b: { torso: 0, uarm: 90, farm: 90, thigh: 180, shin: 180, foot: 120 },
    arm: { end: [[149, 172], [149, 172]], bend: 1 },
    props: [{ kind: 'rect', x: 12, y: 141, w: 48, h: 8 }, { kind: 'line', from: [20, 149], to: [20, 172] }, { kind: 'line', from: [52, 149], to: [52, 172] }],
  },
  elevacaoPernasBarra: {
    anchor: 'ha', at: [92, 3],
    a: { torso: -90, uarm: -90, farm: -90, thigh: 86, shin: 104, foot: 40 },
    b: { torso: -96, uarm: -88, farm: -88, thigh: -4, shin: 4, foot: -40 },
    props: [{ kind: 'line', from: [58, 2], to: [126, 2] }, { kind: 'line', from: [58, 2], to: [58, 172] }],
  },
  pranchaLateral: {
    // apoiado num antebraço só, corpo reto e de frente para quem olha
    faceViewer: true, anchor: 'an', at: [34, 163],
    a: { torso: -16, uarm: 90, farm: 0, thigh: 164, shin: 164, foot: 70 },
    b: { torso: -16, uarm: 90, farm: 0, thigh: 164, shin: 164, foot: 70 },
    arm: { mid: [[145, 162], [145, 162]], end: [[163, 170], [163, 170]] },
    farArm: { end: [[142, 82], [142, 82]], bend: 1 },
    period: 3,
  },
  abdominalBicicleta: {
    // um joelho vem enquanto a outra perna estica, sem encostar no chão
    anchor: 'hip', at: [106, 164],
    a: { torso: 208, uarm: -82, farm: 132, thigh: -112, shin: 2, foot: -40 },
    b: { torso: 212, uarm: -78, farm: 136, thigh: -18, shin: -14, foot: -60 },
    far: { thigh: -18, shin: -14, foot: -60 }, farB: { thigh: -112, shin: 2, foot: -40 },
    period: 2.4,
  },
  escalador: {
    // posição de flexão: os joelhos vêm para o peito, um de cada vez
    palm: true, anchor: 'sh', at: [144, 122],
    a: { torso: -20, uarm: 90, farm: 90, thigh: 160, shin: 160, foot: 120 },
    b: { torso: -20, uarm: 90, farm: 90, thigh: 160, shin: 160, foot: 120 },
    arm: { end: [[146, 172], [146, 172]], bend: 1 },
    leg: { end: [[36, 162], [92, 153]], bend: -1 },
    farLeg: { end: [[92, 153], [36, 162]], bend: -1 },
    period: 1.6,
  },
} satisfies Record<string, Movement>;

export type MovementName = keyof typeof MOVEMENTS;

type Work = { p: MuscleId[]; s: MuscleId[] };
const w = (p: MuscleId[], s: MuscleId[] = []): Work => ({ p, s });

/** Músculos de cada movimento: p = alvo (açaí claro), s = ajudam (açaí escuro). */
export const WORK: Record<MovementName, Work> = {
  supino: w(['peitoral'], ['deltAnt', 'triceps']),
  supinoInclinado: w(['peitoralSup'], ['deltAnt', 'triceps']),
  crucifixo: w(['peitoral'], ['deltAnt']),
  crossover: w(['peitoral'], ['deltAnt']),
  flexao: w(['peitoral'], ['triceps', 'deltAnt', 'abdomen']),
  paralelas: w(['peitoral', 'triceps'], ['deltAnt']),
  remada: w(['dorsal'], ['trapezio', 'deltPost', 'biceps', 'lombar']),
  remadaUnilateral: w(['dorsal'], ['trapezio', 'deltPost', 'biceps']),
  remadaSentada: w(['dorsal'], ['trapezio', 'deltPost', 'biceps']),
  puxada: w(['dorsal'], ['biceps', 'trapezio', 'deltPost']),
  barraFixa: w(['dorsal'], ['biceps', 'trapezio', 'deltPost']),
  pulldownBracoReto: w(['dorsal'], ['triceps', 'abdomen']),
  terra: w(['posterior', 'gluteo'], ['lombar']),
  agachamento: w(['quadriceps', 'gluteo'], ['posterior', 'lombar']),
  legPress: w(['quadriceps', 'gluteo'], ['posterior']),
  extensora: w(['quadriceps']),
  flexora: w(['posterior'], ['panturrilha']),
  panturrilha: w(['panturrilha']),
  elevacaoPelvica: w(['gluteo'], ['posterior']),
  abdominal: w(['abdomen']),
  prancha: w(['abdomen'], ['deltAnt', 'quadriceps']),
  rosca: w(['biceps'], ['antebraco']),
  roscaInclinada: w(['biceps'], ['antebraco']),
  tricepsPolia: w(['triceps'], ['antebraco']),
  tricepsTesta: w(['triceps']),
  tricepsFrances: w(['triceps']),
  desenvolvimento: w(['deltAnt', 'deltLat'], ['triceps', 'trapezio']),
  elevacaoLateral: w(['deltLat'], ['trapezio']),
  elevacaoFrontal: w(['deltAnt'], ['peitoralSup']),
  remadaAlta: w(['deltLat', 'trapezio'], ['biceps']),
  encolhimento: w(['trapezio']),
  facePull: w(['deltPost'], ['trapezio']),
  crucifixoReto: w(['peitoral'], ['deltAnt']),
  crucifixoInvertido: w(['deltPost'], ['trapezio']),
  peckInvertido: w(['deltPost'], ['trapezio']),
  tricepsBanco: w(['triceps'], ['peitoral', 'deltAnt']),
  tricepsCoice: w(['triceps']),
  terraConvencional: w(['posterior', 'gluteo'], ['lombar', 'quadriceps']),
  goodMorning: w(['posterior'], ['gluteo', 'lombar']),
  goblet: w(['quadriceps', 'gluteo'], ['posterior']),
  afundo: w(['quadriceps', 'gluteo'], ['posterior']),
  bulgaro: w(['quadriceps', 'gluteo'], ['posterior']),
  mesaFlexora: w(['posterior'], ['panturrilha']),
  flexoraEmPe: w(['posterior'], ['panturrilha']),
  nordica: w(['posterior'], ['panturrilha', 'gluteo']),
  panturrilhaBarra: w(['panturrilha']),
  panturrilhaSentado: w(['panturrilha']),
  panturrilhaLegPress: w(['panturrilha']),
  abducao: w(['gluteo']),
  coiceGluteo: w(['gluteo'], ['posterior']),
  abdominalPolia: w(['abdomen']),
  abdominalInfra: w(['abdomen']),
  abdominalRoda: w(['abdomen'], ['dorsal', 'deltAnt']),
  roscaScott: w(['biceps'], ['antebraco']),
  roscaAranha: w(['biceps'], ['antebraco']),
  roscaConcentrada: w(['biceps'], ['antebraco']),
  roscaBayesian: w(['biceps'], ['antebraco']),
  roscaPunho: w(['antebraco']),
  supinoDeclinado: w(['peitoral'], ['triceps', 'deltAnt']),
  supinoMaquina: w(['peitoral'], ['triceps', 'deltAnt']),
  remadaMaquina: w(['dorsal'], ['trapezio', 'deltPost', 'biceps']),
  desenvolvimentoSentado: w(['deltAnt', 'deltLat'], ['triceps', 'trapezio']),
  crucifixoInclinado: w(['peitoralSup'], ['deltAnt']),
  tricepsTestaInclinado: w(['triceps']),
  hack: w(['quadriceps'], ['gluteo', 'posterior']),
  sissy: w(['quadriceps']),
  abdominalMaquina: w(['abdomen']),
  dipsMaquina: w(['triceps'], ['peitoral', 'deltAnt']),
  adutora: w(['adutor']),
  terraSumo: w(['gluteo', 'quadriceps', 'adutor'], ['posterior', 'lombar']),
  agachamentoFrontal: w(['quadriceps'], ['gluteo', 'abdomen']),
  agachamentoHalteres: w(['quadriceps', 'gluteo'], ['posterior']),
  agachamentoSemPeso: w(['quadriceps', 'gluteo'], ['posterior']),
  legPressHorizontal: w(['quadriceps', 'gluteo'], ['posterior']),
  bulgaroSmith: w(['quadriceps', 'gluteo'], ['posterior']),
  subidaBanco: w(['quadriceps', 'gluteo'], ['posterior']),
  afundoReverso: w(['quadriceps', 'gluteo'], ['posterior']),
  stiffUnilateral: w(['posterior'], ['gluteo', 'lombar']),
  ponteGluteo: w(['gluteo'], ['posterior']),
  extensaoLombar: w(['lombar'], ['gluteo', 'posterior']),
  superman: w(['lombar'], ['gluteo', 'deltPost']),
  remadaApoiada: w(['dorsal'], ['trapezio', 'deltPost', 'biceps']),
  remadaInvertida: w(['dorsal'], ['trapezio', 'deltPost', 'biceps']),
  pullover: w(['dorsal'], ['peitoral', 'triceps']),
  crossoverBaixo: w(['peitoralSup'], ['deltAnt']),
  crucifixoInvertidoPolia: w(['deltPost'], ['trapezio']),
  desenvolvimentoArnold: w(['deltAnt', 'deltLat'], ['triceps', 'trapezio']),
  flexaoInclinada: w(['peitoral'], ['triceps', 'deltAnt', 'abdomen']),
  flexaoDeclinada: w(['peitoralSup'], ['triceps', 'deltAnt', 'abdomen']),
  elevacaoPernasBarra: w(['abdomen'], ['antebraco']),
  pranchaLateral: w(['obliquo'], ['abdomen', 'gluteo']),
  abdominalBicicleta: w(['abdomen', 'obliquo']),
  escalador: w(['abdomen'], ['deltAnt', 'quadriceps']),
};

/** Movimentos em que o músculo contrai na pose a (descer é a parte fácil). */
const PEAK_A: MovementName[] = ['paralelas', 'terra', 'terraConvencional', 'goodMorning', 'agachamento', 'goblet', 'afundo', 'bulgaro', 'hack', 'sissy',
  'terraSumo', 'agachamentoFrontal', 'agachamentoHalteres', 'agachamentoSemPeso', 'bulgaroSmith', 'afundoReverso', 'stiffUnilateral'];
/** De frente, mas o que trabalha está nas costas: mostra o corpo de costas. */
const FROM_BACK: MovementName[] = ['puxada', 'barraFixa'];

/**
 * De bruços (serrote): o desenho foi feito com a cabeça à esquerda, mas
 * de lado o corpo sempre olha para a direita (é isso que diz onde fica a frente: peito, bíceps,
 * quadríceps). Espelhar põe a cabeça à direita e o peito virado para o chão, como deve ser.
 */
const FACE_DOWN: MovementName[] = ['remadaUnilateral'];

function flipPose(p: Pose): Pose {
  return {
    torso: mirror(p.torso), uarm: mirror(p.uarm), farm: mirror(p.farm), thigh: mirror(p.thigh), shin: mirror(p.shin),
    foot: mirror(p.foot ?? 0), lift: p.lift,
  };
}

function flipX(m: Movement): void {
  const fx = (x: number) => VIEW.w - x;
  const fp = (q: Pt): Pt => [fx(q[0]), q[1]];
  m.a = flipPose(m.a);
  m.b = flipPose(m.b);
  if (m.far) {
    const f = m.far;
    m.far = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, k === 'lift' ? v : mirror(v as number)])) as Partial<Pose>;
  }
  if (m.at[0] != null) m.at = [fx(m.at[0]), m.at[1]];
  m.props = m.props?.map((pr) => {
    switch (pr.kind) {
      case 'line': case 'slab': return { ...pr, from: fp(pr.from), to: fp(pr.to) };
      case 'cable': return { ...pr, from: fp(pr.from) };
      case 'rect': return { ...pr, x: fx(pr.x + pr.w) };
      case 'plate': return { ...pr, angle: mirror(pr.angle) };
      default: return pr;
    }
  });
}

for (const [k, mv] of Object.entries(MOVEMENTS) as [MovementName, Movement][]) {
  if (FACE_DOWN.includes(k)) flipX(mv);
  mv.muscles = WORK[k];
  if (PEAK_A.includes(k)) mv.peak = 'a';
  if (FROM_BACK.includes(k)) mv.back = true;
}

/** Ajustes pelo nome do exercício: halteres no lugar da barra, músculo alvo de variações. */
export function variantFor(key: MovementName, name: string): Movement {
  const n = strip(name);
  const base: Movement = MOVEMENTS[key];
  let props = base.props;
  if (/halter/.test(n) && ['supino', 'supinoInclinado', 'supinoDeclinado', 'remada', 'terra', 'terraConvencional', 'tricepsTesta', 'elevacaoPelvica', 'remadaAlta'].includes(key)) {
    props = props?.map((p) => (p.kind === 'bar' ? { ...p, kind: 'dumbbell' as const } : p));
  }
  if (/barra|militar/.test(n) && ['rosca', 'desenvolvimento', 'encolhimento'].includes(key)) {
    props = props?.map((p) => (p.kind === 'dumbbell' ? { ...p, kind: 'bar' as const } : p));
  }
  if (key === 'supinoInclinado' && /maquina/.test(n)) props = props?.map((p) => (p.kind === 'bar' ? { ...p, kind: 'pad' as const } : p));
  if (key === 'desenvolvimentoSentado' && /smith/.test(n)) props = props?.map((p) => (p.kind === 'pad' ? { ...p, kind: 'bar' as const } : p));
  // rosca no cabo: o peso puxa da polia baixa, não do halter
  if (key === 'rosca' && /cabo|polia/.test(n)) props = [{ kind: 'cable', from: [165, 166], to: 'ha' }];
  if (key === 'tricepsCoice' && /halter/.test(n)) props = [{ kind: 'dumbbell', at: 'ha' }];
  if (key === 'elevacaoPelvica' && /maquina/.test(n)) props = props?.map((p) => (p.kind === 'bar' ? { ...p, kind: 'pad' as const } : p));
  if (/sem peso|peso do corpo/.test(n) && ['afundo', 'afundoReverso', 'panturrilha', 'subidaBanco', 'stiffUnilateral'].includes(key)) props = props?.filter((p) => p.kind !== 'dumbbell');
  let muscles = base.muscles;
  if (/martelo|rosca.*invertida|zottman/.test(n)) muscles = w(['biceps', 'antebraco'], []);
  else if (/inclinad/.test(n) && key === 'crossover') muscles = w(['peitoralSup'], ['deltAnt']);
  else if (/supino.*fechad/.test(n)) muscles = w(['triceps'], ['peitoral', 'deltAnt']);
  else if (/flexao.*diamante/.test(n)) muscles = w(['triceps'], ['peitoral', 'deltAnt', 'abdomen']);
  else if (/abdominal.*obliquo/.test(n)) muscles = w(['obliquo'], ['abdomen']);
  else if (/stiff/.test(n)) muscles = w(['posterior'], ['gluteo', 'lombar']);
  else if (/supinada|chin/.test(n)) muscles = w(['dorsal', 'biceps'], ['trapezio']);
  return props === base.props && muscles === base.muscles ? base : { ...base, props, muscles };
}

const strip = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Palavras do nome → movimento. A ordem importa: o primeiro que bate vence. */
const BY_NAME: [RegExp, MovementName][] = [
  [/prancha.*lateral/, 'pranchaLateral'],
  [/escalador|mountain climber/, 'escalador'],
  [/superman/, 'superman'],
  [/abdominal.*bicicleta/, 'abdominalBicicleta'],
  [/elevacao de pernas.*barra/, 'elevacaoPernasBarra'],
  [/prancha/, 'prancha'],
  [/abdominal.*(roda|rolinho)|ab wheel/, 'abdominalRoda'],
  [/abdominal.*infra|infra.*abdominal|elevacao de pernas/, 'abdominalInfra'],
  [/(abdominal|crunch).*(polia|cabo|corda)/, 'abdominalPolia'],
  [/(abdominal|crunch).*maquina/, 'abdominalMaquina'],
  [/abdominal|crunch/, 'abdominal'],
  [/(panturrilha|gemeo).*leg press/, 'panturrilhaLegPress'],
  [/(panturrilha|gemeo).*sentad/, 'panturrilhaSentado'],
  [/(panturrilha|gemeo).*(smith|maquina|barra)/, 'panturrilhaBarra'],
  [/panturrilha|gemeo/, 'panturrilha'],
  [/aducao|adutora/, 'adutora'],
  [/abducao|abdutora/, 'abducao'],
  [/coice.*(gluteo)|gluteo.*(coice|polia|cabo)/, 'coiceGluteo'],
  [/ponte.*gluteo/, 'ponteGluteo'],
  [/pelvica|hip thrust/, 'elevacaoPelvica'],
  [/flexao.*inclinad/, 'flexaoInclinada'],
  [/flexao.*declinad/, 'flexaoDeclinada'],
  [/flexao de braco|flexao braco|flexao.*diamante/, 'flexao'],
  [/extensao lombar|hiperextensao|banco romano/, 'extensaoLombar'],
  [/nordica/, 'nordica'],
  [/flexora.*(em pe|vertical)/, 'flexoraEmPe'],
  [/mesa flexora|flexora deitad/, 'mesaFlexora'],
  [/flexora|leg curl/, 'flexora'],
  [/extensora/, 'extensora'],
  [/leg press.*horizontal/, 'legPressHorizontal'],
  [/leg press/, 'legPress'],
  [/bulgaro.*smith/, 'bulgaroSmith'],
  [/bulgaro/, 'bulgaro'],
  [/step ?-?up|subida no banco/, 'subidaBanco'],
  [/(passada|afundo|avanco).*(revers|atras)/, 'afundoReverso'],
  [/passada|afundo|avanco/, 'afundo'],
  [/goblet/, 'goblet'],
  [/hack/, 'hack'],
  [/sissy/, 'sissy'],
  [/agachamento.*frontal|front squat/, 'agachamentoFrontal'],
  [/agachamento.*halter/, 'agachamentoHalteres'],
  [/agachamento.*(sem peso|peso do corpo)/, 'agachamentoSemPeso'],
  [/agachamento|squat|hack/, 'agachamento'],
  [/good morning/, 'goodMorning'],
  [/terra.*sumo/, 'terraSumo'],
  [/(stiff|rdl|terra).*unilateral/, 'stiffUnilateral'],
  [/levantamento terra(?!.*romeno)/, 'terraConvencional'],
  [/terra|rdl|stiff/, 'terra'],
  [/testa.*inclinad/, 'tricepsTestaInclinado'],
  [/triceps testa|testa/, 'tricepsTesta'],
  [/frances|acima da cabeca|overhead/, 'tricepsFrances'],
  [/rosca.*(aranha|spider)|spider curl/, 'roscaAranha'],
  [/rosca.*scott|banco scott/, 'roscaScott'],
  [/rosca.*concentrada/, 'roscaConcentrada'],
  [/bayesian/, 'roscaBayesian'],
  [/rosca.*punho/, 'roscaPunho'],
  [/rosca.*inclinad|inclinad.*rosca|rosca banco/, 'roscaInclinada'],
  [/triceps.*coice|coice.*triceps/, 'tricepsCoice'],
  [/triceps.*banco|mergulho/, 'tricepsBanco'],
  [/dips.*maquina|triceps.*maquina/, 'dipsMaquina'],
  [/paralela|dips/, 'paralelas'],
  [/triceps/, 'tricepsPolia'],
  [/rosca/, 'rosca'],
  [/crucifixo invertido.*(peck|maquina|voador)/, 'peckInvertido'],
  [/crucifixo invertido.*(polia|cabo)/, 'crucifixoInvertidoPolia'],
  [/crucifixo invertido/, 'crucifixoInvertido'],
  [/face pull|posterior de ombro/, 'facePull'],
  [/crossover.*baixa/, 'crossoverBaixo'],
  [/crossover/, 'crossover'],
  [/peck deck|voador|crucifixo.*maquina/, 'crucifixo'],
  [/crucifixo.*inclinad/, 'crucifixoInclinado'],
  [/crucifixo/, 'crucifixoReto'],
  [/supino.*inclinad/, 'supinoInclinado'],
  [/supino.*declinad/, 'supinoDeclinado'],
  [/supino.*maquina/, 'supinoMaquina'],
  [/supino/, 'supino'],
  [/elevacao lateral/, 'elevacaoLateral'],
  [/elevacao frontal/, 'elevacaoFrontal'],
  [/arnold/, 'desenvolvimentoArnold'],
  [/desenvolvimento.*(maquina|smith)/, 'desenvolvimentoSentado'],
  [/desenvolvimento|militar/, 'desenvolvimento'],
  [/encolhimento/, 'encolhimento'],
  [/remada invertida/, 'remadaInvertida'],
  [/remada.*apoiad/, 'remadaApoiada'],
  [/remada alta/, 'remadaAlta'],
  [/remada baixa|remada sentada/, 'remadaSentada'],
  [/remada.*(articulada|maquina)/, 'remadaMaquina'],
  [/serrote|unilateral/, 'remadaUnilateral'],
  [/remada|cavalinho/, 'remada'],
  [/pullover(?!.*(polia|cabo|maquina|corda))/, 'pullover'],
  [/braco reto|pullover/, 'pulldownBracoReto'],
  [/barra fixa|graviton|pull ?up|chin ?up/, 'barraFixa'],
  [/puxada|pulldown/, 'puxada'],
];

/** Sem palavra conhecida no nome: o movimento mais típico do grupo muscular. */
const BY_MUSCLE: Record<string, MovementName> = {
  peito: 'supino', costas: 'remada', ombro: 'desenvolvimento', biceps: 'rosca', triceps: 'tricepsPolia',
  antebraco: 'rosca', quadriceps: 'agachamento', posterior: 'terra', gluteo: 'elevacaoPelvica',
  panturrilha: 'panturrilha', core: 'abdominal',
};

/** Qual animação mostrar para um exercício, ou null quando não dá para saber. */
export function movementFor(name: string, muscle: string | null): MovementName | null {
  const n = strip(name);
  for (const [re, mv] of BY_NAME) if (re.test(n)) return mv;
  return (muscle && BY_MUSCLE[muscle]) || null;
}
