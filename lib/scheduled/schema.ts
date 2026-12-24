import { z } from "zod";
import { SCHEDULED_MODES } from "./types";

export const scheduledIdSchema = z.uuid("Invalid message id.");
export const sendAtSchema = z.iso.datetime({ offset: true });
export const scheduledModeSchema = z.enum(SCHEDULED_MODES);

export const scheduledPatchSchema = z.discriminatedUnion("action", [
	z.object({ id: z.uuid(), action: z.literal("send") }),
	z.object({ id: z.uuid(), action: z.literal("reschedule"), sendAt: sendAtSchema }),
	z.object({ id: z.uuid(), action: z.literal("to-drafts") }),
]);
