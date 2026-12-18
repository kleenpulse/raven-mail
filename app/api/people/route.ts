import { z } from "zod";
import { HttpError, json, parseWith, requireApiSession, route } from "@/lib/server/guard";
import { getSnapshot } from "@/lib/mail/snapshot";
import { listSessions } from "@/lib/session";
import { computePerson } from "@/lib/insights/person";
import { isValidTimeZone } from "@/lib/insights/bins";
import { mailError } from "@/lib/api/mail-read";
import { ADDRESS_MAX, cleanAddress } from "@/lib/people/link";

export const maxDuration = 60;

const querySchema = z.object({
  address: z.string().max(ADDRESS_MAX),
  tz: z.string().max(64).default("UTC"),
});

export const GET = route(async (request) => {
  const session = await requireApiSession();
  const { address: raw, tz } = parseWith(querySchema, Object.fromEntries(new URL(request.url).searchParams));
  const address = cleanAddress(raw);
  if (!address) throw new HttpError(400, "That is not an email address.", "bad_request");
  if (!isValidTimeZone(tz)) throw new HttpError(400, "Unknown time zone.", "bad_request");
  const [snapshot, sessions] = await Promise.all([getSnapshot(session, { days: 30 }).catch(mailError), listSessions()]);
  const own = sessions.map((s) => s.email);
  return json({ ok: true, data: computePerson(snapshot, address, { now: Date.now(), tz, self: [session.email], own }) });
});
