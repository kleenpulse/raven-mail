"use server";

import { z } from "zod";
import { getSession, isAccountKey, setSession, type MailSession } from "@/lib/session";
import { jevStatus, verifyKey, type JevStatus, type Provider } from "@/lib/jev/client";
import { classifyJevError } from "@/lib/integrations/diagnostics/jev";
import type { ActionResult } from "@/lib/mail/types";

const CONSOLE: Record<Provider, string> = { typesafe: "console.typesafe.ai", subq: "console.subq.ai" };
const NAME: Record<Provider, string> = { typesafe: "TypeSafe", subq: "SubQ" };
const FIELD = { typesafe: "jevKey", subq: "subqKey" } as const satisfies Record<Provider, keyof MailSession>;

const keySchema = (provider: Provider) =>
  z
    .string()
    .trim()
    .min(16, `That key looks too short. Copy the whole key from ${CONSOLE[provider]}.`)
    .max(256, "That key looks too long. Copy just the key.")
    .regex(/^[\x21-\x7e]+$/, "A key has no spaces. Copy it again.");

const NO_SESSION = "Your session ended. Sign in again, then save the key.";

/**
 * Saves the user's own key into their encrypted session cookie, after
 * one free models call proves the provider accepts it.
 */
const sessionFor = async (account: string) => (isAccountKey(account) ? getSession(account) : null);

async function saveKey(account: string, provider: Provider, raw: string): Promise<ActionResult<JevStatus>> {
  const session = await sessionFor(account);
  if (!session) return { ok: false, error: NO_SESSION };

  const parsed = keySchema(provider).safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const key = parsed.data;

  try {
    await verifyKey(provider, key);
  } catch (err) {
    const problem = classifyJevError(err);
    if (problem.code === "jev_key_rejected") {
      return { ok: false, error: `${NAME[provider]} didn't accept that key. Check you copied all of it, or create a new one at ${CONSOLE[provider]}.` };
    }
    return { ok: false, error: `${problem.message} ${problem.hint}` };
  }

  const next = { ...session, [FIELD[provider]]: key };
  await setSession(next);
  return { ok: true, data: await jevStatus(next) };
}

async function removeKey(account: string, provider: Provider): Promise<ActionResult<JevStatus>> {
  const session = await sessionFor(account);
  if (!session) return { ok: false, error: NO_SESSION };
  const rest = { ...session };
  delete rest[FIELD[provider]];
  await setSession(rest);
  return { ok: true, data: await jevStatus(rest) };
}

export async function saveJevKeyAction(account: string, raw: string): Promise<ActionResult<JevStatus>> {
  return saveKey(account, "typesafe", raw);
}

export async function removeJevKeyAction(account: string): Promise<ActionResult<JevStatus>> {
  return removeKey(account, "typesafe");
}

export async function saveSubqKeyAction(account: string, raw: string): Promise<ActionResult<JevStatus>> {
  return saveKey(account, "subq", raw);
}

export async function removeSubqKeyAction(account: string): Promise<ActionResult<JevStatus>> {
  return removeKey(account, "subq");
}
