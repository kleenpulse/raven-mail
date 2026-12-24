"use client";

import * as React from "react";
import { toast } from "sonner";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { qk } from "@/lib/query-keys";
import { mailInvalidator } from "@/hooks/use-mail";
import { getPref } from "@/lib/prefs/store";
import { draftBody } from "@/lib/mail/reply";
import { draftHtml } from "@/lib/mail/rich-text";
import { pruneInline } from "@/lib/mail/inline-images";
import { createSendQueue, pickOrphan, SendUnsure, type SendRecord } from "@/lib/mail/pending-send";
import { postSend, tooBigToSend, untilReachable, waitsForConnection } from "@/lib/mail/post-send";
import { onPageStop } from "@/lib/page-stop";
import {
	composeAutosaveKey,
	composeOpenFor,
	isComposeBinding,
	parkCompose,
	useComposeStore,
	type ComposeAttachment,
	type ComposeMode,
} from "@/lib/store/compose";
import { boundAccount, onAccountBind } from "@/lib/account-bind";
import { requestSwitch } from "@/lib/account-pick";
import { withAccount } from "@/lib/account-request";
import type { ComposeDraft } from "@/lib/mail/types";
import type { SendReminder } from "@/lib/follow-ups/types";
import { dueLabel } from "@/lib/follow-ups/when";

// Sends still waiting or on the wire, so a closed tab can bring them back.
const PENDING_KEY = "em-compose-pending";
const lockName = (id: string) => `em-send-${id}`;

export type OutgoingSend = {
	mode: ComposeMode;
	draft: ComposeDraft;
	draftUid?: string;
	attachments: ComposeAttachment[];
	resendOf?: string;
	/** Set once sent, when the draft asked for "Remind me if no reply". */
	reminder?: SendReminder;
};

type QueuedSend = OutgoingSend & {
	account: string;
	email: string;
	draftsFolder: string | null;
	from?: string;
};

// Files stay out: base64 would blow the localStorage quota.
type StoredSend = SendRecord & {
	mode: ComposeMode;
	draft: ComposeDraft;
	draftUid?: string;
	files: number;
	account?: string;
	resendOf?: string;
};

/**
 * What the send and save actions take. Inline images deleted from the body
 * stay behind, and so do images whose bytes are gone; compose's own copy is
 * left as it is, so undo still works there.
 */
export function toOutgoing({ draft, draftUid, attachments }: Omit<OutgoingSend, "mode">) {
	const body = pruneInline(draftHtml(draft) ?? "", attachments);
	return {
		draft: {
			...draft,
			text: draftBody(draft),
			html: body.html || undefined,
			quote: undefined,
			attachments: body.attachments.map(({ filename, contentType, contentBase64, cid }) => ({
				filename,
				contentType,
				contentBase64,
				...(cid ? { cid } : {}),
			})),
		},
		draftUid,
	};
}

/**
 * A best-effort guard: if a save is ever rejected for its size, say so
 * plainly. Not seen to fire on Next 16.4.2, where an over-limit action is
 * retried instead of rejected; compose's own size check (sendProblem) is what
 * keeps such a message from being saved at all.
 */
export function plainSizeError(err: unknown): Error {
	const message = err instanceof Error ? err.message : String(err);
	if (/body exceeded|\b413\b|payload too large|entity too large/i.test(message)) return tooBigToSend();
	return err instanceof Error ? err : new Error(message);
}

export function forgetLocalCopy(account: string) {
	try {
		localStorage.removeItem(composeAutosaveKey(account));
	} catch {
		/* ignore */
	}
}

function readRecords(): StoredSend[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
		return Array.isArray(parsed) ? (parsed as StoredSend[]) : [];
	} catch {
		return [];
	}
}

function writeRecords(records: StoredSend[]) {
	try {
		if (records.length) localStorage.setItem(PENDING_KEY, JSON.stringify(records));
		else localStorage.removeItem(PENDING_KEY);
	} catch {
		/* quota or blocked storage: the send itself still goes */
	}
}

