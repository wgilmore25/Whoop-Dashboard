import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { MetricInfo } from "@/components/ui/metric-info";
import { SESSION_LABELS, SESSION_COLORS, SESSION_TEXT_COLORS, READINESS_LABELS, READINESS_COLORS, READINESS_TEXT_COLORS } from "@/lib/utils";
import { MOVEMENT_LABELS } from "@/lib/training-movements";
import type { Recommendation } from "@/lib/types";

interface Props {
  recommendation: Recommendation;
}

export function RecommendationCard({ recommendation: rec }: Props) {
  const sessionLabel = SESSION_LABELS[rec.recommended_session];
  const sessionColor = SESSION_COLORS[rec.recommended_session];
  const readinessLabel = READINESS_LABELS[rec.readiness_bucket];
  const readinessColor = READINESS_COLORS[rec.readiness_bucket];
  const plan = rec.plan;
  const actionLabel = plan ? { keep: "Keep", modify: "Modify", move: "Move to another day" }[plan.action] : null;
  const dataConfidence = rec.confidence >= 0.75 ? "high" : rec.confidence >= 0.5 ? "moderate" : "low";

  return (
    <Card className="border-l-4" style={{ borderLeftColor: sessionColor }}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
            Today&apos;s Recommendation <MetricInfo title="Today’s recommendation">Combines systemic readiness (recovery, HRV, resting HR, sleep and check-in), training-load tolerance, and data quality. Illness or pain can override wearable signals. This is training guidance, not medical or injury-risk advice.</MetricInfo>
          </CardTitle>
          <span className="text-xs text-muted-foreground">
            {rec.rule_version} · {dataConfidence} data confidence
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3">
          <span
            className="text-2xl font-semibold tracking-tight"
            style={{ color: SESSION_TEXT_COLORS[rec.recommended_session] }}
          >
            {actionLabel ?? sessionLabel}
          </span>
          <Badge
            style={{
              backgroundColor: `${readinessColor}20`,
              color: READINESS_TEXT_COLORS[rec.readiness_bucket],
            }}
          >
            {readinessLabel} systemic readiness
          </Badge>
        </div>

        {plan && (
          <div className="space-y-1 text-sm">
            <p>
              Planned <strong>{SESSION_LABELS[plan.planned_session]}</strong>
              {plan.planned_movement && <> · {MOVEMENT_LABELS[plan.planned_movement]}</>}
            </p>
            <p>{plan.reason}</p>
            {plan.action !== "keep" && <p>Today’s alternative <strong>{sessionLabel}</strong></p>}
          </div>
        )}

        {rec.movement_note && <p className="text-sm text-muted-foreground">{rec.movement_note}</p>}

        <div className="flex flex-wrap gap-3 pt-1">
          {rec.duration_min_low != null && rec.duration_min_high != null && (
            <div className="text-center p-2 rounded-lg bg-secondary min-w-24">
              <p className="text-xs text-muted-foreground">Duration</p>
              <p className="font-semibold text-sm">
                {rec.duration_min_low}–{rec.duration_min_high} min
              </p>
            </div>
          )}
          {rec.intensity_cap && (
            <div className="text-center p-2 rounded-lg bg-secondary min-w-24">
              <p className="text-xs text-muted-foreground">Intensity cap</p>
              <p className="font-semibold text-sm capitalize">
                {rec.intensity_cap}
              </p>
            </div>
          )}
          {!plan && rec.recommended_session !== "off" && (
            <div className="text-center p-2 rounded-lg bg-secondary min-w-24">
              <p className="text-xs text-muted-foreground">Strength</p>
              <p className="font-semibold text-sm">
                {rec.strength_allowed ? "✓ OK" : "✗ Limit"}
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
