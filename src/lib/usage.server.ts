import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";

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
 * The code parents enter. Checked SERVER-side, so usage rows only ever leave
 * the database to a caller that holds it; the browser never sees the data
 * before this comparison passes.
 */
const PARENT_PIN = "2627";

/** Replace the whole app list for one day. Called from LogSheet on save. */
export const saveAppUsage = createServerFn({ method: "POST" })
  .validator((data: { day: string; entries: ServerAppEntry[] }) => data)
  .handler(async ({ data }) => {
    const day = String(data.day).slice(0, 10);
    const sql = await getSql();
    await sql.query("DELETE FROM app_usage WHERE day = $1", [day]);
    for (const entry of data.entries) {
      const app = String(entry.app ?? "").trim().slice(0, 80);
      if (!app) continue;
      const minutes = Math.max(0, Math.round(Number(entry.minutes) || 0));
      const note = String(entry.comment ?? "").trim().slice(0, 500);
      await sql.query(
        "INSERT INTO app_usage (day, app_name, minutes, note) VALUES ($1, $2, $3, $4)",
        [day, app, minutes, note],
      );
    }
    return { ok: true as const };
  });

/** Parents' report. Wrong code -> ok:false; no rows ever leave the server. */
export const readAppUsage = createServerFn({ method: "POST" })
  .validator((data: { pin: string }) => data)
  .handler(async ({ data }): Promise<{ ok: boolean; days: ServerDayUsage[] }> => {
    if (data.pin !== PARENT_PIN) return { ok: false, days: [] };
    const sql = await getSql();
    const rows = await sql.query<{
      day: string;
      app_name: string;
      minutes: number;
      note: string;
    }>(
      "SELECT day::text AS day, app_name, minutes, note FROM app_usage ORDER BY day DESC, minutes DESC, app_name ASC",
    );
    const byDay = new Map<string, ServerDayUsage>();
    for (const row of rows) {
      let bucket = byDay.get(row.day);
      if (!bucket) {
        bucket = { day: row.day, totalMinutes: 0, apps: [] };
        byDay.set(row.day, bucket);
      }
      bucket.apps.push({
        app: row.app_name,
        minutes: row.minutes,
        comment: row.note,
      });
      bucket.totalMinutes += row.minutes;
    }
    return { ok: true, days: Array.from(byDay.values()) };
  });
