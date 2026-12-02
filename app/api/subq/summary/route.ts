import { z } from "zod";
import { readJson, requireApiSession, route } from "@/lib/server/guard";
import { folderParam, uidParam } from "@/lib/api/mail-read";
import { savantAccess, savantResponse } from "@/lib/subq/route";
import { threadEntries } from "@/lib/subq/thread";
import { formatThread, summaryPrompt } from "@/lib/subq/writing";

export const maxDuration = 120;

const bodySchema = z.object({ folder: folderParam, uid: uidParam });

export const POST = route(async (request) => {
  const session = await requireApiSession();
  const { folder, uid } = await readJson(request, bodySchema);
  const key = savantAccess(session);
  const entries = await threadEntries(session, folder, uid, { signal: request.signal });
  const prompt = summaryPrompt({ name: session.displayName, email: session.email }, formatThread(entries));
  return savantResponse(key, prompt, request.signal);
});
