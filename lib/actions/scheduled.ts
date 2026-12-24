"use server";

import { requireSession } from "@/lib/server/guard";
import { IntegrationError } from "@/lib/integrations/errors";
import { draftSchema, draftUidSchema } from "@/lib/mail/draft-schema";
import type { ActionResult, ComposeDraft } from "@/lib/mail/types";
import { sendLaterOn } from "@/lib/scheduled/available";
import { scheduledIdSchema, scheduledModeSchema, sendAtSchema } from "@/lib/scheduled/schema";
import { scheduleSend } from "@/lib/scheduled/service";
import type { ScheduledView } from "@/lib/scheduled/types";
import { sendAtFor } from "@/lib/scheduled/when";

export async function scheduleSendAction(
	account: string,
	input: { id: string; draft: ComposeDraft; draftUid?: string; mode: string; sendAt: string },
): Promise<ActionResult<ScheduledView>> {
	const session = await requireSession(account);
	if (!sendLaterOn()) return { ok: false, error: "Send later works in the Raven desktop app." };
	const id = scheduledIdSchema.safeParse(input.id);
	const draft = draftSchema.safeParse(input.draft);
	const draftUid = draftUidSchema.safeParse(input.draftUid);
	const mode = scheduledModeSchema.safeParse(input.mode);
	const sendAt = sendAtSchema.safeParse(input.sendAt);
	const invalid = [id, draft, draftUid, mode, sendAt].find((result) => !result.success);
	if (!id.success || !draft.success || !draftUid.success || !mode.success || !sendAt.success) {
		return { ok: false, error: invalid?.error?.issues[0]?.message ?? "Invalid request." };
	}
	if (!draft.data.to.trim()) return { ok: false, error: "Add at least one recipient." };
	const dueAt = sendAtFor(sendAt.data);
	if (!dueAt) return { ok: false, error: "Pick a time in the future, within a year. To send now, use Send." };

	try {
		const mail = { id: id.data, draft: draft.data, mode: mode.data, draftUid: draftUid.data };
		return { ok: true, data: await scheduleSend(session, mail, dueAt) };
	} catch (err) {
		if (err instanceof IntegrationError) return { ok: false, error: err.hint ? `${err.message} ${err.hint}` : err.message };
		return { ok: false, error: "The message could not be scheduled. It is still in compose." };
	}
}
