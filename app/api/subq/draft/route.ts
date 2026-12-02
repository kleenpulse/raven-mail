import { z } from "zod";
import { readJson, requireApiSession, route } from "@/lib/server/guard";
import { folderParam, uidParam } from "@/lib/api/mail-read";
import { savantAccess, savantResponse } from "@/lib/subq/route";
import { threadEntries } from "@/lib/subq/thread";
import { DRAFT_TONES, draftPrompt, formatThread, type DraftTone } from "@/lib/subq/writing";

export const maxDuration = 120;

const bodySchema = z.object({
  folder: folderParam,
  uid: uidParam,
  tone: z.enum(DRAFT_TONES as [DraftTone, ...DraftTone[]]),
  notes: z.string().max(500, "Keep the note under 500 characters.").default(""),
});

export const POST = route(async (request) => {
  const session = await requireApiSession();
  const { folder, uid, tone, notes } = await readJson(request, bodySchema);
  const key = savantAccess(session);
  const entries = await threadEntries(session, folder, uid, { signal: request.signal, untilOpened: true });
  const prompt = draftPrompt({ name: session.displayName, email: session.email }, formatThread(entries), tone, notes);
  return savantResponse(key, prompt, request.signal);
});
