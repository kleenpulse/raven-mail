"use client";

import * as React from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAccount } from "@/components/providers/account-provider";
import { getJson, mailInvalidator, sendJson, useFolders } from "@/hooks/use-mail";
import { useResumeDraft } from "@/hooks/use-resume-draft";
import { boundAccount } from "@/lib/account-bind";
import { requestSwitch } from "@/lib/account-pick";
import { ApiError, toApiError } from "@/lib/api-error";
import { dueLabel } from "@/lib/follow-ups/when";
import { resolveSpecialFolder } from "@/lib/mail/folders";
import { qk } from "@/lib/query-keys";
import type { ScheduledList, ScheduledView, SendOutcome, SentScheduled } from "@/lib/scheduled/types";
import { CHECK_MS, lateLabel, needsRun, problemText, sendAtLabelWithZone, sendNowFailure } from "@/lib/scheduled/when";
import { showScheduled } from "@/lib/store/scheduled-ui";

export const SEND_LATER = Boolean(process.env.RAVEN_DESKTOP_BUILD);

const ATTENTION = new Set<ScheduledView["state"]>(["late", "held", "unreadable"]);
const announced = new Set<string>();

export function needsYou(item: Pick<ScheduledView, "state">): boolean {
	return ATTENTION.has(item.state);
}

export function useScheduled() {
	const { email, key: account } = useAccount();
	return useQuery({
		queryKey: qk.scheduled(email),
		queryFn: async ({ signal }) => (await getJson<ScheduledList>(account, "/api/scheduled", signal)).items,
		enabled: SEND_LATER,
		staleTime: 60_000,
		retry: (count, err) => count < 2 && !(err instanceof ApiError && !err.retryable),
	});
}

function report(err: unknown) {
	const e = toApiError(err);
	toast.error(e.message, { description: e.hint });
}

const titleOf = (mail: { subject: string; to: string }) => `${mail.subject || "(no subject)"}, to ${mail.to || "no one"}`;

function announceSent(client: QueryClient, mailbox: { email: string; key: string }, sent: SentScheduled) {
	const other = boundAccount() !== mailbox.key;
	const late = lateLabel(sent.lateMs);
	const parts = [titleOf(sent), late && `Sent ${late}, because Raven was not running at its time.`, other && `From ${mailbox.email}.`];
	toast.success("Scheduled message sent", { description: parts.filter(Boolean).join(" "), duration: late ? 12_000 : 6000 });
	const mail = mailInvalidator(client, mailbox.email);
	void mail.invalidateMessages();
	void mail.invalidateFolders();
	if (sent.reminder?.ok) {
		void client.invalidateQueries({ queryKey: qk.followUps(mailbox.email) });
		toast(`Reminder set for ${dueLabel(sent.reminder.dueAt)}, if no one replies.`);
	} else if (sent.reminder) toast.error(sent.reminder.error, { description: sent.reminder.hint });
}

function announceHeld(mailbox: { email: string; key: string }, item: ScheduledView) {
	const mark = `${item.id}|${item.state}|${item.problem ?? ""}`;
	if (announced.has(mark)) return;
	announced.add(mark);
	const other = boundAccount() !== mailbox.key;
	toast.error(item.problem === "unsure" ? "A scheduled message may not have been sent" : "A scheduled message was not sent", {
		id: `scheduled-${item.id}`,
		duration: Infinity,
		description: [titleOf(item), problemText(item), other && `In ${mailbox.email}.`].filter(Boolean).join(" "),
		action: {
			label: "Review",
			onClick: () => {
				if (other) requestSwitch(mailbox.key);
				showScheduled();
			},
		},
	});
}

