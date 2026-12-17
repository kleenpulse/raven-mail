"use client";

import * as React from "react";
import { Check, Copy, ExternalLink, Link2, PanelRightClose, PanelRightOpen, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Tip, Tooltip, TooltipContent, TooltipGroup, TooltipTrigger } from "@/components/ui/tooltip";
import { copyToClipboard } from "@/lib/clipboard";
import { isTyping } from "@/lib/keyboard";
import { filterMailLinks, type ExtractedLink } from "@/lib/mail/links";
import { cn } from "@/lib/utils";

const FILTER_THRESHOLD = 10;
const COPIED_RESET_MS = 1800;

function linkTitle(link: ExtractedLink): string {
	return link.label ?? link.host;
}

function LinkRow({
	link,
	copied,
	onCopy,
}: {
	link: ExtractedLink;
	copied: boolean;
	onCopy: (link: ExtractedLink) => void;
}) {
	const title = linkTitle(link);
	return (
		<li
			className={cn(
				"flex min-w-0 items-center gap-0.5 rounded-[14px] bg-sheet/85 ring-1 ring-border/75 transition-colors hover:bg-sheet hover:ring-foreground/15 dark:bg-card-nested dark:ring-glass-border dark:hover:bg-foreground/[0.07]",
				copied && "ring-ok/50 dark:ring-ok/50",
			)}
		>
			<Tooltip>
				<TooltipTrigger
					render={
						<button
							type="button"
							onClick={() => onCopy(link)}
							aria-label={copied ? `Copied link for ${title}` : `Copy link for ${title}`}
							className="group/copy flex min-w-0 flex-1 items-center gap-2 rounded-[14px] py-2 pr-1 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
						/>
					}
				>
					<span className="min-w-0 flex-1 leading-tight">
						<span className="flex min-w-0 items-center gap-1.5">
							<span className="truncate text-[13px] font-medium text-foreground">{title}</span>
							{link.insecure && (
								<span className="shrink-0 rounded-pill bg-warn/15 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-warn uppercase">
									http
								</span>
							)}
						</span>
						<span className="mt-0.5 block truncate font-mono text-[11px] text-ink-2">
							{link.label ? (
								<>
									<span className="text-foreground/75">{link.host}</span>
									{link.path}
								</>
							) : (
								link.path || link.url
							)}
						</span>
					</span>
					<span
						aria-hidden
						className={cn(
							"shrink-0 transition-colors",
							copied
								? "inline-flex h-7 items-center gap-1 rounded-full bg-ok/15 px-2 text-[11px] font-medium text-ok"
								: "grid size-7 place-items-center rounded-full text-ink-2 group-hover/copy:bg-signal-soft group-hover/copy:text-signal-ink dark:group-hover/copy:text-signal",
						)}
					>
						{copied ? (
							<>
								<Check className="size-3.5" />
								<span>Copied</span>
							</>
						) : (
							<Copy className="size-3.5" />
						)}
					</span>
				</TooltipTrigger>
				<TooltipContent side="top">{link.url}</TooltipContent>
			</Tooltip>
			<Tip
				label="Open in browser"
				render={
					<a
						href={link.url}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={`Open ${title} in browser`}
						className="mr-1.5 grid size-7 shrink-0 place-items-center rounded-full text-ink-3 outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					/>
				}
			>
				<ExternalLink aria-hidden className="size-3.5" />
			</Tip>
		</li>
	);
}

export function LinksTrigger({
	count,
	open,
	controlsId,
	onToggle,
	ref,
}: {
	count: number;
	open: boolean;
	controlsId: string;
	onToggle: () => void;
	ref?: React.Ref<HTMLButtonElement>;
}) {
	if (count <= 0) return null;
	return (
		<Tip
			label={open ? "Hide links panel" : "Show links in this message"}
			side="left"
			render={
				<button
					ref={ref}
					type="button"
					onClick={onToggle}
					aria-expanded={open}
					aria-controls={controlsId}
					className={cn(
						"inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-pill px-2.5 text-[11.5px] font-medium ring-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring print:hidden",
						open
							? "bg-signal-soft text-signal-ink ring-signal/35 dark:text-signal"
							: "bg-card-nested text-ink-2 ring-border hover:bg-signal-soft hover:text-foreground dark:ring-glass-border",
					)}
				/>
			}
		>
			<Link2 aria-hidden className="size-3 shrink-0" />
			<span>Links</span>
			<span className="font-mono text-[10.5px] tabular opacity-80">{count}</span>
			{open ? (
				<PanelRightClose aria-hidden className="size-3 shrink-0 opacity-75" />
			) : (
				<PanelRightOpen aria-hidden className="size-3 shrink-0 opacity-75" />
			)}
		</Tip>
	);
}

