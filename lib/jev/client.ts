import "server-only";
import { APIConnectionError, APIError, APITimeoutError, AuthenticationError, PermissionDeniedError, TypeSafeClient } from "@typesafe-ai/sdk";
import { fallbackCount, fallbackReason, recordFallback, type FallbackCount } from "@/lib/jev/fallbacks";
import { kage, kageEnabled, withKageFallback, type DecisionClient } from "@/lib/kage";
import type { MailSession } from "@/lib/session";
import { inEngineOrder, type DecisionEngine, type Provider } from "@/lib/jev/engines";

export type { DecisionEngine } from "@/lib/jev/engines";

/**
 * Whose engine answers: the signed-in user's key (BYOK), the deployment's,
 * or Kage — the built-in engine for everyone without a key.
 */
export type JevSource = "user" | "server" | "kage";
export type { Provider };
export type Jev = { client: DecisionClient; source: JevSource; engine: DecisionEngine };
export type TypeSafeAccess = { client: TypeSafeClient; source: Exclude<JevSource, "kage"> };

type KeyedSession = Pick<MailSession, "jevKey" | "subqKey"> | null;
type Found = { provider: Provider; key: string; source: Exclude<JevSource, "kage"> };

export const SUBQ_API_URL = "https://api.subq.ai";

const PROVIDERS: Record<Provider, { engine: Exclude<DecisionEngine, "kage">; envKey: string; baseURL?: string; model: () => string }> = {
  typesafe: {
    engine: "jev",
    envKey: "TYPESAFE_API_KEY",
    model: () => process.env.TYPESAFE_DEFAULT_MODEL?.trim() || "jev-latest",
  },
  subq: {
    engine: "subq",
    envKey: "SUBQ_API_KEY",
    baseURL: SUBQ_API_URL,
    model: () => process.env.SUBQ_DECISION_MODEL?.trim() || "subq-snap-1.2",
  },
};

const MAX_USER_CLIENTS = 50;
const serverClients = new Map<Provider, TypeSafeClient>();
const userClients = new Map<string, TypeSafeClient>();

function serverKey(provider: Provider): string | undefined {
  return process.env[PROVIDERS[provider].envKey]?.trim() || undefined;
}

function userKey(provider: Provider, session: KeyedSession): string | undefined {
  return (provider === "typesafe" ? session?.jevKey : session?.subqKey) || undefined;
}

/** Interactive asks can't wait out long retry chains. */
function createClient(provider: Provider, apiKey: string): TypeSafeClient {
  const { baseURL, model } = PROVIDERS[provider];
  return new TypeSafeClient({ apiKey, baseURL, defaultModel: model(), timeout: 8_000, retry: { maxRetries: 1 } });
}

function clientForKey(provider: Provider, apiKey: string): TypeSafeClient {
  const id = `${provider}:${apiKey}`;
  let client = userClients.get(id);
  if (client) {
    // Refresh recency so the busiest keys survive eviction.
    userClients.delete(id);
  } else {
    client = createClient(provider, apiKey);
    if (userClients.size >= MAX_USER_CLIENTS) userClients.delete(userClients.keys().next().value!);
  }
  userClients.set(id, client);
  return client;
}

function clientFor(found: Found): TypeSafeClient {
  if (found.source === "user") return clientForKey(found.provider, found.key);
  let client = serverClients.get(found.provider);
  if (!client) {
    client = createClient(found.provider, found.key);
    serverClients.set(found.provider, client);
  }
  return client;
}

async function listSubqModels(apiKey: string, timeout: number): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${SUBQ_API_URL}/v1/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") throw new APITimeoutError(timeout, { cause: err });
    throw new APIConnectionError(undefined, { cause: err });
  }
  if (res.ok) return;
  const text = await res.text().catch(() => "");
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {}
  throw APIError.fromResponse(res.status, body, res.headers);
}

/** One free call that proves the provider accepts the key. Throws the SDK's error. */
export async function verifyKey(provider: Provider, apiKey: string, timeout = 5_000): Promise<void> {
  // A throwaway client: rejected keys never enter the cache.
  if (provider === "subq") await listSubqModels(apiKey, timeout);
  else await createClient(provider, apiKey).models.list({ timeout, retry: { maxRetries: 0 } });
  remember(provider, apiKey, true, LIVE_TTL_MS);
}

export function verifyJevKey(apiKey: string, timeout?: number): Promise<void> {
  return verifyKey("typesafe", apiKey, timeout);
}

/*
 * Key health, per server instance. A key can be set and still dead (revoked,
 * expired), and then every answer quietly comes from Kage. The layout checks
 * once before it renders so the UI names the engine that will really answer,
 * and jevFor skips a key the provider rejected instead of waiting on it each time.
 */
const LIVE_TTL_MS = 10 * 60_000;
/**
 * A rejected key stays dead until replaced, and replacing it resets this: a new
 * env key restarts the server, a saved user key is verified (and cached) on save.
 */
const REJECTED_TTL_MS = 60 * 60_000;
/** Timeouts and outages may pass quickly. */
const UNSURE_TTL_MS = 30_000;
const CHECK_TIMEOUT_MS = 3_000;
const MAX_HEALTH = 100;
const health = new Map<string, { live: boolean; rejected: boolean; until: number }>();
const checking = new Map<string, Promise<boolean>>();