export function useScheduledRunner(): void {
	const queryClient = useQueryClient();
	const { email, key } = useAccount();
	const busy = React.useRef(false);
	const started = React.useRef(false);

	const tick = React.useCallback(async () => {
		if (busy.current) return;
		const items = queryClient.getQueryData<ScheduledView[]>(qk.scheduled(email));
		if (started.current && !(items && needsRun(items, new Date()))) return;
		busy.current = true;
		try {
			const result = await sendJson<ScheduledList>(key, "POST", "/api/scheduled");
			started.current = true;
			queryClient.setQueryData(qk.scheduled(email), result.items);
			for (const sent of result.sent) announceSent(queryClient, { email, key }, sent);
			for (const item of result.items) if (needsYou(item)) announceHeld({ email, key }, item);
		} catch {
			return;
		} finally {
			busy.current = false;
		}
	}, [queryClient, email, key]);

	React.useEffect(() => {
		if (!SEND_LATER) return;
		started.current = false;
		const wake = () => void tick();
		wake();
		const timer = setInterval(wake, CHECK_MS);
		window.addEventListener("online", wake);
		window.addEventListener("focus", wake);
		document.addEventListener("visibilitychange", wake);
		return () => {
			clearInterval(timer);
			window.removeEventListener("online", wake);
			window.removeEventListener("focus", wake);
			document.removeEventListener("visibilitychange", wake);
		};
	}, [tick]);
}

export function useScheduledActions() {
	const queryClient = useQueryClient();
	const { email, key: account } = useAccount();
	const { data: folders } = useFolders();
	const resume = useResumeDraft();
	const draftsFolder = resolveSpecialFolder(folders ?? [], "\\Drafts");

	const refresh = React.useCallback(() => queryClient.invalidateQueries({ queryKey: qk.scheduled(email) }), [queryClient, email]);
	const forget = React.useCallback(
		(id: string) => {
			queryClient.setQueryData<ScheduledView[]>(qk.scheduled(email), (list) => list?.filter((item) => item.id !== id));
			toast.dismiss(`scheduled-${id}`);
		},
		[queryClient, email],
	);

	const sendNow = React.useCallback(
		async (item: ScheduledView): Promise<boolean> => {
			try {
				const outcome = await sendJson<SendOutcome>(account, "PATCH", "/api/scheduled", { id: item.id, action: "send" });
				if (outcome.kind === "sent") {
					forget(item.id);
					announceSent(queryClient, { email, key: account }, { ...outcome.sent, lateMs: 0 });
					return true;
				}
				if (outcome.kind === "kept") {
					toast.error("Not sent", { description: sendNowFailure(item.state, outcome.problem) });
				}
				return false;
			} catch (err) {
				report(err);
				return false;
			} finally {
				void refresh();
			}
		},
		[account, email, forget, queryClient, refresh],
	);

	const reschedule = React.useCallback(
		async (item: ScheduledView, at: Date): Promise<boolean> => {
			try {
				const saved = await sendJson<ScheduledView>(account, "PATCH", "/api/scheduled", {
					id: item.id,
					action: "reschedule",
					sendAt: at.toISOString(),
				});
				toast.dismiss(`scheduled-${item.id}`);
				toast.success(`Scheduled for ${sendAtLabelWithZone(saved.dueAt)}`);
				return true;
			} catch (err) {
				report(err);
				return false;
			} finally {
				void refresh();
			}
		},
		[account, refresh],
	);

	const toDrafts = React.useCallback(
		async (item: Pick<ScheduledView, "id">, { open = false }: { open?: boolean } = {}): Promise<boolean> => {
			try {
				const { draftUid } = await sendJson<{ draftUid?: string }>(account, "PATCH", "/api/scheduled", { id: item.id, action: "to-drafts" });
				forget(item.id);
				const mail = mailInvalidator(queryClient, email);
				void mail.invalidateMessages(draftsFolder ?? undefined);
				void mail.invalidateFolders();
				if (open && draftUid && draftsFolder) await resume(draftsFolder, draftUid);
				else toast("Not scheduled any more", { description: "The message is in Drafts." });
				return true;
			} catch (err) {
				report(err);
				void refresh();
				return false;
			}
		},
		[account, draftsFolder, email, forget, queryClient, refresh, resume],
	);

	const remove = React.useCallback(
		async (item: ScheduledView): Promise<boolean> => {
			try {
				await sendJson(account, "DELETE", `/api/scheduled?${new URLSearchParams({ id: item.id })}`);
				forget(item.id);
				toast("Scheduled message deleted");
				return true;
			} catch (err) {
				report(err);
				void refresh();
				return false;
			}
		},
		[account, forget, refresh],
	);

	return { sendNow, reschedule, toDrafts, remove, refresh };
}
