"use client";

import * as React from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { deleteMessagesAction, moveMessagesAction } from "@/lib/actions/mail";
import { mailInvalidator } from "@/hooks/use-mail";
import { useAccount } from "@/components/providers/account-provider";
import { withAccount } from "@/lib/account-request";
import { readApiError } from "@/lib/api-error";
import { onAccountBind } from "@/lib/account-bind";
import { getPref } from "@/lib/prefs/store";
import { noticesRead } from "@/lib/notify/read";
import { qk } from "@/lib/query-keys";
import { isTyping } from "@/lib/keyboard";
import { onPageStop } from "@/lib/page-stop";
import { createDeferredQueue, type DeferredKind, type DeferredMove } from "@/lib/mail/deferred-actions";

// Module-level so a batch outlives the component that started it: the reader
// remounts per message (key={uid}) and the list per folder, and neither may
// cut the undo window short.
const shared: { qc: QueryClient | null } = { qc: null };

type OwnedMove = DeferredMove & { account: string; email: string };

async function commitMove(owned: OwnedMove, { keepalive }: { keepalive: boolean }) {
	const { account } = owned;
	const move: DeferredMove = {
		kind: owned.kind,
		folder: owned.folder,
		uids: owned.uids,
		destination: owned.destination,
		threadIds: owned.threadIds,
	};
	if (keepalive) {
		// The page is going away; only a keepalive request is sure to reach the server.
		const res = await fetch("/api/mail/actions", {
			method: "POST",
			keepalive: true,
			headers: withAccount(account, { "content-type": "application/json" }),
			body: JSON.stringify(move),
		});
		if (!res.ok) throw await readApiError(res);
		return;
	}
	const { folder, uids, threadIds } = move;
	const res =
		move.kind === "archive" || move.kind === "inbox"
			? await moveMessagesAction(account, { folder, uids, destination: move.destination ?? "", threadIds })
			: await deleteMessagesAction(account, { folder, uids, threadIds });
	if (!res.ok) throw new Error(res.error);
}

function reload(move: OwnedMove) {
	if (!shared.qc) return;
	const mail = mailInvalidator(shared.qc, move.email);
	void mail.invalidateMessages(move.folder);
	if (move.destination) void mail.invalidateMessages(move.destination);
	void mail.invalidateFolders();
}

const queue = createDeferredQueue<OwnedMove>({
	client: () => shared.qc,
	listRoot: (folder, move) => [...qk.messagesRoot(move.email), folder],
	commit: commitMove,
	delayMs: () => getPref("mail.undoMs"),
	onCommitted: reload,
	onFailed: (move, err) => {
		toast.error(err instanceof Error ? err.message : "That didn't go through. The messages are back.");
		reload(move);
	},
});

export function commitMovesNow({ keepalive = false }: { keepalive?: boolean } = {}): void {
	queue.flush({ keepalive });
}

const DONE: Record<DeferredKind, [one: string, many: (n: number) => string]> = {
	archive: ["Archived", (n) => `${n} messages archived`],
	trash: ["Moved to Trash", (n) => `${n} messages moved to Trash`],
	inbox: ["Moved to Inbox", (n) => `${n} messages moved to Inbox`],
	deleteForever: ["Message deleted", (n) => `${n} messages deleted`],
};

let listening = false;
let toasts = 0;

function listenOnce() {
	if (listening || typeof window === "undefined") return;
	listening = true;
	// Closing the tab or navigating away commits now instead of losing the action.
	window.addEventListener("pagehide", () => queue.flush());
	onPageStop(() => queue.flush());
	window.addEventListener("keydown", (e) => {
		if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
		// Text fields keep their own undo.
		if (isTyping(e.target)) return;
		if (queue.undoLatest()) e.preventDefault();
	});
	onAccountBind((_next, prev) => {
		if (prev) queue.flush({ keepalive: false });
	});
}

/**
 * Archive, trash, move to Inbox and delete forever with an undo window
 * (Settings → Mail). Rows leave at once; the server call waits for the window,
 * Undo or Ctrl/⌘+Z puts the rows back, and closing the page commits early.
 */
export function useDeferredMailAction() {
	const qc = useQueryClient();
	const { email, key: account } = useAccount();

	React.useEffect(() => {
		shared.qc = qc;
		listenOnce();
	}, [qc]);

	const defer = React.useCallback(
		(
			move: DeferredMove,
			{ onUndo, owner }: { onUndo?: () => void; owner?: { account: string; email: string } } = {},
		): string | null => {
			// The effect above may not have run yet on a first-render click.
			shared.qc = qc;
			const toastId = `undo-${++toasts}`;
			const id = queue.defer({ ...move, account: owner?.account ?? account, email: owner?.email ?? email }, {
				onSettled: () => toast.dismiss(toastId),
				onUndo: () => {
					onUndo?.();
					toast.success(move.uids.length > 1 ? "Restored" : "Message restored");
				},
			});
			if (!id) return null;
			noticesRead(owner?.account ?? account, move.folder, move.uids);
			const [one, many] = DONE[move.kind];
			toast(move.uids.length > 1 ? many(move.uids.length) : one, {
				id: toastId,
				duration: getPref("mail.undoMs"),
				description: move.kind === "deleteForever" ? "Deleting permanently…" : undefined,
				action: { label: "Undo", onClick: () => queue.undo(id) },
			});
			return id;
		},
		[qc, email, account],
	);

	return { defer };
}
