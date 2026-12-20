import { z } from "zod";
import { HttpError, json, parseWith, readJson, requireApiSession } from "@/lib/server/guard";
import { integrationRoute, limiter } from "@/lib/integrations/route";
import { IntegrationError } from "@/lib/integrations/errors";
import { sendLaterOn } from "@/lib/scheduled/available";
import { scheduledPatchSchema } from "@/lib/scheduled/schema";
import {
	listScheduledSends,
	removeScheduled,
	rescheduleSend,
	runScheduled,
	scheduledToDrafts,
	sendScheduledNow,
} from "@/lib/scheduled/service";
import { sendAtFor } from "@/lib/scheduled/when";

export const maxDuration = 300;

const idSchema = z.object({ id: z.uuid() });
const runs = limiter(20);
const writes = limiter(30);

async function desktopSession() {
	if (!sendLaterOn()) throw new HttpError(404, "Not found.", "not_found");
	return requireApiSession();
}

export const GET = integrationRoute(async () => {
	const session = await desktopSession();
	return json({ ok: true, data: await listScheduledSends(session) });
});

export const POST = integrationRoute(async () => {
	const session = await desktopSession();
	runs(session);
	return json({ ok: true, data: await runScheduled(session) });
});

export const PATCH = integrationRoute(async (request) => {
	const session = await desktopSession();
	writes(session);
	const input = await readJson(request, scheduledPatchSchema);
	if (input.action === "send") return json({ ok: true, data: await sendScheduledNow(session, input.id) });
	if (input.action === "to-drafts") return json({ ok: true, data: await scheduledToDrafts(session, input.id) });
	const dueAt = sendAtFor(input.sendAt);
	if (!dueAt) {
		throw new IntegrationError("invalid_request", { message: "Pick a time in the future, within a year.", hint: "To send now, use Send now." });
	}
	return json({ ok: true, data: await rescheduleSend(session, input.id, dueAt) });
});

export const DELETE = integrationRoute(async (request) => {
	const session = await desktopSession();
	writes(session);
	const { id } = parseWith(idSchema, Object.fromEntries(new URL(request.url).searchParams));
	await removeScheduled(session, id);
	return json({ ok: true, data: null });
});
