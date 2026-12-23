import { json, requireApiSession } from "@/lib/server/guard";
import { integrationRoute, limiter } from "@/lib/integrations/route";
import { countSavedData, deleteSavedData } from "@/lib/saved-data/service";

const deletes = limiter(5);

export const GET = integrationRoute(async () => json({ ok: true, data: await countSavedData(await requireApiSession()) }));

export const DELETE = integrationRoute(async () => {
	const session = await requireApiSession();
	deletes(session);
	return json({ ok: true, data: await deleteSavedData(session) });
});
