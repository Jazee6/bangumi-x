import { getBangumiScheduleUrl } from "../bangumi-api";
import { normalizeSchedule } from "../schedule";
import type { AnonymousApp, AnonymousKit } from "./kit";
import { publicApiBase } from "../public-base";

export function registerScheduleRoutes(app: AnonymousApp, kit: AnonymousKit) {
  const { runtime, loadJson, jsonCache, recordDiscoveries } = kit;

  app.get("/schedule", jsonCache("schedule"), async (context) => {
    const apiBase = publicApiBase(context.req.url, context.env.SERVER_URL);
    const schedule = await loadJson(
      context,
      getBangumiScheduleUrl(context.env.BGM_API_URL),
      "BANGUMI_UPSTREAM_ERROR",
      (value) => normalizeSchedule(value, apiBase),
    );
    const fetchedAt = runtime.now();
    await recordDiscoveries(
      context,
      schedule.days.flatMap((day) =>
        day.items.map((item) => ({
          resourceType: "subject" as const,
          externalId: item.id.toString(),
          discoverySource: "daily_broadcast" as const,
          indexStatus: "pending" as const,
          indexReason: "schedule_unverified",
        })),
      ),
      fetchedAt,
    );
    return context.json({ days: schedule.days, fetchedAt: fetchedAt.toISOString() });
  });
}
