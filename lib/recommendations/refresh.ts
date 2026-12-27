import { createServiceClient } from "@/lib/supabase/server";
import { buildRecommendation } from "@/lib/recommendations/engine";
import { generateExplanation } from "@/lib/explanations/generator";
import { normalizeDailyMetrics } from "@/lib/sync/normalization";
import { readinessInputGaps, syncFreshness } from "@/lib/sync/freshness";
import type { DecisionContext, MorningCheckIn, OAuthConnection, Recommendation, StravaActivity } from "@/lib/types";
import { baselineBefore, dateDaysBefore, historicalMorning, historicalRecommendation, HISTORY_DAYS, HISTORY_LOOKBACK_DAYS } from "./history";

export async function refreshRecommendation(userId: string, now = new Date()) {
  const serviceClient = createServiceClient();
  const today = now.toISOString().slice(0, 10);

  // Load enough history to establish a personal, not population-wide, context.
  const since = new Date(now.getTime() - HISTORY_LOOKBACK_DAYS * 86_400_000).toISOString();
  const firstHistoryDate = dateDaysBefore(today, HISTORY_DAYS - 1);

  const activitiesQuery = async () => {
    const pageSize = 500;
    const activities: StravaActivity[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await serviceClient.from("strava_activities")
        .select("*")
        .eq("user_id", userId)
        .gte("start_date", since)
        .order("start_date", { ascending: true })
        .order("strava_activity_id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) return { data: null, error };
      activities.push(...data);
      if (data.length < pageSize) return { data: activities, error: null };
    }
  };
  const [recoveries, sleepRecords, activities, settings, checkIns, connections, existingRecommendations] = await Promise.all([
    serviceClient
      .from("whoop_recoveries")
      .select("*")
      .eq("user_id", userId)
      .gte("source_created_at", since)
      .order("source_created_at", { ascending: true }),
    serviceClient
      .from("whoop_sleep")
      .select("*")
      .eq("user_id", userId)
      .gte("start_time", since)
      .order("start_time", { ascending: true }),
    activitiesQuery(),
    serviceClient
      .from("user_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle(),
    serviceClient
      .from("morning_checkins")
      .select("*")
      .eq("user_id", userId)
      .gte("date", firstHistoryDate)
      .lte("date", today),
    serviceClient
      .from("oauth_connections")
      .select("provider, status, last_synced_at")
      .eq("user_id", userId),
    serviceClient.from("recommendations").select("date").eq("user_id", userId)
      .gte("date", firstHistoryDate).lte("date", today),
  ]);

  const queryError = [recoveries, sleepRecords, activities, settings, checkIns, connections, existingRecommendations].find((result) => result.error)?.error;
  if (queryError) {
    console.error("[recommendation] Could not read inputs:", queryError);
    return { error: "Could not read recommendation inputs", status: 503 } as const;
  }

  const inputs = {
    userId,
    recoveries: recoveries.data ?? [],
    sleepRecords: sleepRecords.data ?? [],
    activities: activities.data ?? [],
    hiitHrThreshold: settings.data?.hiit_threshold_hr ?? 165,
    longSessionMinutes: settings.data?.long_session_minutes ?? 75,
  };
  // Each historical recommendation needs its own preceding 27-day baseline.
  // Only the latest 28 normalized dates are stored; earlier dates seed the baseline.
  const historicalMornings = Array.from({ length: HISTORY_DAYS + 26 }, (_, index) =>
    historicalMorning(inputs, dateDaysBefore(today, HISTORY_DAYS + 26 - index))
  );
  const metrics = normalizeDailyMetrics({ ...inputs, targetDate: now });
  const allMetrics = [...historicalMornings.map((row) => row.metrics), metrics];
  const dailyMetricsRows = allMetrics.slice(-HISTORY_DAYS);

  // Upsert the complete dashboard window.
  const { error: metricsUpsertError } = await serviceClient.from("daily_metrics").upsert(
    dailyMetricsRows,
    { onConflict: "user_id,date" }
  );

  if (metricsUpsertError) {
    console.error("[recommendation] daily_metrics upsert failed:", metricsUpsertError);
    return { error: "Failed to save daily metrics", status: 500 } as const;
  }

  const baseline = baselineBefore(allMetrics, today);
  const providerRows = (connections.data ?? []) as Pick<OAuthConnection, "provider" | "status" | "last_synced_at">[];
  const providerConnections = {
    whoop: providerRows.find((connection) => connection.provider === "whoop"),
    strava: providerRows.find((connection) => connection.provider === "strava"),
  };
  const checkInsByDate = new Map<string, MorningCheckIn>(
    (checkIns.data ?? []).map((row: MorningCheckIn) => [row.date, row])
  );
  const morningCheckIn = checkInsByDate.get(today) ?? null;
  const recommendation = buildRecommendation({
    metrics,
    baseline,
    checkIn: morningCheckIn,
    inputGaps: readinessInputGaps(metrics, providerConnections, now),
    trainingMode: settings.data?.training_mode ?? "mixed",
  });

  const decisionContext: DecisionContext = {
    plan: recommendation.plan ?? null,
    movement_note: recommendation.movement_note ?? null,
    why: recommendation.why,
    check_in_updated_at: morningCheckIn?.updated_at ?? null,
    evaluated_at: now.toISOString(),
  };
  // Save the decision and its inputs together so the dashboard sees one version.
  const { data: recRow, error: recError } = await serviceClient
    .from("recommendations")
    .upsert(
      {
        user_id: userId,
        date: today,
        readiness_bucket: recommendation.readiness_bucket,
        recommended_session: recommendation.recommended_session,
        intensity_cap: recommendation.intensity_cap,
        duration_min_low: recommendation.duration_min_low,
        duration_min_high: recommendation.duration_min_high,
        strength_allowed: recommendation.strength_allowed,
        confidence: recommendation.confidence,
        rule_version: recommendation.rule_version,
        decision_context: decisionContext,
      },
      { onConflict: "user_id,date" }
    )
    .select("id, decision_context")
    .single();

  if (recError) {
    console.error("[recommendation] Could not save recommendation:", recError);
    return { error: "Could not save recommendation", status: 500 } as const;
  }

  if (recRow?.decision_context?.evaluated_at !== decisionContext.evaluated_at) {
    return { superseded: true } as const;
  }

  // Persist the explanation for existing consumers. The dashboard renders it directly from the decision.
  const explanation = generateExplanation(recommendation);

  if (recRow) {
    const { error: explanationError } = await serviceClient.from("recommendation_explanations").upsert(
      {
        recommendation_id: recRow.id,
        plain_language_summary: explanation.summary,
        bullets_json: explanation.bullets,
        llm_used: null,
      },
      { onConflict: "recommendation_id" }
    );
    if (explanationError) {
      console.error("[recommendation] Could not save explanation:", explanationError);
      return { error: "Could not save recommendation explanation", status: 500 } as const;
    }
  }

  // Insert only missing days, never replace a recommendation actually generated
  // on that date. A successful current sync is required before reconstructing gaps.
  let backfilled = 0;
  let backfillError: string | null = null;
  if (syncFreshness(providerConnections.whoop, now) === "fresh" &&
      syncFreshness(providerConnections.strava, now) === "fresh") {
    const existingDates = new Set((existingRecommendations.data ?? []).map((row: { date: string }) => row.date));
    const candidates = historicalMornings.flatMap(({ metrics: historical, cutoff }) => {
      if (historical.date < firstHistoryDate || existingDates.has(historical.date)) return [];
      const reconstructed = historicalRecommendation(
        historical, baselineBefore(allMetrics, historical.date),
        checkInsByDate.get(historical.date) ?? null, settings.data?.training_mode ?? "mixed", cutoff
      );
      if (!reconstructed) return [];
      const { recommendation: rec, checkIn: historicalCheckIn } = reconstructed;
      const context: DecisionContext = {
        plan: rec.plan ?? null,
        movement_note: rec.movement_note ?? null,
        why: [...rec.why, "Retrospective estimate using available historical data and current settings.",
          ...(!historicalCheckIn ? ["No contemporaneous morning check-in available."] : [])],
        check_in_updated_at: historicalCheckIn?.updated_at ?? null,
        evaluated_at: now.toISOString(),
        backfilled: true,
      };
      return [{
        user_id: userId, date: historical.date,
        readiness_bucket: rec.readiness_bucket, recommended_session: rec.recommended_session,
        intensity_cap: rec.intensity_cap, duration_min_low: rec.duration_min_low,
        duration_min_high: rec.duration_min_high, strength_allowed: rec.strength_allowed,
        confidence: rec.confidence, rule_version: rec.rule_version, decision_context: context,
      }];
    });

    if (candidates.length) {
      const { data: inserted, error } = await serviceClient.from("recommendations")
        .upsert(candidates, { onConflict: "user_id,date", ignoreDuplicates: true })
        .select("id,date");
      if (error) {
        console.error("[recommendation] Historical backfill failed:", error);
        backfillError = "Historical recommendations could not be saved";
      } else {
        backfilled = inserted?.length ?? 0;
        const explanations = (inserted ?? []).flatMap((row: { id: string; date: string }) => {
          const candidate = candidates.find((item) => item.date === row.date);
          if (!candidate) return [];
          const rec: Recommendation = { ...candidate, ...candidate.decision_context };
          const explanation = generateExplanation(rec);
          return [{ recommendation_id: row.id,
            plain_language_summary: "Retrospective estimate — " + explanation.summary,
            bullets_json: [...explanation.bullets, "Calculated after the date from stored data and current settings."],
            llm_used: null }];
        });
        if (explanations.length) {
          const { error: explanationError } = await serviceClient.from("recommendation_explanations")
            .upsert(explanations, { onConflict: "recommendation_id", ignoreDuplicates: true });
          if (explanationError) console.error("[recommendation] Historical explanation save failed:", explanationError);
        }
      }
    }
  }
  return { recommendation, explanation, metrics, baseline, backfilled, backfillError };
}
