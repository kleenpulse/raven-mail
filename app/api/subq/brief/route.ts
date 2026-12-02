import { z } from "zod";
import { readJson, requireApiSession, route } from "@/lib/server/guard";
import { savantAccess, savantResponse } from "@/lib/subq/route";
import { briefPrompt } from "@/lib/subq/writing";

export const maxDuration = 120;

const itemSchema = z.object({
  from: z.string().max(200),
  subject: z.string().max(400),
  preview: z.string().max(600).optional(),
  needsReply: z.boolean(),
  urgency: z.number().min(0).max(1),
  ageHours: z.number().min(0).max(24 * 365),
  why: z.array(z.string().max(120)).max(6),
});

const bodySchema = z.object({ items: z.array(itemSchema).min(1, "The brief is empty.").max(10) });

export const POST = route(async (request) => {
  const session = await requireApiSession();
  const { items } = await readJson(request, bodySchema);
  const key = savantAccess(session);
  return savantResponse(key, briefPrompt({ name: session.displayName, email: session.email }, items), request.signal);
});
