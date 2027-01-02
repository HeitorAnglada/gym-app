/**
 * Treino fora do app: o que a notificação (tela de bloqueio, barra, topo da tela) mostra e o que
 * os botões dela fazem. Usa as mesmas ações da tela de treino.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { formatLoad } from '../domain/editing.ts';
import { plannedSets } from '../domain/session.ts';
import { duoOf, friendLine } from './dupla.ts';
import { currentExercise, endSet, nextValues, nudgeRunningRest, setNext, startSet, targetOf } from './treino.ts';
import { exerciseOutlook, getOpenWorkout, loadWorkout, type WorkoutData } from './workout.ts';

type Db = SQLiteDatabase;

export type LiveAction = 'serie' | 'descanso' | 'mais15' | 'valores';

/** Carga e reps escolhidas no relógio, com o exercício e a série que ele mostrava. */
export interface LiveValues {
  weId: string;
  done: number;
  load: number;
  reps: number;
}

/** As partes que o app do relógio (wear/) desenha; a notificação usa os textos prontos. */
export interface LiveDetail {
  phase: 'pronto' | 'serie' | 'descanso';
  routine: string;
  serie: string;
  /** Vem aí outro exercício: a tela diz "a seguir". */
  between: boolean;
  weId: string;
  done: number;
  name: string;
  load: number;
  reps: number;
  step: number;
}

/** Lido pelo módulo nativo (LiveState.kt): mudou aqui, muda lá. */
export interface LiveState {
  header: string;
  title: string;
  overTitle: string | null;
  text: string;
  /** Início do relógio em ms, ou null sem relógio. */
  startedAt: number | null;
  targetSec: number | null;
  actions: { id: LiveAction; title: string; hideWhenOver?: boolean }[];
  expiresAt: number;
  /** null com todas as séries feitas. */
  detail: LiveDetail | null;
  /** Quem preenche é syncLive (src/ui/aoVivo.ts), pelos ajustes. Sem ele, nada vai para o relógio. */
  watch?: { alertChannel: string | null } | null;
  /** Treinando junto: o que o amigo está fazendo, em poucas letras. Também vai para o relógio. */
  friend: string | null;
}

/** Sem finalização automática (0 h), a notificação de um treino esquecido ainda some um dia. */
const FALLBACK_HOURS = 12;

export async function liveState(db: Db, data: WorkoutData, autoFinishHours: number): Promise<LiveState> {
  const state = await workoutState(db, data, autoFinishHours);
  const duo = await duoOf(db, data.workout.id);
  if (!duo) return { ...state, friend: null };
  const friend = friendLine(duo, data, Date.now()).short;
  return { ...state, header: `${state.header} · ${friend}`, friend };
}

async function workoutState(db: Db, data: WorkoutData, autoFinishHours: number): Promise<Omit<LiveState, 'friend'>> {
  const { workout, exercises } = data;
  const lastActivity = new Date(workout.last_activity_at ?? workout.started_at).getTime();
  const expiresAt = lastActivity + (autoFinishHours || FALLBACK_HOURS) * 3600_000;
  const treino = `Treino ${workout.routine_code ?? ''}`.trim();
  const current = currentExercise(data);
  if (!current) {
    return { header: treino, title: 'Todas as séries feitas', overTitle: null, text: 'Abra o kargo para finalizar o treino.', startedAt: null, targetSec: null, actions: [], expiresAt, detail: null };
  }

  const outlook = await exerciseOutlook(db, current.exercise_id, targetOf(current), current.step_kg, current.initial_load, workout.id);
  const { load, reps } = nextValues(current, outlook.prefill);
  const planned = plannedSets(current.sets_min, current.sets_max, current.sets_adjust);
  const done = current.sets.length;
  const serie = `série ${done + 1} de ${Math.max(planned.max, done + 1)}`;
  // carga na frente: se o Android cortar a linha, corta o nome do exercício
  const text = `${load ? `${formatLoad(load)} kg × ${reps}` : `${reps} reps`} · ${current.name}`;
  const startedAt = workout.phase_started_at ? new Date(workout.phase_started_at).getTime() : null;

  const between = workout.phase !== 'serie' && done === 0 && exercises.some((e) => e.sets.length > 0);
  const phase = workout.phase === 'serie' || workout.phase === 'descanso' ? workout.phase : 'pronto';
  const detail: LiveDetail = { phase, routine: treino, serie, between, weId: current.id, done, name: current.name, load, reps, step: current.step_kg };

  if (workout.phase === 'serie') {
    return { header: treino, title: serie.replace('s', 'S'), overTitle: null, text, startedAt, targetSec: null, actions: [{ id: 'descanso', title: 'Iniciar descanso' }], expiresAt, detail };
  }
  const start = { id: 'serie', title: 'Iniciar série' } as const;
  if (workout.phase === 'descanso') {
    return {
      header: between ? `a seguir · ${serie}` : serie,
      title: 'Descanso',
      overTitle: 'Hora da série',
      text,
      startedAt,
      targetSec: workout.rest_target_sec || null,
      actions: [start, { id: 'mais15', title: '+15s', hideWhenOver: true }],
      expiresAt,
      detail,
    };
  }
  return { header: serie, title: treino, overTitle: null, text, startedAt: null, targetSec: null, actions: [start], expiresAt, detail };
}

/** O que fazer com o aviso do fim do descanso depois do botão. undefined = deixar como está. */
export type RestAlert = { left: number; target: number; nextName: string } | null | undefined;

/** Botão da notificação ou do relógio, no treino aberto. Toque repetido ou atrasado não faz nada. */
export async function runLiveAction(db: Db, action: LiveAction, values?: LiveValues): Promise<{ workoutId: string; alert: RestAlert } | null> {
  const open = await getOpenWorkout(db);
  const data = open && (await loadWorkout(db, open.id));
  if (!data) return null;
  const workoutId = data.workout.id;
  if (action === 'serie') {
    return { workoutId, alert: (await startSet(db, data)) ? null : undefined };
  }
  if (action === 'descanso') {
    if (data.workout.phase !== 'serie') return { workoutId, alert: undefined };
    const rest = await endSet(db, data);
    return { workoutId, alert: rest ? { left: rest.seconds, target: rest.seconds, nextName: rest.nextName } : undefined };
  }
  if (action === 'valores') {
    const current = currentExercise(data);
    // o treino pode ter andado no celular enquanto a pessoa mexia no relógio
    const same = !!values && current?.id === values.weId && current.sets.length === values.done;
    if (same && Number.isFinite(values.load) && Number.isFinite(values.reps)) await setNext(db, current, values.load, values.reps);
    return { workoutId, alert: undefined };
  }
  if (action !== 'mais15') return { workoutId, alert: undefined };
  const nudged = await nudgeRunningRest(db, data, 15);
  return { workoutId, alert: nudged ? { ...nudged, nextName: currentExercise(data)?.name ?? '' } : undefined };
}
