/** O que os widgets da tela inicial mostram (modules/kargo-widgets). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { dayKey, startOfWeek } from '../domain/dates.ts';
import { listWorkouts } from './queries.ts';
import { loadWeekGoal } from './resumo.ts';

export interface WidgetState {
  /** Por dia treinado ("2026-12-26"): a letra do último treino do dia e quantos foram. */
  days: Record<string, { code: string | null; count: number }>;
  weekGoal: number;
}

/**
 * Os treinos do mês atual e do começo da semana do dia 1. O widget escolhe sozinho a semana e o mês
 * de hoje, então continua certo se virar o dia ou o mês sem o app abrir.
 */
export async function widgetState(db: SQLiteDatabase, now = new Date()): Promise<WidgetState> {
  const from = startOfWeek(new Date(now.getFullYear(), now.getMonth(), 1));
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const days: WidgetState['days'] = {};
  // do mais novo para o mais antigo: o primeiro de cada dia dá a letra, como no Histórico
  for (const w of await listWorkouts(db, from.toISOString(), to.toISOString())) {
    const day = (days[dayKey(new Date(w.started_at))] ??= { code: w.code, count: 0 });
    day.count += 1;
  }
  return { days, weekGoal: await loadWeekGoal(db) };
}
