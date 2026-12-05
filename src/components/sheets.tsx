import { format } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { Sheet, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  daySpent,
  usedAppNames,
  useSpareStore,
  type AppEntry,
} from "@/lib/store";
import { saveAppUsage } from "@/lib/usage.server";
import { clampMinutes, formatDuration, parseDateKey } from "@/lib/time";

const APP_INPUT_CLASS =
  "h-10 w-full rounded-xl bg-background px-3 text-sm text-foreground shadow-border outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40";

type LogSheetProps = {
  dateKey: string | null;
  onClose: () => void;
};

export function LogSheet({ dateKey, onClose }: LogSheetProps) {
  const logs = useSpareStore((s) => s.logs);
  const allowance = useSpareStore((s) => s.dailyAllowanceMinutes);
  const logDay = useSpareStore((s) => s.logDay);
  const logApps = useSpareStore((s) => s.logApps);
  const clearDay = useSpareStore((s) => s.clearDay);

  const existing = dateKey ? logs[dateKey] : undefined;
  const [spent, setSpent] = useState(existing?.spentMinutes ?? 0);
  const [apps, setApps] = useState<AppEntry[]>([]);

  useEffect(() => {
    setSpent(existing?.spentMinutes ?? 0);
    setApps(existing?.apps ? existing.apps.map((app) => ({ ...app })) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateKey, existing?.spentMinutes, existing?.apps]);

  const open = dateKey != null;
  const date = dateKey ? parseDateKey(dateKey) : new Date();
  const budget = existing?.allowanceMinutes ?? allowance ?? 0;

  const knownNames = useMemo(() => usedAppNames(logs), [logs]);
  const appsTotal = useMemo(
    () =>
      apps.reduce(
        (sum, app) => sum + (app.name.trim() ? clampMinutes(app.minutes) : 0),
        0,
      ),
    [apps],
  );
  const byApp = apps.some((app) => app.name.trim().length > 0);

  const updateApp = (index: number, patch: Partial<AppEntry>) => {
    setApps((current) =>
      current.map((app, i) => (i === index ? { ...app, ...patch } : app)),
    );
  };

  const save = () => {
    if (!dateKey) return;
    if (byApp) {
      logApps(dateKey, apps);
      toast("Logged", {
        description: `${formatDuration(appsTotal)} on ${format(date, "EEEE d MMM")}, across ${apps.filter((a) => a.name.trim()).length} apps`,
      });
    } else {
      logDay(dateKey, spent);
      toast("Logged", {
        description: `${formatDuration(spent)} on ${format(date, "EEEE d MMM")}`,
      });
    }
    // Sync the per-app rows to the database so the parents' web view sees
    // them from any device, not just this one.
    void saveAppUsage({
      data: {
        day: dateKey,
        entries: byApp
          ? apps.map((app) => ({
              app: app.name,
              minutes: app.minutes,
              comment: app.comment ?? "",
            }))
          : [],
      },
    }).catch(() => {
      toast.error("Couldn't sync to the web", {
        description: "The day is saved on this device; the parent view may lag behind.",
      });
    });
    onClose();
  };

  const remove = () => {
    if (!dateKey) return;
    clearDay(dateKey);
    void saveAppUsage({ data: { day: dateKey, entries: [] } }).catch(
      () => undefined,
    );
    toast("Cleared", { description: format(date, "EEEE d MMM") });
    onClose();
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <div className="flex flex-col gap-6 overflow-y-auto px-5 pb-6 pt-4">
        <header className="flex flex-col gap-1">
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Screen time
          </p>
          <SheetTitle className="font-display text-3xl font-medium tracking-tight">
            {format(date, "EEEE, d MMM")}
          </SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">
            Daily budget {formatDuration(budget)}. App time only — the home
            screen isn't counted, so this can be less than Settings shows.
          </SheetDescription>
        </header>

        {byApp ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
              Total from apps
            </p>
            <div className="flex items-baseline justify-between rounded-xl bg-background/60 p-4 shadow-border">
              <span className="font-display text-3xl font-medium tracking-tight tabular-nums">
                {formatDuration(appsTotal)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setApps([])}
              >
                Log one total instead
              </Button>
            </div>
          </div>
        ) : (
          <TimeField value={spent} onChange={setSpent} presets="spent" />
        )}

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
              App by app
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setApps((current) => [...current, { name: "", minutes: 0 }])
              }
            >
              <Plus />
              Add app
            </Button>
          </div>

          {apps.length === 0 && !byApp ? (
            <p className="text-sm text-muted-foreground">
              Optional. Add each app with its minutes and a note on why the time
              went there — the day total then comes from the apps alone.
            </p>
          ) : null}

          <datalist id="spare-app-names">
            {knownNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          <div className="flex flex-col gap-2">
            {apps.map((app, index) => (
              <div
                key={index}
                className="flex flex-col gap-2 rounded-xl bg-background/60 p-3 shadow-border"
              >
                <div className="flex items-center gap-2">
                  <input
                    value={app.name}
                    onChange={(event) =>
                      updateApp(index, { name: event.target.value })
                    }
                    list="spare-app-names"
                    placeholder="App, e.g. Roblox"
                    className={APP_INPUT_CLASS}
                  />
                  <input
                    value={app.minutes ? String(app.minutes) : ""}
                    onChange={(event) =>
                      updateApp(index, {
                        minutes: clampMinutes(Number(event.target.value) || 0),
                      })
                    }
                    inputMode="numeric"
                    type="number"
                    min={0}
                    max={1439}
                    aria-label={`${app.name || "App"} minutes`}
                    placeholder="min"
                    className="h-10 w-20 shrink-0 rounded-xl bg-background px-3 text-right text-sm tabular-nums text-foreground shadow-border outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${app.name || "app"}`}
                    onClick={() =>
                      setApps((current) => current.filter((_, i) => i !== index))
                    }
                    className="grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-rust"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <input
                  value={app.comment ?? ""}
                  onChange={(event) =>
                    updateApp(index, { comment: event.target.value })
                  }
                  placeholder="Comment: why so much time? (optional)"
                  className={APP_INPUT_CLASS}
                />
              </div>
            ))}
          </div>

          {!byApp ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setApps((current) => [...current, { name: "", minutes: 0 }])}
            >
              Enter app by app instead
            </Button>
          ) : null}
        </section>

        <div className="flex flex-col gap-2">
          <Button type="button" size="lg" className="w-full" onClick={save}>
            {existing ? "Update log" : "Save log"}
          </Button>
          {existing ? (
            <Button type="button" variant="ghost" className="w-full" onClick={remove}>
              Remove this day
            </Button>
          ) : (
            <Button type="button" variant="ghost" className="w-full" onClick={onClose}>
              Cancel
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

type BudgetSheetProps = {
  open: boolean;
  onClose: () => void;
};

export function BudgetSheet({ open, onClose }: BudgetSheetProps) {
  const allowance = useSpareStore((s) => s.dailyAllowanceMinutes) ?? 120;
  const setAllowance = useSpareStore((s) => s.setAllowance);
  const resetAll = useSpareStore((s) => s.resetAll);
  const [value, setValue] = useState(allowance);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (open) {
      setValue(useSpareStore.getState().dailyAllowanceMinutes ?? 120);
      setConfirmReset(false);
    }
  }, [open]);

  const save = () => {
    setAllowance(value);
    toast("Budget updated", {
      description: `${formatDuration(value)} each day. Existing logs keep their original budget.`,
    });
    onClose();
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <div className="flex flex-col gap-6 overflow-y-auto px-5 pb-6 pt-4">
        <header className="flex flex-col gap-1">
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Settings
          </p>
          <SheetTitle className="font-display text-3xl font-medium tracking-tight">
            Daily budget
          </SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">
            Applied when you log a new day. Already-logged days stay as they were.
          </SheetDescription>
        </header>
        <TimeField value={value} onChange={setValue} presets="budget" />
        <div className="flex flex-col gap-2">
          <Button type="button" size="lg" className="w-full" onClick={save}>
            Save budget
          </Button>
          <Button
            type="button"
            variant={confirmReset ? "destructive" : "ghost"}
            className="w-full"
            onClick={() => {
              if (!confirmReset) {
                setConfirmReset(true);
                return;
              }
              resetAll();
              toast("Ledger cleared");
              onClose();
            }}
          >
            {confirmReset ? "Confirm reset" : "Reset all data"}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function Onboarding({ onDone }: { onDone: () => void }) {
  const setAllowance = useSpareStore((s) => s.setAllowance);
  const [value, setValue] = useState(120);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-8 pt-[calc(2rem+env(safe-area-inset-top))] sm:px-8 sm:pb-12 sm:pt-[calc(3rem+env(safe-area-inset-top))] lg:justify-center">
      <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-20">
        <div className="spare-rise max-w-md">
          <p className="font-display italic text-3xl tracking-tight">Spare</p>
          <p className="mt-6 text-pretty text-lg leading-relaxed text-muted-foreground">
            A weekly ledger for the hours you keep. Set a daily screen budget, log
            what you actually used, and watch the remainder add up.
          </p>
        </div>
        <div className="spare-rise spare-rise-3 flex flex-col gap-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
              Daily screen budget
            </p>
            <h1 className="mt-2 font-display text-3xl font-medium tracking-tight">
              How much is enough?
            </h1>
          </div>
          <TimeField value={value} onChange={setValue} presets="budget" />
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => {
              setAllowance(value);
              onDone();
            }}
          >
            Start tracking
          </Button>
        </div>
      </div>
    </main>
  );
}
