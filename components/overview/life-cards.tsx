"use client";

import * as React from "react";
import Link from "next/link";
import { Package, Plane, ReceiptText, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Bento, BentoTitle } from "@/components/overview/bento";
import { threadHref } from "@/components/overview/orbit/format";
import { useAccount } from "@/components/providers/account-provider";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { useLifeCards } from "@/hooks/use-life-cards";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNow } from "@/hooks/use-now";
import { useTimeZone } from "@/hooks/use-overview";
import { copyToClipboard } from "@/lib/clipboard";
import { makeLocalizer } from "@/lib/insights/bins";
import { currentCards, hideKey } from "@/lib/life/cards";
import { BASIS, KIND_NAME, lifeView } from "@/lib/life/format";
import { hideLifeCard, showLifeCard, useHiddenLife } from "@/lib/life/hidden";
import { LIFE_LIMITS, type LifeCard, type LifeKind } from "@/lib/life/types";
import { usePref } from "@/lib/prefs/store";

const ICONS: Record<LifeKind, LucideIcon> = { package: Package, flight: Plane, bill: ReceiptText };

const ACTION =
	"inline-flex h-7 items-center rounded-pill bg-sheet px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-card dark:bg-card dark:hover:bg-accent";

function LifeTile({ card, today, onHide }: { card: LifeCard; today: string; onHide: () => void }) {
	const view = lifeView(card, today);
	const Icon = ICONS[card.kind];
	const basis = BASIS[card.basis];
	const { name, address } = card.mail.from;
	const copy = view.copy;

	return (
		<li
			data-life-card={card.kind}
			className="flex min-w-0 flex-col gap-2 rounded-[14px] bg-card-nested p-3"
			aria-label={`${view.label}: ${view.title}`}
		>
			<div className="flex items-center gap-2">
				<span className="grid size-8 shrink-0 place-items-center rounded-full bg-signal-soft text-signal-ink dark:text-signal">
					<Icon className="size-4" aria-hidden />
				</span>
				<p className="min-w-0 flex-1 truncate font-mono text-[11px] tracking-[0.08em] text-ink-2 uppercase">
					{view.label}
				</p>
				<Tip
					label="Hide this card"
					render={
						<Button
							variant="ghost"
							size="circle-sm"
							aria-label={`Hide this card: ${view.title}`}
							className="size-7 shrink-0 text-ink-2 hover:text-foreground"
							onClick={onHide}
						/>
					}
				>
					<X />
				</Tip>
			</div>
			<p className="truncate font-display text-[15px] leading-tight" title={view.title}>
				{view.title}
			</p>
			{view.lines.length > 0 && (
				<ul className="space-y-0.5 text-[13px] text-ink-2">
					{view.lines.map((line) => (
						<li key={line} className="truncate" title={line}>
							{line}
						</li>
					))}
				</ul>
			)}
			<p className="truncate text-[12px] text-ink-2" title={address}>
				From {name && name !== address ? `${name}, ` : ""}
				<span className="font-mono text-[11px]">{address}</span>
			</p>
			<div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
				<Link href={threadHref(card.mail)} className={ACTION}>
					Open mail
				</Link>
				{copy && (
					<button
						type="button"
						className={ACTION}
						onClick={() =>
							void copyToClipboard(copy.value).then((ok) =>
								ok ? toast.success("Copied") : toast.error("Couldn’t copy. Open the mail to copy it there."),
							)
						}
					>
						{copy.label}
					</button>
				)}
				<Tip
					label={basis.tip}
					render={
						<span
							tabIndex={0}
							className="ml-auto cursor-default rounded-sm font-mono text-[10px] tracking-[0.08em] text-ink-2 uppercase"
						/>
					}
				>
					{basis.label}
				</Tip>
			</div>
		</li>
	);
}

export function LifeCards({ className, i = 0 }: { className?: string; i?: number }) {
	const { key: account } = useAccount();
	const on = usePref("overview.lifeCards");
	const tz = useTimeZone();
	const now = useNow();
	const { data } = useLifeCards();
	const hidden = useHiddenLife(account);
	const [open, setOpen] = React.useState(false);
	const narrow = useMediaQuery("(max-width: 639px)");
	const localize = React.useMemo(() => (tz ? makeLocalizer(tz) : null), [tz]);

	if (!on || !data || now === null || !localize) return null;
	const today = localize(now).dateKey;
	const shown = currentCards(data.cards, now, tz).filter((card) => !hidden.includes(hideKey(card)));
	if (shown.length === 0) return null;
	const folded = narrow ? LIFE_LIMITS.foldedNarrow : LIFE_LIMITS.folded;
	const more = shown.length - folded;
	const tiles = open ? shown : shown.slice(0, folded);

	const hide = (card: LifeCard) => {
		const key = hideKey(card);
		hideLifeCard(account, key);
		toast(`${KIND_NAME[card.kind]} card hidden`, {
			description: "It stays hidden on this device.",
			action: { label: "Undo", onClick: () => showLifeCard(account, key) },
		});
	};

	return (
		<div className={className}>
			<Bento i={i} id="life-cards" className="scroll-mt-24" aria-labelledby="life-cards-title">
				<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
					<BentoTitle id="life-cards-title">Packages, flights and bills</BentoTitle>
					<p className="font-mono text-[11px] text-ink-2">
						What your mail says. Raven does not check it with the carrier, airline or biller.
					</p>
				</div>
				<ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{tiles.map((card) => (
						<LifeTile key={card.id} card={card} today={today} onHide={() => hide(card)} />
					))}
				</ul>
				{more > 0 && (
					<button
						type="button"
						aria-expanded={open}
						onClick={() => setOpen((was) => !was)}
						className="mt-3 inline-flex h-8 items-center rounded-pill bg-card-nested px-3.5 text-[12px] font-medium text-ink-2 transition-colors hover:text-foreground"
					>
						{open ? "Show fewer" : `Show ${more} more`}
					</button>
				)}
			</Bento>
		</div>
	);
}
