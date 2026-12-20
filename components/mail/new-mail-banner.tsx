"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { create } from "zustand";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MailOpen, Trash2, X } from "lucide-react";
import { SenderAvatar } from "@/components/mail/mail-row";
import { useAccounts } from "@/components/providers/account-provider";
import { setFlagsAction } from "@/lib/actions/mail";
import { useDeepTriageMap } from "@/hooks/use-deep-triage";
import { useDeferredMailAction } from "@/hooks/use-deferred-mail-action";
import { mailInvalidator, useSetFlags } from "@/hooks/use-mail";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNewMail } from "@/hooks/use-new-mail";
import { useSystemNotice } from "@/hooks/use-system-notice";
import { usePref } from "@/lib/prefs/store";
import { onOtherArrivals, type MailboxTag } from "@/lib/mail/other-mail";
import { answerFocusAsks } from "@/lib/notify/web";
import { noticesRead } from "@/lib/notify/read";
import { ofKinds } from "@/lib/mail/split-inbox";
import { useComposeStore } from "@/lib/store/compose";
import type { NotifyBannerPosition } from "@/lib/prefs/schema";
import type { MailSummary } from "@/lib/mail/types";
import { cn } from "@/lib/utils";

const DISMISS_MS = 8000;
const MAX_HELD = 50;

export type Dock = "none" | "pill" | "window";

/** Whether the new-mail banner is up; the follow-up banner waits its turn in the same corner. */
export const useNewMailShowing = create<{ showing: boolean }>(() => ({ showing: false }));

/**
 * Below md the banner spans the width above the tab bar; from md it sits in its
 * corner, clear of the nav rail. Bottom corners step around the compose dock,
 * which lives bottom-right (and its pill spans the width on phones).
 */
export function placement(position: NotifyBannerPosition, dock: Dock): string {
	const [v, h] = position.split("-") as ["top" | "bottom", "left" | "right"];
	if (v === "top") {
		return cn("top-[calc(0.75rem+var(--safe-t))] md:top-[calc(1.5rem+var(--safe-t))]", h === "left" ? "md:right-auto md:left-[calc(84px+1.5rem)]" : "md:left-auto md:right-6");
	}
	return cn(
		dock === "pill" ? "bottom-[calc(9.5rem+var(--safe-b))]" : "bottom-[calc(92px+var(--safe-b))]",
		dock === "pill" && h === "right" ? "md:bottom-[calc(5.25rem+var(--safe-b))]" : "md:bottom-[calc(1.5rem+var(--safe-b))]",
		h === "left"
			? "md:right-auto md:left-[calc(84px+1.5rem)]"
			: dock === "window"
				? "md:left-auto md:right-[min(33rem,calc(100vw-23.5rem))]"
				: "md:left-auto md:right-6",
	);
}

function senderName(m: MailSummary) {
	return m.from.name || m.from.address;
}

type Held = MailSummary & { mailbox?: MailboxTag };

const heldKey = (m: Held) => `${m.mailbox?.key ?? ""}:${m.uid}`;

function hold(prev: Held[], arrivals: Held[]): Held[] {
	const seen = new Set(arrivals.map(heldKey));
	return [...arrivals, ...prev.filter((m) => !seen.has(heldKey(m)))].slice(0, MAX_HELD);
}

async function markReadIn(client: QueryClient, mailbox: MailboxTag, m: MailSummary) {
	noticesRead(mailbox.key, m.folder, [m.uid]);
	const res = await setFlagsAction(mailbox.key, { folder: m.folder, uids: [m.uid], seen: true }).catch(() => null);
	if (!res || !res.ok) {
		toast.error(res && !res.ok ? res.error : "Could not mark it as read");
		return;
	}
	const mail = mailInvalidator(client, mailbox.email);
	void mail.invalidateMessages(m.folder);
	void mail.invalidateFolders();
}

const ACTION =
	"inline-flex items-center gap-1.5 rounded-pill px-2 py-1 font-medium text-foreground outline-none transition-colors hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:text-ink-2";

