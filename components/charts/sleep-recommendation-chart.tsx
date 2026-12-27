"use client";

import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricInfo } from "@/components/ui/metric-info";
import { SESSION_COLORS, SESSION_LABELS } from "@/lib/utils";
import type { TrendPoint, SessionCategory } from "@/lib/types";

interface Props {
  data: TrendPoint[];
}

export function SleepRecommendationChart({ data }: Props) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Sleep vs Recommendation (14 days) <MetricInfo title="Sleep versus recommendation chart">Bars show measured sleep duration and recommendation category. The line is the prior 14-night exponentially weighted baseline (minimum five nights), excluding the current night. Dashed outlines indicate retrospective recommendations.</MetricInfo>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis
              dataKey="date"
              tickFormatter={(v) =>
                new Date(v).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric", timeZone: "UTC",
                })
              }
              tick={{ fontSize: 11 }}
              interval="preserveStartEnd"
            />
            <YAxis
              yAxisId="sleep"
              domain={[0, (max: number) => Math.max(10, Math.ceil(max))]}
              tick={{ fontSize: 11 }}
              label={{ value: "hrs", angle: -90, position: "insideLeft", fontSize: 10 }}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                return (
                  <div className="bg-white border border-border rounded-lg p-3 shadow text-xs space-y-1">
                    <p className="font-medium">
                      {new Date(label).toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric", timeZone: "UTC",
                      })}
                    </p>
                    {payload.map((p: any, index: number) => (
                      <p key={`${p.dataKey}-${p.name}-${index}`} style={{ color: p.color ?? p.fill }}>
                        {p.name}: {typeof p.value === "number" ? `${p.value.toFixed(1)} hrs` : "—"}
                      </p>
                    ))}
                    {(() => {
                      const point = data.find((entry) => entry.date === label);
                      return <p className="text-muted-foreground">Recommendation: {point?.recommended_session ? SESSION_LABELS[point.recommended_session] : "None"}{point?.recommendation_backfilled ? " (backfilled)" : ""}</p>;
                    })()}
                  </div>
                );
              }}
            />
            <Bar yAxisId="sleep" dataKey="sleep_hours" name="Sleep" radius={[4, 4, 0, 0]}>
              {data.map((entry, index) => (
                <Cell
                  key={index}
                  fill={
                    entry.recommended_session
                      ? SESSION_COLORS[entry.recommended_session as SessionCategory]
                      : "#e2e8f0"
                  }
                  fillOpacity={entry.recommendation_backfilled ? 0.55 : 0.85}
                  stroke={entry.recommendation_backfilled ? SESSION_COLORS[entry.recommended_session as SessionCategory] : undefined}
                  strokeDasharray={entry.recommendation_backfilled ? "3 2" : undefined}
                />
              ))}
            </Bar>
            <Line
              yAxisId="sleep"
              type="linear"
              dataKey="sleep_baseline_hours"
              name="14-day sleep baseline"
              stroke="#6366f1"
              strokeWidth={2}
              dot={false}
              connectNulls={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><span className="h-0.5 w-5 bg-indigo-500" />14-day sleep baseline</span>
          {(Object.keys(SESSION_COLORS) as SessionCategory[]).map((category) => (
            <span key={category} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: SESSION_COLORS[category] }} />{SESSION_LABELS[category]}</span>
          ))}
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />No recommendation</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-dashed border-slate-500" />Backfilled</span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Bars = hours asleep. The baseline uses the prior 14 days, excluding that night.</p>
      </CardContent>
    </Card>
  );
}
