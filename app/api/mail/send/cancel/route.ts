import { z } from "zod";
import { json, readJson, requireApiSession, route } from "@/lib/server/guard";
import { cancelSend } from "@/lib/mail/send-cancel";
import { sessionKey } from "@/lib/server/session-key";

const bodySchema = z.object({ id: z.uuid("Invalid send id.") });

export const POST = route(async (request) => {
	const session = await requireApiSession(request);
	const { id } = await readJson(request, bodySchema);
	cancelSend(sessionKey(session), id);
	return json({ ok: true, data: null });
});