// Each pending send holds a Web Lock until it settles. The browser drops the
// locks of a closed tab, so a free lock on page load means its sender is gone.
const releases = new Map<string, () => void>();
const settledEarly = new Set<string>();

function holdLock(id: string) {
	if (typeof navigator === "undefined" || !navigator.locks) return;
	void navigator.locks.request(lockName(id), () => {
		if (settledEarly.delete(id)) return;
		return new Promise<void>((resolve) => releases.set(id, resolve));
	});
}

function releaseLock(id: string) {
	const release = releases.get(id);
	if (release) {
		releases.delete(id);
		release();
	} else settledEarly.add(id);
}

const shared: { qc: QueryClient | null } = { qc: null };

let restoring = false;
const reopenOnBind = new Map<string, OutgoingSend>();

type Returned = OutgoingSend & { account?: string };

/** Back into compose with everything it had. False when it went to another mailbox's compose. */
function reopen(send: Returned): boolean {
	if (send.account && send.account !== boundAccount()) {
		parkCompose(send.account, {
			mode: send.mode,
			draft: send.draft,
			draftUid: send.draftUid,
			attachments: send.attachments,
			resendOf: send.resendOf,
		});
		void queue.flush();
		return false;
	}
	restoring = true;
	try {
		const store = useComposeStore.getState();
		store.openCompose(send.mode, send.draft, {
			draftUid: send.draftUid,
			signature: false,
			attachments: send.attachments,
			resendOf: send.resendOf,
			unsaved: true,
		});
	} finally {
		restoring = false;
	}
	return true;
}

const goThere = (account: string) => ({ label: "Go there", onClick: () => requestSwitch(account) });

const fromLine = (send: QueuedSend) => (send.from ? `From ${send.from}` : undefined);
const LEAVING_MS = 60_000;
let askedToLeaveAt = -Infinity;
const cancelAsked = new Set<string>();
const heldBack = new Map<string, AbortController>();

function showSending(send: QueuedSend, id: string) {
	toast.loading(heldBack.has(id) ? "Waiting for a connection…" : "Sending…", {
		id,
		duration: Infinity,
		description: fromLine(send),
		action: {
			label: "Cancel",
			onClick: (event) => {
				event.preventDefault();
				cancelSending(send, id);
			},
		},
	});
}

async function holdWhileOffline(send: QueuedSend, id: string) {
	if (!waitsForConnection()) return;
	const hold = new AbortController();
	heldBack.set(id, hold);
	showSending(send, id);
	try {
		await untilReachable(hold.signal);
	} finally {
		heldBack.delete(id);
	}
	showSending(send, id);
}

const CHECK_SENT = "Check Sent before you send it again.";

function reportUnsent(send: QueuedSend, id: string, title: string, unsure: boolean) {
	const show = unsure ? toast : toast.error;
	if (composeOpenFor(send.account)) {
		show(title, {
			id,
			duration: Infinity,
			description: unsure ? CHECK_SENT : "Your message wasn't sent.",
			action: {
				label: "Reopen",
				onClick: () => {
					if (send.account === boundAccount()) return void reopen(send);
					reopenOnBind.set(send.account, send);
					requestSwitch(send.account);
				},
			},
		});
	} else if (reopen(send)) {
		show(title, {
			id,
			duration: unsure ? Infinity : 6000,
			description: unsure ? `It's back in compose. ${CHECK_SENT}` : "Your message is back in compose.",
			action: undefined,
		});
	} else {
		show(title, {
			id,
			duration: Infinity,
			description: `${unsure ? "It's" : "Your message is"} back in compose in ${send.email}.${unsure ? ` ${CHECK_SENT}` : ""}`,
			action: goThere(send.account),
		});
	}
}

