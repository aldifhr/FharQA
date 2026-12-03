const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return "—";
  return dateTime.format(new Date(ts));
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return "never";
  const diff = ts - Date.now();
  const abs = Math.abs(diff);
  if (abs < 45_000) return "just now";
  if (abs < 3_600_000)
    return relative.format(Math.round(diff / 60_000), "minute");
  if (abs < 86_400_000)
    return relative.format(Math.round(diff / 3_600_000), "hour");
  return relative.format(Math.round(diff / 86_400_000), "day");
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function plural(count: number, word: string, suffix = "s"): string {
  return `${formatNumber(count)} ${word}${count === 1 ? "" : suffix}`;
}

export const runnerBaseUrl =
  import.meta.env.VITE_RUNNER_URL?.replace(/\/$/, "") ??
  "http://127.0.0.1:4318";

export function artifactUrl(path: string | undefined | null): string | null {
  if (!path) return null;
  return `${runnerBaseUrl}/artifacts/${path.replace(/^\/+/, "")}`;
}

export function classNames(
  ...values: Array<string | false | null | undefined>
): string {
  return values.filter(Boolean).join(" ");
}
