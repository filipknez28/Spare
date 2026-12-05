import { createServerFn } from "@tanstack/react-start";

/** One per-app row of a day's log. `comment` is the "why so long" note. */
export type ServerAppEntry = {
  app: string;
  minutes: number;
  comment: string;
};

export type ServerDayUsage = {
  day: string;
  totalMinutes: number;
  apps: ServerAppEntry[];
};

/**
 * The database code lives in usage.server.ts (server-only by file pattern).
 * Server-function handlers are stripped from the client bundle, so these
 * dynamic imports only ever run on the server.
 */

/** Replace the whole app list for one day. Called from LogSheet on save. */
export const saveAppUsage = createServerFn({ method: "POST" })
  .validator((data: { day: string; entries: ServerAppEntry[] }) => data)
  .handler(async ({ data }) => {
    const { saveAppUsageImpl } = await import("@/lib/usage.server");
    return saveAppUsageImpl(data);
  });

/** Parents' report. Wrong code -> ok:false; no rows ever leave the server. */
export const readAppUsage = createServerFn({ method: "POST" })
  .validator((data: { pin: string }) => data)
  .handler(async ({ data }): Promise<{ ok: boolean; days: ServerDayUsage[] }> => {
    const { readAppUsageImpl } = await import("@/lib/usage.server");
    return readAppUsageImpl(data);
  });