function backInCompose(send: QueuedSend, id: string) {
	if (reopen(send)) toast("Not sent", { id, duration: 3000, action: undefined, description: "It's back in compose." });
	else {
		toast("Not sent", {
			id,
			duration: 8000,
			action: goThere(send.account),
			description: `It's back in compose in ${send.email}.`,
		});
	}
}

const queue = createSendQueue<QueuedSend>({
	delayMs: () => getPref("mail.undoSend"),
	leaving: () => Date.now() - askedToLeaveAt < LEAVING_MS,
	send: async (send, id) => {
		await holdWhileOffline(send, id);
		const receipt = await postSend(send.account, { ...toOutgoing(send), sendId: id, resendOf: send.resendOf });
		send.reminder = receipt.reminder;
	},
	cancel: (send, id) => {
		const held = heldBack.get(id);
		if (held) return held.abort();
		void fetch("/api/mail/send/cancel", {
			method: "POST",
			headers: withAccount(send.account, { "Content-Type": "application/json" }),
			body: JSON.stringify({ id }),
			keepalive: true,
		}).catch(() => undefined);
	},
	persist: {
		save: (id, send, until) => {
			const record: StoredSend = {
				id,
				until,
				mode: send.mode,
				draft: send.draft,
				draftUid: send.draftUid,
				files: send.attachments.length,
				account: send.account,
				resendOf: send.resendOf,
			};
			writeRecords([...readRecords().filter((r) => r.id !== id), record]);
			holdLock(id);
		},
		sending: (id) => writeRecords(readRecords().map((r) => (r.id === id ? { ...r, sending: true } : r))),
		remove: (id) => {
			writeRecords(readRecords().filter((r) => r.id !== id));
			releaseLock(id);
		},
	},
	onSending: showSending,
	onCancelled: (send, id) => {
		cancelAsked.delete(id);
		backInCompose(send, id);
	},
	onSent: (send, id) => {
		const reminder = send.reminder;
		const tooLate = cancelAsked.delete(id);
		// Same id as the countdown, whose duration: Infinity would carry over.
		toast.success("Message sent", {
			id,
			duration: 4000,
			action: undefined,
			description: reminder?.ok
				? `Reminder set for ${dueLabel(reminder.dueAt)}, if no one replies.`
				: tooLate
					? "It had already gone when you cancelled."
					: undefined,
		});
		// The message went; only the reminder didn't stick.
		if (reminder && !reminder.ok) toast.error(reminder.error, { description: reminder.hint });
		if (reminder?.ok) void shared.qc?.invalidateQueries({ queryKey: qk.followUps(send.email) });
		// A new compose may be writing its own local copy by now.
		if (!composeOpenFor(send.account)) forgetLocalCopy(send.account);
		const mail = shared.qc ? mailInvalidator(shared.qc, send.email) : null;
		if (send.draftUid) void mail?.invalidateMessages(send.draftsFolder ?? undefined);
		void mail?.invalidateFolders();
	},
	onFailed: (send, err, id) => {
		cancelAsked.delete(id);
		const unsure = err instanceof SendUnsure;
		if (unsure) {
			send.resendOf ??= id;
			const mail = shared.qc ? mailInvalidator(shared.qc, send.email) : null;
			void mail?.invalidateMessages();
			void mail?.invalidateFolders();
		}
		reportUnsent(send, id, err instanceof Error ? err.message : "Send failed", unsure);
	},
});

export function sendWaitingNow(): Promise<void> {
	return queue.flush();
}

export function mailWaitsForUndo(): boolean {
	return queue.anyWaiting();
}

function undoSend(id: string) {
	const send = queue.undo(id);
	if (send) backInCompose(send, id);
}

function cancelSending(send: QueuedSend, id: string) {
	if (!queue.cancel(id)) return;
	cancelAsked.add(id);
	toast.loading("Cancelling…", { id, duration: Infinity, description: fromLine(send), action: undefined });
}

