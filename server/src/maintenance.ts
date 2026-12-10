import {
  isIndexableSubject,
  RANKINGS_MIN_YEAR,
  RANKINGS_PAGE_SIZE,
  SEASON_VALUES,
  getCurrentSeason,
  getCurrentYear,
} from "share";
import type { DirectoryDiscoverySource, DirectoryResourceType, Season } from "share";

import type { DirectoryEntry, DirectoryRepository, SeedSubjectCursor } from "./directory";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const ENTITY_TTL_MS = 7 * DAY_MS;
const HISTORICAL_RANKING_TTL_MS = 30 * DAY_MS;
const LEASE_KEY = "request-maintenance:lease";

/**
 * Each sampled run spends at most one in-process request so it fits the 10 ms CPU budget of the
 * request it rides on; runs come four times as often as the former hourly ones (ADR 0019).
 */
export const MAINTENANCE_INTERVAL_MS = 15 * 60 * 1000;
export const REQUEST_MAINTENANCE_SAMPLE_RATE = 0.04;
export const MAINTENANCE_HEADER = "X-Bangumi-Maintenance";
export const REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS = 4;
const SEED_SOURCES = [
  "daily_broadcast",
  "annual_popular",
  "rankings",
] as const satisfies readonly DirectoryDiscoverySource[];

const ENTITY_RESOURCE_TYPES = [
  "subject",
  "character",
  "person",
] as const satisfies readonly DirectoryResourceType[];

export interface RequestMaintenanceRuntime {
  directory: DirectoryRepository;
  now: Date;
  request(path: string): Promise<Response>;
  purgeExpiredRecords?: () => Promise<void>;
}

export interface RequestMaintenanceResult {
  acquired: boolean;
  requests: number;
  refreshedEntities: number;
  historicalQuarters: number;
  seededSubjects: number;
}

/** Maintenance subrequests are dispatched in-process, so they never carry Cloudflare's CF-Ray. */
export function isMaintenanceRequest(header: (name: string) => string | undefined) {
  return header(MAINTENANCE_HEADER) === "1" && !header("CF-Ray");
}

function isDue(updatedAt: Date | undefined, now: Date, ttl: number) {
  return !updatedAt || updatedAt.getTime() <= now.getTime() - ttl;
}

function rankingPath(year: number, season: Season) {
  return `/rankings?year=${year}&season=${season}&page=1&pageSize=${RANKINGS_PAGE_SIZE}`;
}

function previousQuarter(year: number, season: Season): { year: number; season: Season } {
  const index = SEASON_VALUES.indexOf(season);
  return index === 0
    ? { year: year - 1, season: "autumn" }
    : { year, season: SEASON_VALUES[index - 1]! };
}

function parseQuarter(value: string | undefined): { year: number; season: Season } | null {
  if (!value) return null;
  const [yearValue, seasonValue] = value.split("/");
  const year = Number(yearValue);
  return Number.isInteger(year) && SEASON_VALUES.includes(seasonValue as Season)
    ? { year, season: seasonValue as Season }
    : null;
}

function entityPath(entry: DirectoryEntry) {
  switch (entry.resourceType) {
    case "subject":
      return `/subjects/${entry.externalId}`;
    case "character":
      return `/characters/${entry.externalId}`;
    case "person":
      return `/persons/${entry.externalId}`;
    default:
      return null;
  }
}

function seedCursorKey(source: DirectoryDiscoverySource) {
  return `relations:seed-cursor:${source}`;
}

type SeedStep = "verify" | "characters" | "persons";

/** The step a seed subject resumes at, since its two or three requests span separate runs. */
function seedStepKey(source: DirectoryDiscoverySource) {
  return `relations:seed-step:${source}`;
}

function parseSeedStep(value: string | undefined): { externalId: string; step: SeedStep } | null {
  const [externalId, step] = value?.split("/") ?? [];
  return externalId && (step === "characters" || step === "persons") ? { externalId, step } : null;
}

type Lane = "seed" | "backfill" | "refresh";

/**
 * Lanes take turns going first by 15-minute slot, so seeding leads half the runs and backfill and
 * refresh one quarter each; a lane with nothing to do passes the run to the next one.
 */
const LANE_ROTATION: readonly Lane[] = ["seed", "backfill", "seed", "refresh"];

export function maintenanceSlot(now: Date) {
  return Math.floor(now.getTime() / MAINTENANCE_INTERVAL_MS);
}

function laneOrder(slot: number): Lane[] {
  const start = slot % LANE_ROTATION.length;
  const rotated = [...LANE_ROTATION.slice(start), ...LANE_ROTATION.slice(0, start)];
  return [...new Set(rotated)];
}

function formatSeedCursor(cursor: SeedSubjectCursor) {
  return `${cursor.firstDiscoveredAt.getTime()}/${cursor.externalId}`;
}

function parseSeedCursor(value: string | undefined): SeedSubjectCursor | null {
  if (!value) return null;
  const [time, externalId] = value.split("/");
  const firstDiscoveredAt = new Date(Number(time));
  return externalId && Number.isFinite(firstDiscoveredAt.getTime())
    ? { firstDiscoveredAt, externalId }
    : null;
}

async function findRanking(
  directory: DirectoryRepository,
  externalId: string,
): Promise<DirectoryEntry | undefined> {
  return (await directory.getEntry("ranking", externalId)) ?? undefined;
}

