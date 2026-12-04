"use client";

import Link from "next/link";
import { Check, Compass, LogOut, Plus, Settings, Sparkles } from "lucide-react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { requestChangelogOpen } from "@/components/whats-new/store";
import { useSignOut, useSignOutMailbox } from "@/hooks/use-sign-out";
import { tourAttr, type TourTargetId } from "@/components/tour/anchors";
import { requestTourResume, requestTourRestart } from "@/components/tour/store";
import { useTourStateStore } from "@/lib/tour/state";
import { MAX_MAILBOXES } from "@/lib/account-request";
import { otherMailNews, useOtherMail } from "@/lib/mail/other-mail";
import { initials } from "@/lib/format";
import { altKeyLabel, cn } from "@/lib/utils";

const face =
	"inline-flex shrink-0 items-center justify-center rounded-full bg-card-nested font-display font-semibold text-foreground ring-1 ring-border dark:bg-signal-soft dark:text-signal dark:ring-glass-border";

export function AccountMenu({
	side = "right",
	className,
	tour,
}: {
	side?: "right" | "top";
	className?: string;
	/** Tour anchor for the trigger (phones: Settings lives in this menu). */
	tour?: TourTargetId;
}) {
	const account = useAccount();
	const { accounts, switchTo } = useAccounts();
	const signOut = useSignOut();
	const signOutMailbox = useSignOutMailbox();
	const tourSkipped = useTourStateStore((s) => s.tour.skipped);
	const several = accounts.length > 1;
	const unread = useOtherMail((s) => s.unread);
	const fresh = useOtherMail((s) => s.fresh);
	const news = useOtherMail((s) => otherMailNews(s, account.key));

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label={news ? "Account menu, new mail in another mailbox" : "Account menu"}
				{...(tour && tourAttr(tour))}
				className={cn(
					face,
					"relative size-11 text-sm outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring",
					className,
				)}
			>
				{initials(account.displayName, account.email)}
				{news && <span aria-hidden data-slot="mailbox-news" className="absolute top-0 right-0 size-2.5 rounded-full bg-signal ring-2 ring-background" />}
			</DropdownMenuTrigger>
			<DropdownMenuContent
				side={side}
				align="end"
				sideOffset={10}
				className="w-72 p-1.5"
			>
				{/* Base UI's GroupLabel throws outside a Group; the group also names the menu for screen readers. */}
				<DropdownMenuGroup>
					<DropdownMenuLabel className="normal-case">
						<div className="truncate text-sm font-medium text-foreground">
							{account.displayName}
						</div>
						<div className="truncate text-xs font-normal text-muted-foreground">
							{account.email}
						</div>
						<div className="readout mt-1.5">{account.provider}</div>
					</DropdownMenuLabel>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					{several && <DropdownMenuLabel>Mailboxes</DropdownMenuLabel>}
					{several &&
						accounts.map((item, i) => {
							const current = item.key === account.key;
							const count = current ? 0 : (unread[item.key] ?? 0);
							return (
								<DropdownMenuItem
									key={item.key}
									aria-current={current ? "true" : undefined}
									onClick={() => switchTo(item.key)}
									className="gap-2.5"
								>
									<span aria-hidden className={cn(face, "size-7 text-[11px]")}>
										{initials(item.displayName, item.email)}
									</span>
									<span className="min-w-0 flex-1">
										<span className="block truncate text-[13px] font-medium">{item.displayName}</span>
										<span className="block truncate text-xs text-muted-foreground">{item.email}</span>
									</span>
									{count > 0 && (
										<span
											aria-label={`${count} unread`}
											className={cn(
												"readout rounded-pill px-1.5 py-0.5 tabular-nums",
												(fresh[item.key] ?? 0) > 0 ? "bg-signal-soft text-signal-ink dark:text-signal" : "text-muted-foreground",
											)}
										>
											{count > 99 ? "99+" : count}
										</span>
									)}
									{current ? (
										<Check aria-label="Open now" className="size-4 text-signal-ink dark:text-signal" />
									) : (
										i < 9 && <DropdownMenuShortcut>{`${altKeyLabel()} ${i + 1}`}</DropdownMenuShortcut>
									)}
								</DropdownMenuItem>
							);
						})}
					{accounts.length < MAX_MAILBOXES && (
						<DropdownMenuItem render={<Link href="/login?add" />}>
							<Plus className="size-4" />
							Add a mailbox
						</DropdownMenuItem>
					)}
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuItem render={<Link href="/settings" />}>
						<Settings className="size-4" />
						Settings
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => requestChangelogOpen()}>
						<Sparkles className="size-4" />
						What&apos;s new
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() =>
							tourSkipped ? requestTourResume() : requestTourRestart()
						}
					>
						<Compass className="size-4" />
						{tourSkipped ? "Resume the tour" : "Take the tour"}
					</DropdownMenuItem>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					{several && (
						<DropdownMenuItem variant="destructive" onClick={() => void signOutMailbox(account)}>
							<LogOut className="size-4" />
							Sign out of this mailbox
						</DropdownMenuItem>
					)}
					<DropdownMenuItem
						variant="destructive"
						onClick={() => void signOut()}
					>
						<LogOut className="size-4" />
						{several ? "Sign out of all" : "Sign out"}
					</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