function showCountdown(id: string, until: number, description: string | undefined) {
	const render = () => {
		const left = Math.ceil((until - Date.now()) / 1000);
		if (left <= 0 || !queue.isWaiting(id)) return false;
		toast(`Sending in ${left}s`, {
			id,
			duration: Infinity,
			description,
			action: { label: "Undo", onClick: () => undoSend(id) },
		});
		return true;
	};
	if (!render()) return;
	const tick = setInterval(() => {
		if (!render()) clearInterval(tick);
	}, 1000);
}

/** A tab that closed mid-send left its message behind: bring it back, unsent, in its own mailbox. */
async function recoverOrphans(account: string) {
	const records = readRecords().filter((r) => !r.account || r.account === account);
	if (records.length === 0) return;
	let held = new Set<string>();
	try {
		const snapshot = await navigator.locks?.query();
		held = new Set((snapshot?.held ?? []).map((l) => l.name ?? ""));
	} catch {
		/* no Web Locks: every record counts as left behind */
	}
	const { restore } = pickOrphan(records, (id) => held.has(lockName(id)));
	if (!restore) return;
	writeRecords(readRecords().filter((r) => r.id !== restore.id));
	const open = composeOpenFor(account);
	// The files lived only in that tab. Forget the Drafts copy too, so a save
	// doesn't replace the server copy that still has them.
	const back: Returned = {
		account,
		mode: restore.mode,
		draft: restore.draft,
		draftUid: restore.files ? undefined : restore.draftUid,
		attachments: [],
		resendOf: restore.files ? undefined : (restore.resendOf ?? (restore.sending ? restore.id : undefined)),
	};
	const unsure = restore.sending || restore.resendOf;
	const title = unsure ? "This message may have been sent" : "Your message wasn't sent";
	const description = unsure
		? restore.files
			? "Check Sent before you send it again, and add the files again."
			: CHECK_SENT
		: restore.files
			? "Add the files again before you send it."
			: "It's back in compose.";
	if (open) {
		toast(title, {
			description,
			duration: Infinity,
			action: { label: "Open", onClick: () => void (boundAccount() === account && reopen(back)) },
		});
	} else {
		reopen(back);
		toast(title, { description, duration: 10_000 });
	}
}

let listening = false;

function listenOnce() {
	if (listening || typeof window === "undefined") return;
	listening = true;
	// Leaving now would drop a send that's waiting, or cut one off mid-way.
	window.addEventListener("beforeunload", (e) => {
		askedToLeaveAt = Date.now();
		if (queue.pending() === 0) return;
		e.preventDefault();
		e.returnValue = "";
	});
	onPageStop(() => void queue.flush());
	// One compose at a time: opening another sends the waiting one now, so
	// Undo can never write over the new message.
	useComposeStore.subscribe((state, prev) => {
		if (state.open && !prev.open && !restoring && !isComposeBinding()) void queue.flush();
	});
	onAccountBind((next) => {
		const waiting = reopenOnBind.get(next);
		if (!waiting) return;
		reopenOnBind.delete(next);
		queueMicrotask(() => reopen(waiting));
	});
}

/**
 * Send with an undo window (Settings → Mail → Undo Send). Compose closes at
 * once; a countdown toast offers Undo, which reopens it with its files. Off
 * sends straight away through the same path.
 */
export function useUndoSend({ draftsFolder }: { draftsFolder: string | null }) {
	const queryClient = useQueryClient();
	const { email, key: account } = useAccount();
	const several = useAccounts().accounts.length > 1;

	React.useEffect(() => {
		shared.qc = queryClient;
		listenOnce();
		void recoverOrphans(account);
	}, [queryClient, account]);

	return React.useCallback(
		(send: OutgoingSend) => {
			shared.qc = queryClient;
			const queued: QueuedSend = { ...send, account, email, draftsFolder, from: several ? email : undefined };
			const { id, until } = queue.defer(queued);
			showCountdown(id, until, fromLine(queued));
		},
		[queryClient, draftsFolder, account, email, several],
	);
}