export async function runRequestMaintenance({
  directory,
  now,
  request,
  purgeExpiredRecords,
}: RequestMaintenanceRuntime): Promise<RequestMaintenanceResult> {
  const result: RequestMaintenanceResult = {
    acquired: await directory.acquireSyncLease(
      LEASE_KEY,
      "running",
      now,
      new Date(now.getTime() - MAINTENANCE_INTERVAL_MS),
    ),
    requests: 0,
    refreshedEntities: 0,
    historicalQuarters: 0,
    seededSubjects: 0,
  };
  if (!result.acquired) return result;

  const slot = maintenanceSlot(now);
  // The purge sends no upstream request, so it keeps its former hourly cadence.
  if (slot % LANE_ROTATION.length === 0) {
    try {
      await purgeExpiredRecords?.();
    } catch (error) {
      console.error("Expired record purge failed", error);
    }
  }

  async function run(path: string) {
    result.requests += 1;
    try {
      return await request(path);
    } catch {
      return new Response(null, { status: 502 });
    }
  }

  // Seeding keeps one cursor per source in first-discovery order, so subjects joining later (a new
  // season's daily broadcast) always sort after it. A pending subject is verified first, since its
  // batch shares one discovery time and the cursor must not pass it unverified. A failed step is
  // retried next run; a subject gone upstream or not indexable is skipped. See ADR 0015 and 0019.
  async function seed(): Promise<boolean> {
    for (const source of SEED_SOURCES) {
      const cursorKey = seedCursorKey(source);
      const [subject] = await directory.listSeedSubjects({
        discoverySource: source,
        after: parseSeedCursor((await directory.getSyncState(cursorKey))?.value),
        limit: 1,
      });
      if (!subject) continue;

      const id = subject.externalId;
      const stepKey = seedStepKey(source);
      const saved = parseSeedStep((await directory.getSyncState(stepKey))?.value);
      const step: SeedStep =
        saved?.externalId === id
          ? saved.step
          : subject.indexStatus === "pending"
            ? "verify"
            : "characters";
      const settle = () => directory.setSyncState(cursorKey, formatSeedCursor(subject), now);
      const resumeAt = (next: SeedStep) => directory.setSyncState(stepKey, `${id}/${next}`, now);

      if (step === "verify") {
        const response = await run(`/subjects/${id}`);
        if (response.status === 404) await settle();
        if (!response.ok) return true;
        // Read the decision from the response: the directory write it triggers is deferred.
        const detail = (await response.json().catch(() => null)) as {
          title?: string;
          nsfw?: boolean;
        } | null;
        if (!detail || typeof detail.nsfw !== "boolean") return true;
        if (isIndexableSubject({ nsfw: detail.nsfw, title: detail.title })) {
          await resumeAt("characters");
        } else {
          await settle();
        }
        return true;
      }

      const response = await run(`/subjects/${id}/${step}`);
      if (response.ok || response.status === 404) {
        if (step === "characters") {
          await resumeAt("persons");
        } else {
          await settle();
          result.seededSubjects = 1;
        }
      }
      return true;
    }
    return false;
  }

  // A quarter needs all of its months; a failed one keeps the cursor and the months fetched so far
  // stay cached for the next try. A quarter that is still fresh only moves the cursor.
  async function backfill(): Promise<boolean> {
    const current = { year: getCurrentYear(now), season: getCurrentSeason(now) };
    const cursorState = await directory.getSyncState("rankings:backfill-cursor");
    let target = parseQuarter(cursorState?.value) ?? previousQuarter(current.year, current.season);
    if (target.year < RANKINGS_MIN_YEAR) target = previousQuarter(current.year, current.season);
    const next = previousQuarter(target.year, target.season);
    const moveCursor = () =>
      directory.setSyncState("rankings:backfill-cursor", `${next.year}/${next.season}`, now);

    const existing = await findRanking(directory, `${target.year}/${target.season}`);
    if (
      existing?.lastVerifiedAt &&
      !isDue(existing.lastVerifiedAt, now, HISTORICAL_RANKING_TTL_MS)
    ) {
      await moveCursor();
      return false;
    }
    const response = await run(rankingPath(target.year, target.season));
    if (response.ok) {
      result.historicalQuarters = 1;
      await moveCursor();
    }
    return true;
  }

  async function refresh(): Promise<boolean> {
    const [entry] = await directory.listStaleEntries({
      resourceTypes: ENTITY_RESOURCE_TYPES,
      verifiedBefore: new Date(now.getTime() - ENTITY_TTL_MS),
      limit: 1,
    });
    const path = entry ? entityPath(entry) : null;
    if (!entry || !path) return false;
    const response = await run(path);
    if (response.status === 404) {
      await directory.recordDiscoveries(
        [
          {
            resourceType: entry.resourceType,
            externalId: entry.externalId,
            discoverySource: entry.discoverySource,
            indexStatus: "noindex",
            indexReason: "not_found",
          },
        ],
        now,
        { reverify: true },
      );
    }
    if (response.ok || response.status === 404) result.refreshedEntities = 1;
    return true;
  }

  const lanes: Record<Lane, () => Promise<boolean>> = { seed, backfill, refresh };
  for (const lane of laneOrder(slot)) {
    if (await lanes[lane]()) break;
  }
  return result;
}
