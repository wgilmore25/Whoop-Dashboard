import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Zap } from "lucide-react";
import type { DailyMetrics, LoadDetails } from "@/lib/types";
import { MetricInfo } from "@/components/ui/metric-info";

interface Props {
  metrics: DailyMetrics;
  window: 3 | 7;
  details?: LoadDetails;
}

function sessionAge(days: number | null) {
  if (days == null) return "—";
  return days === 0 ? "today" : `${days}d ago`;
}

function AcwrScale({ ratio }: { ratio: number | null }) {
  const value = ratio != null && Number.isFinite(ratio) && ratio >= 0 ? ratio : null;

  return (
    <div className="mt-3 space-y-2 border-t pt-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-muted-foreground">
          ACWR <MetricInfo title="Acute-to-chronic workload ratio">Seven-day load divided by the average weekly load over the last 28 days. A value of 1.0 means those loads are equal. The gray band is a visual reference. The recommendation uses your personal load state.</MetricInfo>
        </span>
        <span className="font-semibold tabular-nums">{value == null ? "—" : value.toFixed(2)}</span>
      </div>
      <div className="relative h-2 rounded-full bg-secondary" aria-hidden="true">
        <div className="absolute inset-y-0 left-[40%] w-[25%] bg-slate-300" />
        {value != null && (
          <div className="absolute inset-y-[-2px] w-1 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `${Math.min(value / 2, 1) * 100}%` }} />
        )}
      </div>
      <div className="flex justify-between text-muted-foreground" aria-hidden="true">
        <span>0</span><span>0.8–1.3</span><span>2.0+</span>
      </div>
    </div>
  );
}

export function LoadCard({ metrics, window, details }: Props) {
  const load = window === 3 ? metrics.load_3d : metrics.load_7d;
  const loadLabel = metrics.load_method === "power_kj" || metrics.load_method === "power_estimate" ? "kJ" : "load points";
  const statusText = metrics.load_status === "unusually_high" ? "Unusually high" : metrics.load_status === "rising" ? "Rising" : metrics.load_status === "stable" ? "Stable" : "Building history";
  const statusColor = metrics.load_status === "unusually_high" ? "text-rose-600" : metrics.load_status === "rising" ? "text-amber-600" : "text-emerald-600";

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
          {window}-Day Load <MetricInfo title={`${window}-day load`}>Uses measured power-derived kJ when available; otherwise it uses an estimate. Estimates are intended for within-athlete trend tracking and are labelled as load points rather than interchangeable kJ.</MetricInfo>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-end gap-2">
          <Zap className="h-6 w-6 text-amber-400 mb-1" />
          <span className="text-3xl font-semibold tracking-tight tabular-nums text-foreground">
            {load != null ? Math.round(load) : "—"}
          </span>
          <span className="text-muted-foreground mb-1">{loadLabel}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {metrics.load_method === "power_kj" ? "Measured power-derived load" : "Estimated load — compare within the same athlete and method"}
        </p>
        {window === 3 && (
          <div className="mt-3 grid grid-cols-2 gap-3 border-t pt-3 text-xs">
            <div><p className="text-muted-foreground">Last hard session</p><p className="font-semibold text-foreground">{sessionAge(details?.last_hard_session_days ?? null)}</p></div>
            <div><p className="text-muted-foreground">Last long session</p><p className="font-semibold text-foreground">{sessionAge(details?.last_long_session_days ?? null)}</p></div>
          </div>
        )}
        {window === 7 && (
          <div className="mt-3 border-t pt-3 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Personal load state <MetricInfo title="Personal load state">Your current 7-day load is compared with your own 28-day weekly median. Rising is more than 20% above typical; unusually high is more than 40%. This is context, not an injury-risk prediction.</MetricInfo></span><span className={`font-semibold ${statusColor}`}>{statusText}</span></div>
            <p className="mt-1 text-muted-foreground">{metrics.load_7d_vs_baseline_pct != null ? `${metrics.load_7d_vs_baseline_pct >= 0 ? "+" : ""}${Math.round(metrics.load_7d_vs_baseline_pct)}% vs personal 28-day weekly median` : "Need at least 3 prior weeks for a personal comparison."}</p>
            <p className="mt-1 text-muted-foreground">Data confidence: {metrics.load_confidence ?? "insufficient"}</p>
          </div>
        )}
        {window === 7 && <AcwrScale ratio={metrics.acwr} />}
      </CardContent>
    </Card>
  );
}
