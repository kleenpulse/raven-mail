"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAccount } from "@/components/providers/account-provider";
import { messageQuery } from "@/hooks/use-mail";
import { useComposeStore, type ComposeAttachment } from "@/lib/store/compose";
import { attachmentHref, bytesToBase64 } from "@/lib/mail/attachment";
import { draftFromMessage } from "@/lib/mail/reply";
import { adoptDataImages } from "@/lib/mail/inline-images";
import type { AttachmentMeta } from "@/lib/mail/types";

async function loadFile(account: string, folder: string, uid: string, file: AttachmentMeta): Promise<ComposeAttachment> {
	if (!file.part) throw new Error("No part");
	const res = await fetch(attachmentHref(account, folder, uid, file.part), { cache: "no-store" });
	if (!res.ok) throw new Error(`Download failed (${res.status})`);
	const bytes = await res.arrayBuffer();
	return {
		filename: file.filename,
		contentType: file.contentType,
		contentBase64: bytesToBase64(bytes),
		size: bytes.byteLength,
	};
}

/**
 * Opens a message from the Drafts folder in compose, not the reader. Its files
 * are fetched back in, since saving replaces the server copy. Until they land,
 * save and send wait; if any can't be fetched, compose lets go of the server
 * copy (no draftUid) so a later save adds a new draft instead of losing them.
 *
 * The draft already open in compose isn't reloaded (that would wipe its edits
 * and refetch its files); it only comes back up if minimized. Of several
 * clicks made while a draft is still on its way, the last one wins.
 */
export function useResumeDraft() {
	const client = useQueryClient();
	const account = useAccount();
	const opening = React.useRef<string | null>(null);
	return React.useCallback(
		async (folder: string, uid: string) => {
			const open = useComposeStore.getState();
			if (open.open && open.draftRow === uid) {
				if (open.minimized) open.restore();
				return;
			}
			if (opening.current === uid) return;
			opening.current = uid;
			let message;
			try {
				message = await client.fetchQuery(messageQuery(account, folder, uid));
			} catch (err) {
				if (opening.current !== uid) return;
				opening.current = null;
				toast.error(err instanceof Error ? err.message : "Couldn't open this draft.");
				return;
			}
			if (opening.current !== uid) return;
			opening.current = null;
			const files = message.attachments;
			const loadFiles = async () => {
				const results = await Promise.allSettled(files.map((f) => loadFile(account.key, folder, uid, f)));
				const current = useComposeStore.getState();
				// Closed or replaced while the files were loading.
				if (current.draftUid !== uid || !current.attachmentsLoading) return;
				// The draft's own files coming back, not a change: it stays saved.
				current.addAttachments(
					results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
					{ edit: false },
				);
				if (results.some((r) => r.status === "rejected")) {
					current.setDraftUid(undefined);
					toast.error("Some files in this draft couldn't be loaded. The saved draft keeps them.");
				}
				current.setAttachmentsLoading(false);
			};
			// The server hands inline images back inside the HTML. Compose keeps them as files,
			// so the HTML it stores (and autosaves on this device) stays small.
			const draft = draftFromMessage(message);
			const inline = draft.html ? adoptDataImages(draft.html) : null;
			if (inline) draft.html = inline.html;
			// With unsaved changes open, compose asks first; the files load only once it opens.
			let loading: Promise<void> | undefined;
			useComposeStore.getState().openCompose(message.inReplyTo ? "reply" : "new", draft, {
				draftUid: uid,
				attachments: inline?.images,
				attachmentsLoading: files.length > 0,
				signature: false,
				onOpen: files.length > 0 ? () => { loading = loadFiles(); } : undefined,
			});
			await loading;
		},
		[client, account],
	);
}
