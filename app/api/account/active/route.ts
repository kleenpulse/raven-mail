import { json, requireApiSession, route } from "@/lib/server/guard";
import { activateSession } from "@/lib/session";

export const POST = route(async () => {
	await activateSession(await requireApiSession());
	return json({ ok: true });
});
