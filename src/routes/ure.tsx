import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { Share2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Toaster, toast } from "sonner";
import { Keypad, PinDots } from "@/components/keypad";
import {
  daySpent,
  useRehydrateSpare,
  useSpareStore,
  type AppEntry,
  type DayLog,
} from "@/lib/store";
import { readAppUsage } from "@/lib/usage.server";
import { formatDuration, parseDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/ure")({ component: UrePage });

/** The code parents enter to open the read-only usage view. */
const PARENT_CODE = "2627";
/** How many recent logged days a share link carries. */
const SHARE_MAX_DAYS = 90;

type ParentDay = {
  dateKey: string;
  totalMinutes: number;
  apps: AppEntry[];
};

function collectDays(logs: Record<string, DayLog>): ParentDay[] {
  return Object.entries(logs)
    .map(([dateKey, log]) => ({
      dateKey,
      totalMinutes: daySpent(log),
      apps: log.apps ?? [],
    }))
    .filter((day) => day.totalMinutes > 0 || day.apps.length > 0)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
    .slice(0, SHARE_MAX_DAYS);
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Share links carry only usage and comments — never budgets or spared time. */
function encodeShare(days: ParentDay[]): string {
  const payload = days.map((day) => ({
    d: day.dateKey,
    m: day.totalMinutes,
    a: day.apps.map((app) =>
      app.comment
        ? [app.name, app.minutes, app.comment]
        : [app.name, app.minutes],
    ),
  }));
  return toBase64Url(JSON.stringify(payload));
}

function decodeShare(): ParentDay[] | null {
  if (typeof window === "undefined") return null;
  const match = window.location.hash.match(/#p=([A-Za-z0-9_-]+)/);
  if (!match) return null;
  try {
    type ShareApp = [string, number] | [string, number, string];
    const raw = JSON.parse(fromBase64Url(match[1])) as {
      d: string;
      m: number;
      a?: ShareApp[];
    }[];
    if (!Array.isArray(raw)) return null;
    return raw
      .map((entry) => ({
        dateKey: String(entry.d ?? ""),
        totalMinutes: Number(entry.m) || 0,
        apps: (entry.a ?? [])
          .filter((app) => typeof app[0] === "string" && app[0].length > 0)
          .map((app) => ({
            name: String(app[0]),
            minutes: Number(app[1]) || 0,
            comment: app.length > 2 && typeof app[2] === "string" ? app[2] : undefined,
          })),
      }))
      .filter((day) => day.dateKey.length > 0);
  } catch {
    return null;
  }
}

function UrePage() {
  useRehydrateSpare();
  const logs = useSpareStore((s) => s.logs);

  const [mounted, setMounted] = useState(false);
  const [sharedDays, setSharedDays] = useState<ParentDay[] | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [digits, setDigits] = useState("");
  const [wrong, setWrong] = useState(false);
  const [shake, setShake] = useState(0);
  /** Days fetched from the database after the code check (parents' devices). */
  const [serverDays, setServerDays] = useState<ParentDay[] | null>(null);

  useEffect(() => {
    setMounted(true);
    setSharedDays(decodeShare());
  }, []);

  const days = useMemo(() => {
    if (sharedDays && Object.keys(logs).length === 0) return sharedDays;
    const local = collectDays(logs);
    if (!serverDays) return local;
    // Server rows as the base so parents see the data on any device; the
    // device's own log wins per day when both know a date (it is fresher).
    const merged = new Map<string, ParentDay>();
    for (const day of serverDays) merged.set(day.dateKey, day);
    for (const day of local) merged.set(day.dateKey, day);
    return [...merged.values()].sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey),
    );
  }, [logs, sharedDays, serverDays]);

  const push = (key: string) => {
    if (key === "delete") {
      setWrong(false);
      setDigits((current) => current.slice(0, -1));
      return;
    }
    if (!key || digits.length >= PARENT_CODE.length || wrong) return;
    const next = digits + key;
    setDigits(next);
    setWrong(false);
    if (next.length === PARENT_CODE.length) {
      if (next === PARENT_CODE) {
        setUnlocked(true);
        // The code is also checked server-side; only with the right one do
        // usage rows leave the database.
        void readAppUsage({ data: { pin: next } })
          .then((res) => {
            if (!res.ok) return;
            setServerDays(
              res.days.map((day) => ({
                dateKey: day.day,
                totalMinutes: day.totalMinutes,
                apps: day.apps.map((app) => ({
                  name: app.app,
                  minutes: app.minutes,
                  comment: app.comment || undefined,
                })),
              })),
            );
          })
          .catch(() => undefined);
        return;
      }
      setWrong(true);
      setShake((n) => n + 1);
      window.setTimeout(() => {
        setDigits("");
        setWrong(false);
      }, 520);
    }
  };

  useEffect(() => {
    if (unlocked || !mounted) return;
    const onKey = (event: KeyboardEvent) => {
      if (/^[0-9]$/.test(event.key)) push(event.key);
      else if (event.key === "Backspace") push("delete");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, mounted, digits, wrong]);

  if (!mounted) return null;

  if (!unlocked) {
    return (
      <main className="relative mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center justify-between px-6 pb-10 pt-[calc(3.5rem+env(safe-area-inset-top))]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(120%_80%_at_50%_0%,color-mix(in_oklab,var(--color-sage)_14%,transparent),transparent)]"
        />
        <div className="relative flex w-full flex-col items-center pt-4">
          <p className="font-display italic text-4xl tracking-tight">Spare</p>
          <p className="mt-6 text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Poglej ure
          </p>
          <div className="mt-6">
            <PinDots
              length={PARENT_CODE.length}
              filled={digits.length}
              wrong={wrong}
              shakeKey={shake}
            />
          </div>
          <p
            className={cn(
              "mt-4 h-5 text-sm text-rust transition-opacity duration-150",
              wrong ? "opacity-100" : "opacity-0",
            )}
          >
            Napačna koda
          </p>
        </div>
        <div className="relative flex w-full flex-col items-center gap-5">
          <Keypad onPress={push} />
          <Link
            to="/"
            className="text-xs text-muted-foreground underline-offset-4 transition-colors hover:underline"
          >
            Nazaj
          </Link>
        </div>
      </main>
    );
  }

  const share = async () => {
    const url = `${window.location.origin}/ure#p=${encodeShare(days)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("Povezava je kopirana", {
        description: "Pošlji jo staršem. Pokaže samo porabo in komentarje.",
      });
    } catch {
      toast("Kopiraj povezavo ročno", { description: url });
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-16 pt-[calc(2rem+env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-3">
        <Link
          to="/"
          className="text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          &larr; Nazaj
        </Link>
        <p className="font-display italic text-3xl tracking-tight">Spare</p>
        <button
          type="button"
          aria-label="Deli povezavo s porabo"
          onClick={() => void share()}
          className="grid size-10 place-items-center rounded-full bg-card shadow-border transition-colors hover:bg-accent"
        >
          <Share2 className="size-4 text-muted-foreground" />
        </button>
      </header>

      <div className="mt-6 flex flex-col gap-1">
        <h1 className="font-display text-3xl font-medium tracking-tight">
          Poraba
        </h1>
        <p className="text-sm text-muted-foreground">
          Samo porabljen čas in komentarji. Ni budžeta, ni prihranjenega časa.
        </p>
      </div>

      {days.length === 0 ? (
        <p className="mt-10 text-sm text-muted-foreground">
          Ni še zabeleženih dni.
        </p>
      ) : (
        <div className="mt-6 flex flex-col gap-3">
          {days.map((day) => {
            const date = parseDateKey(day.dateKey);
            return (
              <section
                key={day.dateKey}
                className="rounded-2xl bg-card p-4 text-card-foreground shadow-border"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-medium">
                    {format(date, "EEEE, d MMM")}
                  </p>
                  <p className="text-sm font-medium tabular-nums text-muted-foreground">
                    {formatDuration(day.totalMinutes)}
                  </p>
                </div>
                {day.apps.length > 0 ? (
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {day.apps.map((app, index) => (
                      <li key={index}>
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span>{app.name}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {formatDuration(app.minutes)}
                          </span>
                        </div>
                        {app.comment ? (
                          <p className="text-xs italic leading-snug text-muted-foreground">
                            {app.comment}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-subtle">
                    Brez razčlenitve po appih
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}

      <p className="mt-8 text-xs leading-relaxed text-subtle">
        Poraba šteje samo čas v appih, brez domačega zaslona, zato se lahko
        razlikuje od porabe v Nastavitvah &rarr; Screen Time.
      </p>

      <Toaster
        position="bottom-center"
        toastOptions={{
          classNames: {
            toast: "bg-card text-foreground shadow-lift border-0 font-sans",
            title: "text-foreground",
            description: "text-muted-foreground",
          },
        }}
      />
    </main>
  );
}
