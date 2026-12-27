import { buildRecommendation, type BaselineContext } from "./engine";
import { isUsableOvernightSleep, normalizeDailyMetrics, type NormalizationInput } from "../sync/normalization";
import type { DailyMetrics, MorningCheckIn, TrainingMode } from "../types";

export const HISTORY_DAYS = 28;
export const HISTORY_LOOKBACK_DAYS = 65;

export function dateDaysBefore(date: string, days: number): string {
  const result = new Date(date + "T00:00:00Z");
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
}

function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const center = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[center] : (sorted[center - 1] + sorted[center]) / 2;
}

export function baselineBefore(rows: DailyMetrics[], date: string): BaselineContext {
  const start = dateDaysBefore(date, 27);
  const historical = rows.filter((row) => row.date >= start && row.date < date);
  return {
    valid_days: historical.filter((row) => row.recovery_score != null && row.sleep_hours != null).length,
    recovery_median: median(historical.map((row) => row.recovery_score).filter((v): v is number => v != null)),
    load_7d_median: median(historical.map((row) => row.load_7d).filter((v): v is number => v != null)),
  };
}

/** Reconstruct a morning with only data available for that date.
 * Do not include the session that the recommendation is meant to precede.
 * Preserve the dashboard's UTC date convention.
 */
export function historicalMorning(input: Omit<NormalizationInput, "targetDate">, date: string) {
  const overnight = input.sleepRecords.find((row) =>
    isUsableOvernightSleep(row) && new Date(row.end_time).toISOString().slice(0, 10) === date);
  const recovery = input.recoveries.find((row) =>
    row.score != null && new Date(row.source_created_at).toISOString().slice(0, 10) === date);
  const wakeMs = overnight ? Date.parse(overnight.end_time) : Date.parse(date);
  const cutoffMs = Math.max(wakeMs, recovery ? Date.parse(recovery.source_created_at) : wakeMs);
  const targetDate = new Date(cutoffMs);
  const metrics = normalizeDailyMetrics({
    ...input, targetDate,
    recoveries: input.recoveries.filter((row) => Date.parse(row.source_created_at) <= cutoffMs),
    sleepRecords: input.sleepRecords.filter((row) => Date.parse(row.end_time) <= cutoffMs),
    activities: input.activities.filter((row) =>
      Date.parse(row.start_date) + Math.max(0, row.elapsed_time || row.moving_time || 0) * 1000 <= wakeMs),
  });
  return { metrics, cutoff: targetDate.toISOString() };
}

export function historicalRecommendation(
  metrics: DailyMetrics, baseline: BaselineContext, checkIn: MorningCheckIn | null,
  trainingMode: TrainingMode, cutoff: string,
) {
  if (metrics.recovery_score == null || metrics.sleep_hours == null ||
      metrics.sleep_hours <= 0 || baseline.valid_days < 7) return null;
  // Only use a check-in if we know it was saved by the reconstructed morning.
  const availableCheckIn = checkIn?.updated_at && Date.parse(checkIn.updated_at) <= Date.parse(cutoff)
    ? checkIn : null;
  const recommendation = buildRecommendation({ metrics, baseline, checkIn: availableCheckIn, trainingMode });
  return {
    recommendation,
    checkIn: availableCheckIn,
  };
}
