import { ApiError } from "../api-error";
import {
  getBangumiCharacterPersonsUrl,
  getBangumiCharacterSubjectsUrl,
  getBangumiCharacterUrl,
  getBangumiChapterUrl,
  getBangumiChaptersUrl,
  getBangumiPersonCharactersUrl,
  getBangumiPersonSubjectsUrl,
  getBangumiPersonUrl,
  getBangumiSubjectCharactersUrl,
  getBangumiSubjectPersonsUrl,
  getBangumiSubjectUrl,
} from "../bangumi-api";
import { createBroadcastSnapshotLoader, toSubjectBroadcast } from "../broadcast";
import { normalizeChapterDetail, normalizeChapterPage } from "../chapter";
import {
  normalizeCharacterDetail,
  normalizeCharacterRelatedPersons,
  normalizeCharacterRelatedSubjects,
  normalizeSubjectCharacters,
} from "../character";
import {
  normalizePersonDetail,
  normalizePersonRelatedCharacters,
  normalizePersonRelatedSubjects,
  normalizeSubjectPersons,
} from "../person";
import { isMaintenanceRequest } from "../maintenance";
import { selectKeyCharacterDiscoveries, selectKeyPersonDiscoveries } from "../relation-seeding";
import { normalizeSubject } from "../subject";
import { normalizeSubjectSnapshot } from "../subject-snapshot";
import { parseNonNegativeInteger, parsePositiveInteger } from "../validation";
import {
  SUBJECT_CACHE_CONTROL,
  type AnonymousApp,
  type AnonymousContext,
  type AnonymousKit,
  subjectIndexDecision,
} from "./kit";

const ENTITY_CACHE_CONTROL = "public, max-age=86400";

