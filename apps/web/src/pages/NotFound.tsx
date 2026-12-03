import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { Button, Card } from "../components/ui";

const SUGGESTIONS = [
  { to: "/", label: "Sessions" },
  { to: "/analytics", label: "Analytics" },
  { to: "/plugins", label: "Plugins" },
  { to: "/environments", label: "Environments" },
] as const;

export function NotFound() {
  const location = useLocation();
  const router = useRouter();

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-4 py-10">
      <div className="flex items-center gap-2 text-[11px] tracking-[0.08em] uppercase text-faint">
        <span className="size-[6px] rounded-full bg-down" aria-hidden="true" />
        Error 404
      </div>

      <Card className="flex flex-col gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">
          This page doesn’t exist
        </h1>
        <p className="text-[13px] text-faint">
          No route is registered for{" "}
          <code className="rounded-md border border-line bg-soft px-1.5 py-0.5 font-mono text-xs break-all text-ink-2">
            {location.pathname}
          </code>
          . Check the URL or head back to a known section.
        </p>

        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            onClick={() => void router.navigate({ to: "/" })}
          >
            Go to Sessions
          </Button>
          <Button variant="ghost" onClick={() => router.history.back()}>
            Go back
          </Button>
        </div>

        <div className="mt-2 border-t border-line pt-3">
          <p className="mb-2 text-[11.5px] text-faint">Try one of these</p>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[11.5px] text-ink-2 hover:bg-card hover:text-ink hover:no-underline"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