function remember(provider: Provider, apiKey: string, live: boolean, ttl: number, rejected = false) {
  const id = `${provider}:${apiKey}`;
  health.delete(id);
  if (health.size >= MAX_HEALTH) health.delete(health.keys().next().value!);
  health.set(id, { live, rejected, until: Date.now() + ttl });
}

function cached(found: Found) {
  const entry = health.get(`${found.provider}:${found.key}`);
  return entry && entry.until > Date.now() ? entry : undefined;
}

/** Whether the provider accepts the key right now. Cached; concurrent checks share one call. */
async function keyLive(found: Found): Promise<boolean> {
  const hit = cached(found);
  if (hit) return hit.live;
  const id = `${found.provider}:${found.key}`;
  let pending = checking.get(id);
  if (!pending) {
    pending = verifyKey(found.provider, found.key, CHECK_TIMEOUT_MS)
      .then(() => true)
      .catch((err: unknown) => {
        const rejected = err instanceof AuthenticationError || err instanceof PermissionDeniedError;
        remember(found.provider, found.key, false, rejected ? REJECTED_TTL_MS : UNSURE_TTL_MS, rejected);
        return false;
      })
      .finally(() => checking.delete(id));
    checking.set(id, pending);
  }
  return pending;
}

function keyFor(provider: Provider, session: KeyedSession): Found | null {
  const own = userKey(provider, session);
  if (own) return { provider, key: own, source: "user" };
  const key = serverKey(provider);
  return key ? { provider, key, source: "server" } : null;
}

function keysFor(session: KeyedSession): Found[] {
  return inEngineOrder((source, provider) => (source === "user" ? userKey(provider, session) : serverKey(provider)));
}

/** The raw TypeSafe client, for diagnostics that must talk to Jev itself. */
export function typesafeFor(session: KeyedSession): TypeSafeAccess | null {
  const found = keyFor("typesafe", session);
  return found ? { client: clientFor(found), source: found.source } : null;
}

/**
 * How long an interactive call (Ask) waits for Jev before Kage answers, retries
 * included. Background triage keeps the client's 8 s timeout and its retry.
 */
export const INTERACTIVE_DEADLINE_MS = 3_000;

/**
 * The engine this request may use. A user's own key wins over the deployment's;
 * for each, Jev (TypeSafe) comes before SubQ Snap, and a key the provider
 * recently rejected is skipped. A failed call is answered by Kage; with no
 * usable key Kage answers alone, and with KAGE=off too, callers use heuristics.
 * `interactive` caps the wait at `INTERACTIVE_DEADLINE_MS` for the whole request.
 */
export function jevFor(session: KeyedSession, { interactive = false } = {}): Jev | null {
  const found = keysFor(session);
  const pick = found.find((f) => !(kageEnabled() && cached(f)?.rejected)) ?? (kageEnabled() ? undefined : found[0]);
  if (pick) {
    const client = withKageFallback(clientFor(pick), {
      deadlineMs: interactive ? INTERACTIVE_DEADLINE_MS : undefined,
      onFallback: (err, timedOut) => recordFallback(pick.key, pick.source, fallbackReason(err, timedOut), err, PROVIDERS[pick.provider].engine),
    });
    return { client, source: pick.source, engine: PROVIDERS[pick.provider].engine };
  }
  if (!kageEnabled()) return null;
  const first = found[0];
  if (!first) return { client: kage, source: "kage", engine: "kage" };
  // Every key was rejected: Kage answers alone, and each answer still counts.
  const skipped: DecisionClient = {
    systemOne(request, options) {
      recordFallback(first.key, first.source, "auth", undefined, PROVIDERS[first.provider].engine);
      return kage.systemOne(request, options);
    },
  };
  return { client: skipped, source: "kage", engine: "kage" };
}

/** Checks the keys (cached), so a dead key reads as the next engine, not as itself. */
export async function decisionEngine(session: KeyedSession): Promise<DecisionEngine | null> {
  const found = keysFor(session);
  for (const f of found) if (await keyLive(f)) return PROVIDERS[f.provider].engine;
  // A dead key with KAGE=off still runs its engine's path, which ends in heuristics.
  if (found[0] && !kageEnabled()) return PROVIDERS[found[0].provider].engine;
  return kageEnabled() ? "kage" : null;
}

/**
 * What the UI may know about a key: never the key, only its last four
 * characters. `live` is false when the provider didn't accept it at the last check.
 * `fallbacks` counts this key's answers that Kage gave since the server started.
 */
export type KeyStatus = {
  source: Exclude<JevSource, "kage"> | null;
  hint: string | null;
  live: boolean;
  fallbacks?: FallbackCount;
};

export type JevStatus = KeyStatus & {
  kage: boolean;
  subq: KeyStatus;
  savant: boolean;
};

async function keyStatus(provider: Provider, session: KeyedSession): Promise<KeyStatus> {
  const found = keyFor(provider, session);
  if (!found) return { source: null, hint: null, live: false, fallbacks: { count: 0, last: null } };
  const live = await keyLive(found);
  const hint = found.source === "user" ? found.key.slice(-4) : null;
  return { source: found.source, hint, live, fallbacks: fallbackCount(found.key) };
}

export async function jevStatus(session: KeyedSession): Promise<JevStatus> {
  const [typesafe, subq] = await Promise.all([keyStatus("typesafe", session), keyStatus("subq", session)]);
  return { ...typesafe, kage: kageEnabled(), subq, savant: subq.source === "user" && subq.live };
}
