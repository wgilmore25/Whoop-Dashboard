"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, RefreshCw } from "lucide-react";
import type { OAuthConnection } from "@/lib/types";
import { syncFreshness, type SyncFreshness } from "@/lib/sync/freshness";
import { Button } from "@/components/ui/button";

interface Props {
  connections: { whoop: OAuthConnection; strava: OAuthConnection };
  now: string;
  snapshot?: {
    metricsDate: string;
    sourceDates: { recovery: string | null; sleep: string | null; activity: string | null };
  };
}

const statusLabels: Record<SyncFreshness, string> = {
  fresh: "Current",
  stale: "Stale",
  missing: "Awaiting first sync",
  disconnected: "Disconnected",
  token_expired: "Reconnect needed",
  sync_error: "Last sync failed",
};

const syncTimeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
});

function sourceDate(timestamp: string | null) {
  if (!timestamp) return "No recent record";
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(date)
    : "No recent record";
}

function ProviderStatus({ connection, name, now }: { connection: OAuthConnection; name: string; now: Date }) {
  const timestamp = connection.last_synced_at;
  const lastSuccess = timestamp ? new Date(timestamp) : null;
  const status = syncFreshness(connection, now);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-foreground">{name}</span>
        <span className={status === "fresh" ? "text-emerald-700" : "text-amber-800"}>
          {statusLabels[status]}
        </span>
      </div>
      {timestamp && lastSuccess && Number.isFinite(lastSuccess.getTime()) && (
        <p className="text-muted-foreground">Last sync <time dateTime={timestamp}>{syncTimeFormat.format(lastSuccess)}</time></p>
      )}
    </div>
  );
}

export function SyncStatus({ connections, now, snapshot }: Props) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const date = new Date(now);
  const current = Object.values(connections).every((connection) => syncFreshness(connection, date) === "fresh");

  async function syncAll() {
    setSyncing(true);
    setMessage(null);
    try {
      const response = await fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const result = await response.json();
      setMessage(result.message ?? (response.ok ? "Sync complete" : "Sync failed"));
      if (response.ok) router.refresh();
    } catch {
      setMessage("Sync could not be reached. Please try again.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="relative w-full min-w-0 sm:w-auto sm:max-w-sm">
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        <details className="group">
          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${current ? "bg-emerald-500" : "bg-amber-500"}`} />
            <span className={current ? "text-emerald-700" : "text-amber-800"}>
              {current ? "Sources synced" : "Sync needs attention"}
            </span>
            <span className="sr-only"> — live connection details</span>
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="absolute right-0 top-full z-20 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border bg-card p-4 text-xs shadow-panel">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Live data connections</h2>
            <div className="space-y-3">
              <ProviderStatus connection={connections.whoop} name="WHOOP" now={date} />
              <ProviderStatus connection={connections.strava} name="Strava" now={date} />
            </div>
            {snapshot && (
              <div className="mt-3 space-y-1.5 border-t pt-3 text-muted-foreground">
                <p className="font-medium text-foreground">Metrics for {snapshot.metricsDate} (UTC)</p>
                <p>Latest records (UTC)</p>
                <dl className="space-y-1">
                  {[
                    ["WHOOP recovery", snapshot.sourceDates.recovery],
                    ["WHOOP sleep", snapshot.sourceDates.sleep],
                    ["Strava activity", snapshot.sourceDates.activity],
                  ].map(([label, timestamp]) => (
                    <div key={label} className="flex justify-between gap-2">
                      <dt>{label}</dt>
                      <dd>{sourceDate(timestamp)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
        </details>
        <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs" onClick={syncAll} disabled={syncing}>
          {syncing ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
          {syncing ? "Syncing…" : "Sync"}
        </Button>
      </div>
      {message && <p role="status" className="mt-1.5 text-xs text-muted-foreground sm:text-right">{message}</p>}
    </div>
  );
}
