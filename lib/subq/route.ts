import "server-only";
import { HttpError } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { sessionKey } from "@/lib/server/session-key";
import type { MailSession } from "@/lib/session";
import { savantKey, streamSavant, textStreamResponse, type SavantPrompt } from "@/lib/subq/savant";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

export function savantAccess(session: MailSession): string {
  const key = savantKey(session);
  if (!limiter.take(sessionKey(session)).ok) {
    throw new HttpError(429, "That's a lot of writing help in one minute. Wait a moment and try again.", "rate_limited");
  }
  return key;
}

export async function savantResponse(key: string, prompt: SavantPrompt, signal: AbortSignal): Promise<Response> {
  return textStreamResponse(await streamSavant(key, prompt, signal));
}
