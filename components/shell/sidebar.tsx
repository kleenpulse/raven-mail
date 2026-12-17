"use client";

import * as React from "react";
import {
	Archive,
	Bookmark,
	FilePen,
	Inbox,
	Send,
	ShieldAlert,
	Star,
	Trash2,
	type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Tip, Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { TAB_SPRING } from "@/lib/motion";
import { useFolders } from "@/hooks/use-mail";
import { useAccount } from "@/components/providers/account-provider";
import { AutoScroll } from "@/components/ui/auto-scroll";
import { FolderSkeleton } from "@/components/mail/skeletons";
import type { MailFolder } from "@/lib/mail/types";

const QUICK_FOLDERS: {
	role: NonNullable<MailFolder["specialUse"]>;
	label: string;
	icon: LucideIcon;
}[] = [
	{ role: "\\Inbox", label: "Inbox", icon: Inbox },
	{ role: "\\Sent", label: "Sent", icon: Send },
	{ role: "\\Drafts", label: "Drafts", icon: FilePen },
	{ role: "\\Archive", label: "Archive", icon: Archive },
	{ role: "\\Junk", label: "Junk", icon: ShieldAlert },
	{ role: "\\Trash", label: "Trash", icon: Trash2 },
];

/** Provider labels with no IMAP special-use flag (Gmail's [Gmail]/Starred etc.), matched by name. */
const LABEL_ICONS: Record<string, LucideIcon> = {
	starred: Star,
	important: Bookmark,
};

function findFolder(
	folders: MailFolder[],
	role: MailFolder["specialUse"],
	path?: string,
): MailFolder | undefined {
	return path
		? (folders.find((f) => f.path === path) ??
				folders.find((f) => f.specialUse === role))
		: folders.find((f) => f.specialUse === role);
}

/** Unread wins (signal ink); otherwise the folder's total, quietly. */
function FolderCount({ folder, active }: { folder?: MailFolder; active: boolean }) {
	if (!folder) return null;
	const unread = folder.unread > 0;
	const value = unread ? folder.unread : folder.total;
	if (value <= 0) return null;
	return (
		<Tip
			label={unread ? `${value} unread` : `${value} messages`}
			render={
				<span
					className={cn(
						"font-mono text-[11px] tabular",
						active
							? "text-sidebar-primary-foreground/75"
							: unread
								? "font-semibold text-signal-ink"
								: "text-ink-2",
					)}
				/>
			}
		>
			{value}
			<span className="sr-only">{unread ? " unread" : " messages"}</span>
		</Tip>
	);
}

const itemClass = (active: boolean) =>
	cn(
		"group relative isolate flex h-10 w-full items-center gap-3 rounded-pill pr-4 pl-3 text-[13.5px] outline-none transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-ring",
		active
			? "font-medium text-sidebar-primary-foreground"
			: "text-ink-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
	);

/** The active folder's pill; one per sidebar, springing between rows (Shadow Garden pill-tabs). */
function ActivePill({ layoutId }: { layoutId: string }) {
	return (
		<motion.span
			layoutId={layoutId}
			aria-hidden
			transition={TAB_SPRING}
			className="absolute inset-0 -z-10 rounded-pill bg-sidebar-primary dark:shadow-glow"
		/>
	);
}

const COPIED_RESET_MS = 1800;

function AccountFooter({
	email,
	provider,
	status,
}: {
	email: string;
	provider: string;
	status: { dot: string; label: string };
}) {
	const [copiedEmail, setCopiedEmail] = React.useState<string | null>(null);
	const [tipOpen, setTipOpen] = React.useState(false);
	const timerRef = React.useRef<number | null>(null);
	const copied = copiedEmail === email;

	React.useEffect(() => {
		return () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		};
	}, []);

	async function handleCopy() {
		const ok = await copyToClipboard(email);
		if (!ok) {
			toast.error("Couldn't copy email address");
			return;
		}
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		setCopiedEmail(email);
		timerRef.current = window.setTimeout(() => {
			setCopiedEmail(null);
			timerRef.current = null;
		}, COPIED_RESET_MS);
		toast.success("Email address copied", { description: email });
	}

	return (
		<div className="mx-4 mb-4 flex items-center gap-3 border-t border-border px-3 pt-4 dark:border-glass-border">
			<Tip label={status.label} render={<span className={cn("size-2 shrink-0 rounded-full", status.dot)} />} />
			<span className="sr-only">{status.label}.</span>
			<Tooltip
				open={tipOpen}
				onOpenChange={(next, details) => {
					if (details.reason === "trigger-press") return;
					setTipOpen(next);
				}}
			>
				<TooltipTrigger
					render={
						<button
							type="button"
							onClick={() => void handleCopy()}
							aria-label={copied ? `Copied ${email}` : `Copy ${email}`}
							className="min-w-0 flex-1 cursor-pointer rounded-md text-left leading-tight outline-none focus-visible:ring-2 focus-visible:ring-ring"
						/>
					}
				>
					<span className="block truncate text-[12.5px] text-foreground">{email}</span>
					<span className="readout mt-1 block truncate">{provider}</span>
				</TooltipTrigger>
				<TooltipContent side="top">{copied ? "Copied" : "Click to copy"}</TooltipContent>
			</Tooltip>
		</div>
	);
}

