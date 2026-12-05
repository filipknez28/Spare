import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { clampMinutes } from "@/lib/time";

/** One app inside a logged day, with an optional "why so long" comment. */
export type AppEntry = {
  name: string;
  minutes: number;
  comment?: string;
};

export type DayLog = {
  spentMinutes: number;
  allowanceMinutes: number;
  /** Per-app breakdown, present only when the day was logged app by app. */
  apps?: AppEntry[];
};

type SpareState = {
  dailyAllowanceMinutes: number | null;
  logs: Record<string, DayLog>;
  setAllowance: (minutes: number) => void;
  logDay: (dateKey: string, spentMinutes: number) => void;
  logApps: (dateKey: string, apps: AppEntry[]) => void;
  clearDay: (dateKey: string) => void;
  resetAll: () => void;
};

export const useSpareStore = create<SpareState>()(
  persist(
    (set, get) => ({
      dailyAllowanceMinutes: null,
      logs: {},
      setAllowance: (minutes) => {
        set({ dailyAllowanceMinutes: clampMinutes(minutes) });
      },
      logDay: (dateKey, spentMinutes) => {
        const current = get();
        const existing = current.logs[dateKey];
        const allowance =
          existing?.allowanceMinutes ?? current.dailyAllowanceMinutes;
        if (allowance == null) return;
        set({
          logs: {
            ...current.logs,
            [dateKey]: {
              spentMinutes: clampMinutes(spentMinutes),
              allowanceMinutes: allowance,
            },
          },
        });
      },
      logApps: (dateKey, apps) => {
        const current = get();
        const existing = current.logs[dateKey];
        const allowance =
          existing?.allowanceMinutes ?? current.dailyAllowanceMinutes;
        if (allowance == null) return;
        const clean = apps
          .map((app) => ({
            name: app.name.trim().slice(0, 40),
            minutes: clampMinutes(app.minutes),
            comment: app.comment?.trim().slice(0, 200) || undefined,
          }))
          .filter((app) => app.name.length > 0);
        const total = clean.reduce((sum, app) => sum + app.minutes, 0);
        set({
          logs: {
            ...current.logs,
            [dateKey]: {
              spentMinutes: clampMinutes(total),
              allowanceMinutes: allowance,
              apps: clean.length > 0 ? clean : undefined,
            },
          },
        });
      },
      clearDay: (dateKey) => {
        const logs = { ...get().logs };
        delete logs[dateKey];
        set({ logs });
      },
      resetAll: () => set({ logs: {}, dailyAllowanceMinutes: null }),
    }),
    {
      name: "spare-ledger-v1",
      skipHydration: true,
      partialize: (state) => ({
        dailyAllowanceMinutes: state.dailyAllowanceMinutes,
        logs: state.logs,
      }),
    },
  ),
);

export function useRehydrateSpare() {
  useEffect(() => {
    void useSpareStore.persist.rehydrate();
  }, []);
}

/** Minutes actually used on a day: the app sum when apps are logged, else the total. */
export function daySpent(log: DayLog | undefined): number {
  if (!log) return 0;
  if (log.apps && log.apps.length > 0) {
    return log.apps.reduce((sum, app) => sum + app.minutes, 0);
  }
  return log.spentMinutes;
}

/** Every app name ever logged, sorted, for suggestions in the entry form. */
export function usedAppNames(logs: Record<string, DayLog>): string[] {
  const names = new Set<string>();
  for (const log of Object.values(logs)) {
    for (const app of log.apps ?? []) {
      if (app.name) names.add(app.name);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

export type WeekTotals = {
  budget: number;
  spent: number;
  net: number;
  saved: number;
  over: number;
  logged: number;
};

export function totalsForKeys(
  keys: string[],
  logs: Record<string, DayLog>,
): WeekTotals {
  let budget = 0;
  let spent = 0;
  let logged = 0;
  for (const key of keys) {
    const log = logs[key];
    if (!log) continue;
    logged += 1;
    budget += log.allowanceMinutes;
    spent += daySpent(log);
  }
  const net = budget - spent;
  return {
    budget,
    spent,
    net,
    saved: Math.max(0, net),
    over: Math.max(0, -net),
    logged,
  };
}