/** Pops up when unread mail lands in the Inbox, anywhere in the app. */
export function NewMailBanner() {
	const router = useRouter();
	const { switchTo } = useAccounts();
	const position = usePref("notify.bannerPosition");
	const kinds = usePref("notify.kinds");
	const notifySystem = useSystemNotice();
	const deep = useDeepTriageMap();
	const desktop = useMediaQuery("(min-width: 48rem)");
	const compose = useComposeStore((s) => (!s.open ? "closed" : s.minimized ? "pill" : s.maximized ? "max" : "window"));
	const [held, setHeld] = React.useState<Held[]>([]);
	const [paused, setPaused] = React.useState(false);

	useNewMail((all) => {
		const arrivals = ofKinds(all, kinds, deep);
		if (!arrivals.length) return;
		setHeld((prev) => hold(prev, arrivals));
		notifySystem(arrivals);
	});

	React.useEffect(() => answerFocusAsks(), []);

	React.useEffect(
		() => onOtherArrivals(({ mailbox, messages }) => setHeld((prev) => hold(prev, messages.map((m) => ({ ...m, mailbox }))))),
		[],
	);

	// A full-screen draft would be covered: hold the news until it's out of the way.
	const covered = compose === "max" || (compose === "window" && !desktop);
	const dock: Dock = compose === "pill" ? "pill" : compose === "window" ? "window" : "none";
	const latest = held[0];
	const visible = Boolean(latest) && !covered;

	React.useEffect(() => {
		useNewMailShowing.setState({ showing: visible });
		return () => useNewMailShowing.setState({ showing: false });
	}, [visible]);

	React.useEffect(() => {
		if (!visible || paused) return;
		// A fresh arrival restarts the clock: `held` changes identity.
		const timer = window.setTimeout(() => setHeld([]), DISMISS_MS);
		return () => window.clearTimeout(timer);
	}, [visible, paused, held]);

	const dismiss = () => {
		setHeld([]);
		setPaused(false);
	};

	const go = (href: string, mailbox?: MailboxTag) => {
		dismiss();
		if (mailbox) switchTo(mailbox.key, href);
		else router.push(href);
	};

	const client = useQueryClient();
	const setFlags = useSetFlags();
	const { defer } = useDeferredMailAction();

	const settle = (m: Held) => {
		const rest = held.filter((h) => heldKey(h) !== heldKey(m));
		setHeld(rest);
		if (!rest.length) setPaused(false);
	};

	const markRead = (m: Held) => {
		settle(m);
		if (m.mailbox) void markReadIn(client, m.mailbox, m);
		else setFlags.mutate({ folder: m.folder, uids: [m.uid], seen: true });
	};

	const trash = (m: Held) => {
		settle(m);
		defer(
			{ kind: "trash", folder: m.folder, uids: [m.uid] },
			{ owner: m.mailbox ? { account: m.mailbox.key, email: m.mailbox.email } : undefined },
		);
	};

	const top = position.startsWith("top");
	const more = held.length - 1;

	return (
		<>
			<p role="status" className="sr-only">
				{visible && latest
					? `${held.length > 1 ? `${held.length} new messages. Latest` : "New message"}${latest.mailbox ? ` in ${latest.mailbox.email}` : ""} from ${senderName(latest)}: ${latest.subject}`
					: ""}
			</p>
			<AnimatePresence>
				{visible && latest && (
					<motion.section
						key="new-mail"
						aria-label="New mail"
						initial={{ opacity: 0, y: top ? -12 : 12, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1 }}
						exit={{ opacity: 0, y: top ? -8 : 8, transition: { duration: 0.16 } }}
						transition={{ type: "spring", stiffness: 420, damping: 34 }}
						onPointerEnter={() => setPaused(true)}
						onPointerLeave={() => setPaused(false)}
						onFocus={() => setPaused(true)}
						onBlur={(e) => {
							if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
						}}
						onKeyDown={(e) => {
							if (e.key === "Escape") dismiss();
						}}
						className={cn(
							"fixed right-3 left-3 z-50 overflow-hidden rounded-card bg-sheet text-foreground shadow-lift ring-1 ring-border md:w-[22rem] dark:glass dark:ring-0",
							placement(position, dock),
						)}
					>
						{/* Nebula: tint inside the glass so the text holds up over the white email paper. */}
						<span aria-hidden className="pointer-events-none absolute inset-0 dark:bg-background/50" />
						<button
							type="button"
							onClick={() => go(`/mail?uid=${encodeURIComponent(latest.uid)}`, latest.mailbox)}
							className="relative flex w-full items-start gap-3 p-3.5 pr-11 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.04] dark:hover:bg-foreground/[0.05]"
						>
							<SenderAvatar name={latest.from.name} address={latest.from.address} />
							<span className="min-w-0 flex-1 leading-snug">
								<span className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-ink-2 uppercase">
									<span aria-hidden className="size-1.5 shrink-0 rounded-full bg-signal" />
									<span className="shrink-0">New mail</span>
									{latest.mailbox && <span className="truncate normal-case tracking-normal">· {latest.mailbox.email}</span>}
								</span>
								<span className="mt-1 block truncate text-sm font-semibold">{senderName(latest)}</span>
								<span className="block truncate text-sm">{latest.subject || "(no subject)"}</span>
								{latest.preview && (
									<span className="mt-0.5 block truncate text-xs text-ink-2">{latest.preview}</span>
								)}
							</span>
						</button>
						<button
							type="button"
							onClick={dismiss}
							aria-label="Dismiss"
							className="absolute top-2.5 right-2.5 inline-flex size-7 items-center justify-center rounded-full text-ink-2 outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
						>
							<X />
						</button>
						<div className="relative flex items-center gap-0.5 border-t border-border px-1.5 py-1.5 text-xs text-ink-2 dark:border-glass-border">
							<button type="button" onClick={() => markRead(latest)} className={ACTION}>
								<MailOpen aria-hidden />
								Mark as read
							</button>
							<button type="button" onClick={() => trash(latest)} className={ACTION}>
								<Trash2 aria-hidden />
								Trash
							</button>
							{more > 0 && (
								<>
									<span className="ml-auto px-1 tabular">+{more} more</span>
									<button type="button" onClick={() => go("/mail", latest.mailbox)} className={ACTION}>
										View inbox
									</button>
								</>
							)}
						</div>
					</motion.section>
				)}
			</AnimatePresence>
		</>
	);
}