export function Sidebar({
	folder,
	onSelectFolder,
	className,
}: {
	folder: string;
	onSelectFolder: (path: string) => void;
	className?: string;
}) {
	const { data: folders, isPending, isError, fetchStatus, error } = useFolders();
	const account = useAccount();
	const pillId = React.useId();

	const specialPaths = React.useMemo(() => {
		const map = new Map<string, string>();
		for (const role of [
			"\\Inbox",
			"\\Sent",
			"\\Drafts",
			"\\Archive",
			"\\Junk",
			"\\Trash",
		] as const) {
			const found = folders?.find((f) => f.specialUse === role);
			if (found) map.set(role, found.path);
		}
		return map;
	}, [folders]);

	const others = React.useMemo(() => {
		if (!folders) return [];
		const special = new Set(specialPaths.values());
		return folders.filter(
			(f) => !special.has(f.path) && f.path.toUpperCase() !== "INBOX",
		);
	}, [folders, specialPaths]);

	// Paused beats error: a failed query waiting on the connection is still status "error".
	const status =
		fetchStatus === "paused"
			? { dot: "bg-ink-3", label: "Waiting for a connection" }
			: isError
				? { dot: "bg-critical", label: "Mailbox unreachable" }
				: isPending
					? { dot: "bg-ink-3", label: "Connecting to mailbox" }
					: { dot: "bg-ok", label: "Mailbox connected" };

	return (
		<aside
			className={cn(
				"flex h-full w-full flex-col bg-band text-sidebar-foreground",
				className,
			)}
		>
			{/* Brand + app nav live in the rail; this column is mail-only. */}
			<div className="flex h-16 shrink-0 items-center px-7">
				<h2 className="font-display text-[22px] leading-none tracking-[-0.01em]">Mail</h2>
			</div>

			<AutoScroll className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
				<nav aria-label="Folders">
					<p className="readout px-3 pt-2 pb-2">Folders</p>

					{isPending && <FolderSkeleton />}

					{/* Folders already on screen stay; the status dot says the refresh failed. */}
					{isError && !folders && (
						<p role="alert" className="px-3 py-2 text-xs leading-relaxed text-destructive">
							{error instanceof Error ? error.message : "Failed to load folders"}
						</p>
					)}

					{folders && (
						<ul className="space-y-0.5">
							{QUICK_FOLDERS.map((item) => {
								const path = specialPaths.get(item.role);
								if (!path && item.role !== "\\Inbox") return null;
								const active =
									path === folder ||
									(!path && folder === "INBOX" && item.role === "\\Inbox");
								const resolved = path ?? "INBOX";
								const Icon = item.icon;
								return (
									<li key={item.role}>
										<button
											type="button"
											onClick={() => onSelectFolder(resolved)}
											aria-current={active ? "true" : undefined}
											className={itemClass(active)}
										>
											{active && <ActivePill layoutId={pillId} />}
											<Icon aria-hidden className="size-4 shrink-0" />
											<span className="flex-1 truncate text-left">{item.label}</span>
											<FolderCount folder={findFolder(folders, item.role, path)} active={active} />
										</button>
									</li>
								);
							})}
						</ul>
					)}

					{others.length > 0 && (
						<>
							<p className="readout px-3 pt-6 pb-2">Labels</p>
							<ul className="space-y-0.5">
								{others.map((f) => {
									const active = f.path === folder;
									const LabelIcon = LABEL_ICONS[f.name.toLowerCase()];
									return (
										<li key={f.path}>
											<Tip
												label={f.path}
												type="button"
												onClick={() => onSelectFolder(f.path)}
												aria-current={active ? "true" : undefined}
												className={itemClass(active)}
											>
												{active && <ActivePill layoutId={pillId} />}
												{LabelIcon ? (
													<LabelIcon aria-hidden className="size-4 shrink-0" />
												) : (
													<span aria-hidden className="grid size-4 shrink-0 place-items-center">
														<span
															className={cn(
																"size-1.5 rounded-full",
																active ? "bg-sidebar-primary-foreground" : "bg-ink-3 group-hover:bg-signal",
															)}
														/>
													</span>
												)}
												<span className="flex-1 truncate text-left">{f.name}</span>
												<FolderCount folder={f} active={active} />
											</Tip>
										</li>
									);
								})}
							</ul>
						</>
					)}
				</nav>
			</AutoScroll>

			<AccountFooter email={account.email} provider={account.provider} status={status} />
		</aside>
	);
}