export function registerEntityRoutes(app: AnonymousApp, kit: AnonymousKit) {
  const {
    runtime,
    upstream,
    upstreamOptions,
    loadJson,
    jsonCache,
    requireId,
    recordNotFoundOn404,
    recordDiscoveries,
  } = kit;

  const loadBroadcastSnapshot = createBroadcastSnapshotLoader(upstream);

  /**
   * Public subject pages read broadcasts through the edge-cached upstream loader only; D1 keeps
   * snapshots for subjects someone tracks in progress (ADR 0014).
   */
  async function resolveSubjectBroadcast(
    context: AnonymousContext,
    subject: { id: number; type: string; totalChapters: number | null },
  ) {
    if (subject.type !== "动画" && subject.type !== "三次元") return null;
    try {
      const snapshot = await loadBroadcastSnapshot({
        subjectId: subject.id,
        plannedChapters: subject.totalChapters,
        apiUrl: context.env.BGM_API_URL,
        now: runtime.now(),
        upstream: upstreamOptions(context),
      });
      return toSubjectBroadcast(snapshot, runtime.now());
    } catch {
      return null;
    }
  }

  app.get(
    "/subjects/:subjectId/chapters",
    jsonCache("chapters", ENTITY_CACHE_CONTROL),
    async (context) => {
      const subjectId = requireId(
        context.req.param("subjectId"),
        "INVALID_SUBJECT_ID",
        "条目 ID 无效。",
      );
      const limitValue = context.req.query("limit");
      const offsetValue = context.req.query("offset");
      const limit = limitValue === undefined ? 50 : parsePositiveInteger(limitValue);
      const offset = offsetValue === undefined ? 0 : parseNonNegativeInteger(offsetValue);
      if (!limit || limit > 200 || offset === null) {
        throw new ApiError(400, { code: "INVALID_PAGINATION", message: "分页参数无效。" });
      }

      const page = await loadJson(
        context,
        getBangumiChaptersUrl(subjectId, limit, offset, context.env.BGM_API_URL),
        "CHAPTER_UPSTREAM_ERROR",
        (value) => normalizeChapterPage(value, limit, offset),
        { code: "SUBJECT_NOT_FOUND", message: "条目不存在。" },
      );
      const fetchedAt = runtime.now();
      return context.json({ ...page, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/subjects/:subjectId/persons",
    jsonCache("subject-persons", ENTITY_CACHE_CONTROL),
    async (context) => {
      const subjectId = requireId(
        context.req.param("subjectId"),
        "INVALID_SUBJECT_ID",
        "条目 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const persons = await loadJson(
        context,
        getBangumiSubjectPersonsUrl(subjectId, context.env.BGM_API_URL),
        "PERSON_UPSTREAM_ERROR",
        (value) => normalizeSubjectPersons(value, workerOrigin),
        { code: "SUBJECT_NOT_FOUND", message: "条目不存在。" },
      );
      const fetchedAt = runtime.now();
      // Only maintenance seeds key persons, so crawling these lists never writes D1 (ADR 0015).
      if (isMaintenanceRequest((name) => context.req.header(name))) {
        await recordDiscoveries(context, selectKeyPersonDiscoveries(persons), fetchedAt);
      }
      return context.json({ ...persons, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/subjects/:subjectId/characters",
    jsonCache("subject-characters", ENTITY_CACHE_CONTROL),
    async (context) => {
      const subjectId = requireId(
        context.req.param("subjectId"),
        "INVALID_SUBJECT_ID",
        "条目 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const characters = await loadJson(
        context,
        getBangumiSubjectCharactersUrl(subjectId, context.env.BGM_API_URL),
        "CHARACTER_UPSTREAM_ERROR",
        (value) => normalizeSubjectCharacters(value, workerOrigin),
        { code: "SUBJECT_NOT_FOUND", message: "条目不存在。" },
      );
      const fetchedAt = runtime.now();
      if (isMaintenanceRequest((name) => context.req.header(name))) {
        await recordDiscoveries(context, selectKeyCharacterDiscoveries(characters), fetchedAt);
      }
      return context.json({ ...characters, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/subjects/:subjectId",
    jsonCache("subjects-with-broadcast", SUBJECT_CACHE_CONTROL),
    async (context) => {
      const subjectId = requireId(
        context.req.param("subjectId"),
        "INVALID_SUBJECT_ID",
        "条目 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const maintenance = isMaintenanceRequest((name) => context.req.header(name));
      const loaded = await recordNotFoundOn404(
        loadJson(
          context,
          getBangumiSubjectUrl(subjectId, context.env.BGM_API_URL),
          "SUBJECT_UPSTREAM_ERROR",
          (value) => ({
            subject: normalizeSubject(value, workerOrigin),
            snapshot: { ...normalizeSubjectSnapshot(value), updatedAt: runtime.now() },
          }),
          { code: "SUBJECT_NOT_FOUND", message: "条目不存在。" },
        ),
        context,
        "subject",
        subjectId.toString(),
      );
      const fetchedAt = runtime.now();
      if (maintenance) {
        await recordDiscoveries(
          context,
          [
            {
              resourceType: "subject",
              externalId: loaded.subject.id.toString(),
              discoverySource: "direct_access",
              ...subjectIndexDecision(loaded.subject),
            },
          ],
          fetchedAt,
        );
        return context.json({
          ...loaded.subject,
          broadcast: null,
          fetchedAt: fetchedAt.toISOString(),
        });
      }
      if (runtime.updateSubjectSnapshot) {
        const snapshotTask = runtime
          .updateSubjectSnapshot(context.env, loaded.snapshot)
          .catch(() => false);
        const defer = kit.waitUntil(context);
        if (defer) defer(snapshotTask);
        else await snapshotTask;
      }
      // Detail covers use the 600px variant while R2 mirrors only hold 400px list covers (ADR 0018),
      // so a poster_mirror lookup here can never match and would only cost a D1 query.
      const broadcast = await resolveSubjectBroadcast(context, loaded.subject);
      return context.json({
        ...loaded.subject,
        broadcast,
        fetchedAt: fetchedAt.toISOString(),
      });
    },
  );

  app.get(
    "/chapters/:chapterId",
    jsonCache("chapter-details", ENTITY_CACHE_CONTROL),
    async (context) => {
      const chapterId = requireId(
        context.req.param("chapterId"),
        "INVALID_CHAPTER_ID",
        "章节 ID 无效。",
      );
      const chapter = await loadJson(
        context,
        getBangumiChapterUrl(chapterId, context.env.BGM_API_URL),
        "CHAPTER_UPSTREAM_ERROR",
        normalizeChapterDetail,
        { code: "CHAPTER_NOT_FOUND", message: "章节不存在。" },
      );
      const fetchedAt = runtime.now();
      const workerOrigin = new URL(context.req.url).origin;
      const subject = await loadJson(
        context,
        getBangumiSubjectUrl(chapter.subjectId, context.env.BGM_API_URL),
        "SUBJECT_UPSTREAM_ERROR",
        (value) => normalizeSubject(value, workerOrigin),
        { code: "SUBJECT_NOT_FOUND", message: "条目不存在。" },
      );

      const { subjectId: _subjectId, ...chapterDetail } = chapter;
      return context.json({
        ...chapterDetail,
        subject: {
          id: subject.id,
          title: subject.title,
          type: subject.type,
          nsfw: subject.nsfw,
          imageUrl: subject.imageUrl,
        },
        fetchedAt: fetchedAt.toISOString(),
      });
    },
  );

  app.get(
    "/persons/:personId/subjects",
    jsonCache("person-subjects", ENTITY_CACHE_CONTROL),
    async (context) => {
      const personId = requireId(
        context.req.param("personId"),
        "INVALID_PERSON_ID",
        "人物 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const subjects = await loadJson(
        context,
        getBangumiPersonSubjectsUrl(personId, context.env.BGM_API_URL),
        "PERSON_UPSTREAM_ERROR",
        (value) => normalizePersonRelatedSubjects(value, workerOrigin),
        { code: "PERSON_NOT_FOUND", message: "人物不存在。" },
      );
      const fetchedAt = runtime.now();
      return context.json({ ...subjects, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/persons/:personId/characters",
    jsonCache("person-characters", ENTITY_CACHE_CONTROL),
    async (context) => {
      const personId = requireId(
        context.req.param("personId"),
        "INVALID_PERSON_ID",
        "人物 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const characters = await loadJson(
        context,
        getBangumiPersonCharactersUrl(personId, context.env.BGM_API_URL),
        "PERSON_UPSTREAM_ERROR",
        (value) => normalizePersonRelatedCharacters(value, workerOrigin),
        { code: "PERSON_NOT_FOUND", message: "人物不存在。" },
      );
      const fetchedAt = runtime.now();
      return context.json({ ...characters, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/persons/:personId",
    jsonCache("person-details", ENTITY_CACHE_CONTROL),
    async (context) => {
      const personId = requireId(
        context.req.param("personId"),
        "INVALID_PERSON_ID",
        "人物 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const person = await recordNotFoundOn404(
        loadJson(
          context,
          getBangumiPersonUrl(personId, context.env.BGM_API_URL),
          "PERSON_UPSTREAM_ERROR",
          (value) => normalizePersonDetail(value, workerOrigin),
          { code: "PERSON_NOT_FOUND", message: "人物不存在。" },
        ),
        context,
        "person",
        personId.toString(),
      );
      const fetchedAt = runtime.now();
      // Only maintenance re-verifies directory entries, avoiding extra /subjects fetches and D1 I/O on normal traffic (ADR 0018).
      if (isMaintenanceRequest((name) => context.req.header(name))) {
        let hasSubjectRelation = false;
        if (person.name !== "未命名人物" && !person.summary?.trim()) {
          const subjects = await loadJson(
            context,
            getBangumiPersonSubjectsUrl(personId, context.env.BGM_API_URL),
            "PERSON_UPSTREAM_ERROR",
            (value) => normalizePersonRelatedSubjects(value, workerOrigin),
            { code: "PERSON_NOT_FOUND", message: "人物不存在。" },
          );
          hasSubjectRelation = subjects.total > 0;
        }
        const indexStatus =
          person.name !== "未命名人物" && (Boolean(person.summary?.trim()) || hasSubjectRelation)
            ? "index"
            : "noindex";
        await recordDiscoveries(
          context,
          [
            {
              resourceType: "person",
              externalId: person.id.toString(),
              discoverySource: "direct_access",
              indexStatus,
              indexReason:
                person.name === "未命名人物"
                  ? "unnamed"
                  : indexStatus === "index"
                    ? "person_verified"
                    : "thin_person",
            },
          ],
          fetchedAt,
        );
      }
      return context.json({ ...person, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/characters/:characterId/subjects",
    jsonCache("character-subjects", ENTITY_CACHE_CONTROL),
    async (context) => {
      const characterId = requireId(
        context.req.param("characterId"),
        "INVALID_CHARACTER_ID",
        "角色 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const subjects = await loadJson(
        context,
        getBangumiCharacterSubjectsUrl(characterId, context.env.BGM_API_URL),
        "CHARACTER_UPSTREAM_ERROR",
        (value) => normalizeCharacterRelatedSubjects(value, workerOrigin),
        { code: "CHARACTER_NOT_FOUND", message: "角色不存在。" },
      );
      const fetchedAt = runtime.now();
      return context.json({ ...subjects, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/characters/:characterId/persons",
    jsonCache("character-persons", ENTITY_CACHE_CONTROL),
    async (context) => {
      const characterId = requireId(
        context.req.param("characterId"),
        "INVALID_CHARACTER_ID",
        "角色 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const persons = await loadJson(
        context,
        getBangumiCharacterPersonsUrl(characterId, context.env.BGM_API_URL),
        "CHARACTER_UPSTREAM_ERROR",
        (value) => normalizeCharacterRelatedPersons(value, workerOrigin),
        { code: "CHARACTER_NOT_FOUND", message: "角色不存在。" },
      );
      const fetchedAt = runtime.now();
      return context.json({ ...persons, fetchedAt: fetchedAt.toISOString() });
    },
  );

  app.get(
    "/characters/:characterId",
    jsonCache("character-details", ENTITY_CACHE_CONTROL),
    async (context) => {
      const characterId = requireId(
        context.req.param("characterId"),
        "INVALID_CHARACTER_ID",
        "角色 ID 无效。",
      );
      const workerOrigin = new URL(context.req.url).origin;
      const character = await recordNotFoundOn404(
        loadJson(
          context,
          getBangumiCharacterUrl(characterId, context.env.BGM_API_URL),
          "CHARACTER_UPSTREAM_ERROR",
          (value) => normalizeCharacterDetail(value, workerOrigin),
          { code: "CHARACTER_NOT_FOUND", message: "角色不存在。" },
        ),
        context,
        "character",
        characterId.toString(),
      );
      const fetchedAt = runtime.now();
      // Only maintenance re-verifies directory entries, avoiding extra /subjects fetches and D1 I/O on normal traffic (ADR 0018).
      if (isMaintenanceRequest((name) => context.req.header(name))) {
        let hasSubjectRelation = false;
        if (character.name !== "未命名角色" && !character.summary?.trim()) {
          const subjects = await loadJson(
            context,
            getBangumiCharacterSubjectsUrl(characterId, context.env.BGM_API_URL),
            "CHARACTER_UPSTREAM_ERROR",
            (value) => normalizeCharacterRelatedSubjects(value, workerOrigin),
            { code: "CHARACTER_NOT_FOUND", message: "角色不存在。" },
          );
          hasSubjectRelation = subjects.total > 0;
        }
        const indexStatus =
          character.name !== "未命名角色" &&
          (Boolean(character.summary?.trim()) || hasSubjectRelation)
            ? "index"
            : "noindex";
        await recordDiscoveries(
          context,
          [
            {
              resourceType: "character",
              externalId: character.id.toString(),
              discoverySource: "direct_access",
              indexStatus,
              indexReason:
                character.name === "未命名角色"
                  ? "unnamed"
                  : indexStatus === "index"
                    ? "character_verified"
                    : "thin_character",
            },
          ],
          fetchedAt,
        );
      }
      return context.json({ ...character, fetchedAt: fetchedAt.toISOString() });
    },
  );
}
