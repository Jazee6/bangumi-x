// Deploys the Cloudflare Snippets in snippets/ and their rules (ADR 0023). Wrangler cannot deploy
// Snippets, so this talks to the Cloudflare API directly.
//
//   CLOUDFLARE_API_TOKEN=... bun run deploy:snippets [--dry-run] [--canary] [--disable]
//
// --canary only matches requests carrying `x-bgmx-snippet-canary: 1`, to verify a change live before
// it takes real traffic; --disable keeps the snippets uploaded but turns their rules off (rollback).
//
// The token needs Zone > Snippets > Edit and Zone > Zone > Read on the zone below.
// CLOUDFLARE_ZONE_ID skips the zone lookup.

const ZONE_NAME = "jaze.top";
const API = "https://api.cloudflare.com/client/v4";
const MAX_PACKAGE_BYTES = 32 * 1024;
const CANARY_HEADER = "x-bgmx-snippet-canary";

interface SnippetDefinition {
  /** Snippet names allow only a-z, 0-9 and _. */
  name: string;
  file: string;
  expression: string;
  description: string;
}

const SNIPPETS: SnippetDefinition[] = [
  {
    name: "bgmx_images",
    file: "images.js",
    expression:
      'http.host eq "bgmx.jaze.top" and http.request.uri.path eq "/api/images" and http.request.method eq "GET"',
    description: "Serve the cover proxy before the Worker (ADR 0023)",
  },
];

interface SnippetRule {
  expression: string;
  snippet_name: string;
  enabled?: boolean;
  description?: string;
}

const dryRun = process.argv.includes("--dry-run");
const canary = process.argv.includes("--canary");
const disable = process.argv.includes("--disable");

function ruleExpression(expression: string) {
  return canary
    ? `(${expression}) and any(http.request.headers["${CANARY_HEADER}"][*] eq "1")`
    : expression;
}
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token && !dryRun) throw new Error("CLOUDFLARE_API_TOKEN is required.");

/** A zone without any snippet rule yet has no snippets phase ruleset at all. */
const NO_RULESET_ERROR = 10003;

async function api<T>(path: string, init: RequestInit = {}, missingAs?: T): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init.headers },
  });
  const body = (await response.json()) as {
    success: boolean;
    errors?: { code: number }[];
    result: T;
  };
  if (
    missingAs !== undefined &&
    response.status === 404 &&
    body.errors?.[0]?.code === NO_RULESET_ERROR
  ) {
    return missingAs;
  }
  if (!response.ok || !body.success) {
    throw new Error(
      `${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(body.errors)}`,
    );
  }
  return body.result;
}

async function zoneId(): Promise<string> {
  if (process.env.CLOUDFLARE_ZONE_ID) return process.env.CLOUDFLARE_ZONE_ID;
  const zones = await api<{ id: string }[]>(`/zones?name=${ZONE_NAME}`);
  const id = zones[0]?.id;
  if (!id) throw new Error(`Zone ${ZONE_NAME} not found for this token.`);
  return id;
}

const sources = await Promise.all(
  SNIPPETS.map(async (snippet) => {
    const source = await Bun.file(new URL(`../snippets/${snippet.file}`, import.meta.url)).text();
    const bytes = new Blob([source]).size;
    if (bytes > MAX_PACKAGE_BYTES)
      throw new Error(`${snippet.file} is ${bytes} bytes, over 32 KB.`);
    return { snippet, source, bytes };
  }),
);

if (dryRun) {
  for (const { snippet, bytes } of sources) {
    console.log(
      `${snippet.name}: ${snippet.file} (${bytes} bytes)\n  ${ruleExpression(snippet.expression)}${disable ? " [disabled]" : ""}`,
    );
  }
  process.exit(0);
}

const zone = await zoneId();

for (const { snippet, source } of sources) {
  const form = new FormData();
  form.append("files", new Blob([source], { type: "application/javascript+module" }), snippet.file);
  form.append("metadata", JSON.stringify({ main_module: snippet.file }));
  await api(`/zones/${zone}/snippets/${snippet.name}`, { method: "PUT", body: form });
  console.log(`Uploaded ${snippet.name}`);
}

// PUT replaces the whole rule set, so rules for snippets not managed here are kept as they are.
const managed = new Set(SNIPPETS.map((snippet) => snippet.name));
const existing =
  (await api<{ rules?: SnippetRule[] } | SnippetRule[] | null>(
    `/zones/${zone}/snippets/snippet_rules`,
    {},
    [],
  )) ?? [];
const existingRules = Array.isArray(existing) ? existing : (existing.rules ?? []);
const rules: SnippetRule[] = [
  ...existingRules
    .filter((rule) => !managed.has(rule.snippet_name))
    .map(({ expression, snippet_name, enabled, description }) => ({
      expression,
      snippet_name,
      enabled,
      description,
    })),
  ...SNIPPETS.map(({ name, expression, description }) => ({
    expression: ruleExpression(expression),
    snippet_name: name,
    enabled: !disable,
    description,
  })),
];
await api(`/zones/${zone}/snippets/snippet_rules`, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ rules }),
});
console.log(
  `Rules updated${canary ? " (canary)" : ""}${disable ? " (disabled)" : ""}: ${rules.map((rule) => rule.snippet_name).join(", ")}`,
);
