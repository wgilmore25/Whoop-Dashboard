import { baselineBefore, dateDaysBefore, historicalMorning, historicalRecommendation } from "@/lib/recommendations/history";
import { ewma, normalizeDailyMetrics, sleepBaselineHoursForDate } from "@/lib/sync/normalization";
import { mockTodayMetrics } from "@/lib/mock-data";
import type { MorningCheckIn, StravaActivity, WhoopRecovery, WhoopSleep } from "@/lib/types";

const date = "2026-03-24";
const sleep = (day: string, hours: number, raw_json?: unknown): WhoopSleep => ({
  id: day, user_id: "u", sleep_id: day, start_time: dateDaysBefore(day, 1) + "T23:00:00Z",
  end_time: day + "T12:00:00Z", sleep_seconds: hours * 3600,
  sleep_efficiency: 0.9, sleep_performance_pct: 90, raw_json,
});
const recovery = (day: string, score: number): WhoopRecovery => ({
  id: day, user_id: "u", cycle_id: day, source_created_at: day + "T13:00:00Z",
  score, hrv_rmssd: 55, resting_hr: 50,
});
const activity = (id: string, time: string, kilojoules: number): StravaActivity => ({
  id, strava_activity_id: id, user_id: "u", start_date: time, type: "Ride", name: "Ride",
  elapsed_time: 3600, moving_time: 3600, kilojoules,
});

test("sleep baseline uses the same prior 14-night EWMA as normalization, not today's sleep", () => {
  const prior = [6, 7, 8, 7, 6.5].map((hours, index) => sleep(dateDaysBefore(date, 5 - index), hours));
  const records = [sleep(dateDaysBefore(date, 15), 12), ...prior, sleep(date, 9),
    sleep(dateDaysBefore(date, 1), 1, { nap: true }), sleep("2026-03-25", 12)];
  const baseline = sleepBaselineHoursForDate(records, date);
  expect(baseline).toBeCloseTo(ewma([6, 7, 8, 7, 6.5])!);
  const metrics = normalizeDailyMetrics({ userId: "u", targetDate: new Date(date + "T15:00:00Z"),
    recoveries: [], activities: [], sleepRecords: records });
  expect(metrics.sleep_vs_baseline_pct).toBeCloseTo((9 / baseline! - 1) * 100);
  expect(sleepBaselineHoursForDate(prior.slice(0, 4), date)).toBeNull();
  expect(sleepBaselineHoursForDate(prior, date)).toBe(baseline);
});

test("historical morning excludes post-wake and future activities and recoveries", () => {
  const rows = [activity("previous", "2026-03-23T20:00:00Z", 400),
    activity("early", "2026-03-24T09:00:00Z", 100),
    activity("ongoing", "2026-03-24T11:30:00Z", 700),
    activity("later", "2026-03-24T12:30:00Z", 900),
    activity("future", "2026-03-25T09:00:00Z", 1000)];
  const input = { userId: "u", activities: rows, recoveries: [recovery(date, 65), recovery("2026-03-25", 99)],
    sleepRecords: [sleep(date, 7), sleep("2026-03-25", 10)] };
  const result = historicalMorning(input, date);
  expect(result.metrics.load_3d).toBe(500);
  expect(result.metrics.recovery_score).toBe(65);
  expect(result.metrics.sleep_hours).toBe(7);
  expect(result.cutoff).toBe("2026-03-24T13:00:00.000Z");
  expect(historicalMorning({ ...input, activities: rows.slice(0, 2), recoveries: input.recoveries.slice(0, 1) }, date).metrics.load_7d).toBe(result.metrics.load_7d);
});

test("each historical date has its own prior-only baseline and missing wearable inputs stay unfilled", () => {
  const rows = Array.from({ length: 29 }, (_, i) => ({ ...mockTodayMetrics, date: dateDaysBefore(date, 29 - i), recovery_score: 60 }));
  const baseline = baselineBefore([...rows, { ...mockTodayMetrics, date, recovery_score: 100 }], date);
  expect(baseline.valid_days).toBe(27);
  expect(baseline.recovery_median).toBe(60);
  const metrics = { ...mockTodayMetrics, date };
  expect(historicalRecommendation({ ...metrics, sleep_hours: null }, baseline, null, "mixed", date + "T13:00:00Z")).toBeNull();
  expect(historicalRecommendation(metrics, { ...baseline, valid_days: 6 }, null, "mixed", date + "T13:00:00Z")).toBeNull();
});

test("late or absent check-ins are never invented or applied to the reconstructed morning", () => {
  const baseline = { valid_days: 27, recovery_median: 60, load_7d_median: 3000 };
  const cutoff = date + "T13:00:00Z";
  const checkIn: MorningCheckIn = {
    user_id: "u", date, fatigue: 2, soreness: 2, stress: 2, motivation: 3,
    illness_symptoms: true, pain_or_injury: false, travel_or_jet_lag: false, planned_session: "off",
    updated_at: date + "T18:00:00Z",
  };
  const absent = historicalRecommendation(mockTodayMetrics, baseline, null, "mixed", cutoff);
  const late = historicalRecommendation(mockTodayMetrics, baseline, checkIn, "mixed", cutoff);
  expect(late).toEqual(absent);
  expect(late?.checkIn).toBeNull();
  const early = historicalRecommendation(mockTodayMetrics, baseline, { ...checkIn, updated_at: date + "T12:30:00Z" }, "mixed", cutoff);
  expect(early?.recommendation.recommended_session).toBe("off");
});
