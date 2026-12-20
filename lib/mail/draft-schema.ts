import { z } from "zod";
import { remindSchema } from "@/lib/follow-ups/schema";
import { PAYLOAD_BUDGET } from "@/lib/mail/inline-images";
import { MAX_FILES } from "@/lib/mail/send-limits";

export const folderSchema = z
	.string()
	.min(1)
	.max(512)
	.refine((v) => !/[\r\n\0]/.test(v), "Invalid folder name.");
export const uidSchema = z.string().regex(/^\d{1,10}$/, "Invalid message id.");
export const draftUidSchema = uidSchema.optional();

const addressField = z.string().max(4000);

export const draftSchema = z.object({
	to: addressField,
	cc: addressField.optional(),
	bcc: addressField.optional(),
	subject: z.string().max(998),
	text: z.string().max(2_000_000),
	html: z.string().max(4_000_000).optional(),
	inReplyTo: z.string().max(998).optional(),
	references: z.array(z.string().max(998)).max(200).optional(),
	source: z.object({ folder: folderSchema, uid: uidSchema }).optional(),
	remind: remindSchema.optional(),
	attachments: z
		.array(
			z.object({
				filename: z.string().min(1).max(255),
				contentType: z.string().max(255),
				contentBase64: z.string(),
				cid: z
					.string()
					.regex(/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/)
					.max(128)
					.optional(),
			}),
		)
		.max(MAX_FILES)
		.refine((files) => files.reduce((n, a) => n + a.contentBase64.length, 0) <= PAYLOAD_BUDGET, {
			message: "These files are too big to send together.",
		})
		.optional(),
});

export type Draft = z.infer<typeof draftSchema>;