export function LinksSidebar({
	id,
	links,
	open,
	onClose,
	returnFocusRef,
}: {
	id: string;
	links: readonly ExtractedLink[];
	open: boolean;
	onClose: () => void;
	returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
	const [query, setQuery] = React.useState("");
	const [copiedUrl, setCopiedUrl] = React.useState<string | null>(null);
	const timerRef = React.useRef<number | null>(null);
	const panelRef = React.useRef<HTMLElement>(null);

	const shown = React.useMemo(() => filterMailLinks(links, query), [links, query]);

	React.useEffect(() => {
		return () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		};
	}, []);

	function closeAndReturnFocus() {
		const active = document.activeElement;
		const focusWouldBeLost = !active || active === document.body || panelRef.current?.contains(active);
		if (focusWouldBeLost) returnFocusRef?.current?.focus({ preventScroll: true });
		onClose();
	}

	const closeOnEscape = React.useEffectEvent((e: KeyboardEvent) => {
		if (e.key !== "Escape" || isTyping(e.target)) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		closeAndReturnFocus();
	});

	React.useEffect(() => {
		if (!open) return;
		const handler = (e: KeyboardEvent) => closeOnEscape(e);
		window.addEventListener("keydown", handler, true);
		return () => window.removeEventListener("keydown", handler, true);
	}, [open]);

	if (!open || links.length === 0) return null;

	const showFilter = links.length >= FILTER_THRESHOLD;
	const filtering = showFilter && query.trim().length > 0;

	async function handleCopy(link: ExtractedLink) {
		const ok = await copyToClipboard(link.url);
		if (!ok) {
			toast.error("Couldn't copy link");
			return;
		}
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		setCopiedUrl(link.url);
		timerRef.current = window.setTimeout(() => {
			setCopiedUrl(null);
			timerRef.current = null;
		}, COPIED_RESET_MS);
		toast.success("Link copied", { description: link.host });
	}

	return (
		<>
			<div
				aria-hidden="true"
				onClick={closeAndReturnFocus}
				className="absolute inset-0 z-10 bg-background/40 backdrop-blur-[1px] @3xl/reader:hidden print:hidden"
			/>
			<aside
				ref={panelRef}
				id={id}
				aria-label="Links in this message"
				className="glass absolute inset-y-0 right-0 z-20 flex w-[min(320px,calc(100%-1rem))] flex-col rounded-tl-[24px] border-y-0 border-r-0 border-l border-border shadow-lift animate-in fade-in-0 slide-in-from-right-4 duration-200 motion-reduce:animate-none @3xl/reader:static @3xl/reader:z-auto @3xl/reader:w-80 @3xl/reader:shrink-0 @3xl/reader:rounded-none @3xl/reader:bg-card/45 @3xl/reader:shadow-none @3xl/reader:backdrop-blur-none dark:border-glass-border dark:@3xl/reader:bg-card/30 print:hidden"
			>
				<div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3 dark:border-glass-border">
					<Link2 aria-hidden className="size-3.5 shrink-0 text-signal-ink dark:text-signal" />
					<h2 className="readout shrink-0 text-ink-2">Links</h2>
					<span className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-pill bg-sheet px-1.5 font-mono text-[10.5px] font-medium text-ink-2 tabular ring-1 ring-border dark:bg-foreground/[0.06] dark:ring-glass-border">
						{filtering ? `${shown.length}/${links.length}` : links.length}
					</span>
					<Tip
						label="Close links panel"
						side="left"
						render={
							<button
								type="button"
								onClick={closeAndReturnFocus}
								aria-label="Close links panel"
								className="ml-auto grid size-7 place-items-center rounded-full text-ink-2 outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
							/>
						}
					>
						<X aria-hidden className="size-3.5" />
					</Tip>
				</div>

				{showFilter && (
					<div className="shrink-0 px-3 pt-2.5 pb-1">
						<div className="relative">
							<Search
								aria-hidden
								className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-ink-3"
							/>
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								onKeyDown={(e) => {
									if (e.key !== "Escape") return;
									e.stopPropagation();
									setQuery("");
									e.currentTarget.blur();
								}}
								placeholder="Filter links…"
								aria-label="Filter links"
								className="h-8 w-full rounded-pill bg-sheet pr-8 pl-8.5 text-[12.5px] text-foreground ring-1 ring-border outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-ring dark:bg-background/40 dark:ring-glass-border [&::-webkit-search-cancel-button]:hidden"
							/>
							{query && (
								<button
									type="button"
									onClick={() => setQuery("")}
									aria-label="Clear link filter"
									className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-full text-ink-2 outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
								>
									<X aria-hidden className="size-3.5" />
								</button>
							)}
						</div>
					</div>
				)}

				<div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 auto-scroll">
					{shown.length > 0 ? (
						<TooltipGroup side="top">
							<ul className="space-y-1.5">
								{shown.map((link) => (
									<LinkRow
										key={link.url}
										link={link}
										copied={copiedUrl === link.url}
										onCopy={(item) => void handleCopy(item)}
									/>
								))}
							</ul>
						</TooltipGroup>
					) : (
						<p className="px-2 py-6 text-center text-[12.5px] text-ink-2">
							No links match &ldquo;{query.trim()}&rdquo;.
						</p>
					)}
				</div>
			</aside>
		</>
	);
}
