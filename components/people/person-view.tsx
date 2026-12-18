"use client";

import type * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Paperclip, PenSquare, Search } from "lucide-react";
import { SenderAvatar } from "@/components/mail/mail-row";
import { PaneState } from "@/components/mail/skeletons";
import { Bento, BentoTitle } from "@/components/overview/bento";
import {
	formatAge,
	formatAgo,
	formatClock,
	formatCount,
	formatDuration,
	formatUtcOffset,
	plural,
	threadHref,
} from "@/components/overview/orbit/format";
import { PeopleFrame, Tile } from "@/components/people/frame";
import { Button, buttonVariants } from "@/components/ui/button";
import { Bars } from "@/components/viz/bars";
import { useFollowUps } from "@/hooks/use-follow-ups";
import { useNow } from "@/hooks/use-now";
import { usePerson } from "@/hooks/use-person";
import { followUpHref } from "@/lib/follow-ups/links";
import { dueLabel } from "@/lib/follow-ups/when";
import { formatBytes, splitAddressList } from "@/lib/format";
import { MIN_REPLY_SAMPLES, type PersonKind, type PersonPage, type PersonReply } from "@/lib/insights/person";
import type { ThreadRef } from "@/lib/insights/types";
import { searchLink } from "@/lib/people/link";
import { useComposeStore } from "@/lib/store/compose";
import { cn } from "@/lib/utils";

const HOUR = 3_600_000;

const KIND_BADGE: Record<PersonKind, string | null> = {
	person: null,
	machine: "Automated sender",
	self: "Your own address",
};

const KIND_NOTE: Record<PersonKind, string | null> = {
	person: null,
	machine: "This looks like an automated sender, so reply times and open items are left out.",
	self: "This is one of your own addresses, so reply times and open items are left out.",
};

function ageOf(ref: Pick<ThreadRef, "date" | "ageHours">, now: number | null): string {
	return formatAge(now === null ? ref.ageHours : Math.max(0, (now - Date.parse(ref.date)) / HOUR));
}

function shortDay(key: string): string {
	return new Date(`${key}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Header({ address, name, kind }: { address: string; name?: string; kind?: PersonKind }) {
	const openCompose = useComposeStore((s) => s.openCompose);
	const badge = kind ? KIND_BADGE[kind] : null;
	return (
		<header className="entrance">
			<Link href="/people" className="inline-flex items-center gap-1.5 rounded-pill text-[13px] text-ink-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
				<ArrowLeft aria-hidden className="size-3.5" />
				People
			</Link>
			<div className="mt-4 flex flex-wrap items-center justify-between gap-4">
				<div className="flex min-w-0 items-center gap-4">
					<SenderAvatar name={name} address={address} className="size-14 text-[15px]" />
					<div className="min-w-0">
						<h1 className="truncate font-display text-[22px] leading-tight tracking-[-0.01em]">{name ?? address}</h1>
						{(name || badge) && (
							<p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-2">
								{name && <span className="truncate font-mono text-[12px]">{address}</span>}
								{badge && (
									<span className="inline-flex h-6 items-center rounded-pill px-2.5 font-mono text-[11px] ring-1 ring-border dark:ring-glass-border">{badge}</span>
								)}
							</p>
						)}
					</div>
				</div>
				<div className="flex items-center gap-2">
					<Button variant="inverse" size="pill-sm" onClick={() => openCompose("new", { to: address })}>
						<PenSquare aria-hidden />
						Write
					</Button>
					<Link href={searchLink(address)} className={buttonVariants({ variant: "surface", size: "pill-sm" })}>
						<Search aria-hidden />
						Search the Inbox
					</Link>
				</div>
			</div>
		</header>
	);
}

function ReplyTile({ label, reply, window }: { label: string; reply: PersonReply; window: string }) {
	if (reply.medianMin === null) {
		return (
			<Tile label={label} note={`${plural(reply.samples, "reply", "replies")} in the ${window}. It takes ${MIN_REPLY_SAMPLES} to give a time.`}>
				<span className="font-sans text-[15px] tracking-normal text-ink-2">Too few replies</span>
			</Tile>
		);
	}
	return (
		<Tile label={label} note={`Median of ${plural(reply.samples, "reply", "replies")} · ${window}`}>
			{formatDuration(reply.medianMin)}
		</Tile>
	);
}

function Stats({ data }: { data: PersonPage }) {
	const window = `last ${data.windowDays} days`;
	const who = data.kind === "person" ? "them" : "this address";
	return (
		<section aria-label={`Numbers for the ${window}`} className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
			<Tile label={`From ${who}`} note={`${window} · ${data.unread ? `${formatCount(data.unread)} unread` : "all read"}`}>
				{formatCount(data.received)}
			</Tile>
			<Tile label={`To ${who}`} note={`${window} · sent or copied`}>
				{formatCount(data.sent)}
			</Tile>
			{data.yourReply && <ReplyTile label="You reply in" reply={data.yourReply} window={window} />}
			{data.theirReply && <ReplyTile label="They reply in" reply={data.theirReply} window={window} />}
		</section>
	);
}

function Caption({ children }: { children: React.ReactNode }) {
	return <span className="font-mono text-[11px] text-ink-2 tabular">{children}</span>;
}

function CardHead({ title, caption }: { title: string; caption?: React.ReactNode }) {
	return (
		<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
			<BentoTitle>{title}</BentoTitle>
			{caption && <Caption>{caption}</Caption>}
		</div>
	);
}

function Volume({ data }: { data: PersonPage }) {
	const who = data.kind === "person" ? "them" : "this address";
	const received = data.days.map((d) => d.received);
	const sent = data.days.map((d) => d.sent);
	const peak = Math.max(0, ...received, ...sent);
	const first = data.days[0];
	const rows = [
		{ label: `From ${who}`, values: received, total: data.received },
		{ label: `To ${who}`, values: sent, total: data.sent },
	];
	return (
		<Bento i={1}>
			<CardHead title="Mail by day" caption={`last ${data.windowDays} days · busiest day ${formatCount(peak)}`} />
			<div className="mt-4 space-y-4">
				{rows.map((row) => (
					<div key={row.label}>
						<p className="flex items-baseline justify-between gap-2 text-[12px] text-ink-2">
							<span>{row.label}</span>
							<span className="tabular">{plural(row.total, "email")}</span>
						</p>
						<Bars
							values={row.values}
							max={peak}
							height={48}
							label={`${row.label}: ${plural(row.total, "email")} in the last ${data.windowDays} days`}
							className="mt-1.5"
						/>
					</div>
				))}
			</div>
			{first && (
				<p className="mt-2 flex justify-between font-mono text-[11px] text-ink-2">
					<span>{shortDay(first.date)}</span>
					<span>today</span>
				</p>
			)}
		</Bento>
	);
}

function RowLink({ href, title, meta, age, dot, icon }: { href: string; title: string; meta?: string; age?: string; dot?: boolean; icon?: React.ReactNode }) {
	return (
		<Link
			href={href}
			className="group flex items-center gap-3 rounded-[14px] px-2.5 py-2 outline-none transition-colors hover:bg-card-nested focus-visible:ring-2 focus-visible:ring-ring"
		>
			{icon}
			<span className="min-w-0 flex-1 leading-snug">
				<span className="flex items-center gap-2">
					{dot && <span aria-label="Unread" role="img" className="size-1.5 shrink-0 rounded-full bg-signal" />}
					<span className={cn("truncate text-[13.5px]", dot && "font-medium")}>{title || "(no subject)"}</span>
				</span>
				{meta && <span className="block truncate text-[12px] text-ink-2">{meta}</span>}
			</span>
			{age && <span className="shrink-0 font-mono text-[11px] text-ink-2 tabular">{age}</span>}
			<ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-ink-2 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
		</Link>
	);
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<section aria-label={title}>
			<p className="px-2.5 text-[12px] text-ink-2">{title}</p>
			<ul className="mt-1 space-y-0.5">{children}</ul>
		</section>
	);
}

function OpenItems({ data, address, now }: { data: PersonPage; address: string; now: number | null }) {
	const { data: followUps } = useFollowUps();
	const reminders = (followUps ?? []).filter((f) => splitAddressList(f.to).some((a) => a.address.trim().toLowerCase() === address));
	const nothing = data.needsReply.length + data.waitingOn.length + reminders.length === 0;
	const window = `last ${data.openDays} days`;
	return (
		<Bento i={2}>
			<CardHead title="Open between you" />
			{nothing ? (
				<p className="mt-3 text-[13px] text-ink-2">Nothing is waiting on either of you in the {window}.</p>
			) : (
				<div className="mt-3 space-y-4">
					{data.needsReply.length > 0 && (
						<Group title={`Waiting on your reply · ${window}`}>
							{data.needsReply.map((ref) => (
								<li key={`${ref.folder}:${ref.uid}`}>
									<RowLink href={threadHref(ref)} title={ref.subject} age={ageOf(ref, now)} />
								</li>
							))}
						</Group>
					)}
					{data.waitingOn.length > 0 && (
						<Group title={`You wrote last, no reply yet · ${window}`}>
							{data.waitingOn.map((ref) => (
								<li key={`${ref.folder}:${ref.uid}`}>
									<RowLink href={threadHref(ref)} title={ref.subject} age={ageOf(ref, now)} />
								</li>
							))}
						</Group>
					)}
					{reminders.length > 0 && (
						<Group title="Reminders you set">
							{reminders.map((f) => (
								<li key={f.id}>
									<RowLink href={followUpHref(f)} title={f.subject} meta={f.due ? "Due, no reply yet" : `Due ${dueLabel(f.dueAt)}`} />
								</li>
							))}
						</Group>
					)}
				</div>
			)}
		</Bento>
	);
}

function Clock({ clock, now }: { clock: NonNullable<PersonPage["clock"]>; now: number | null }) {
	if (now === null) return null;
	return (
		<Bento i={3}>
			<p className="readout">Likely local time</p>
			<p className="tabular mt-2 font-display text-[34px] leading-none">{formatClock(now, clock.offsetMin)}</p>
			<p className="mt-2 text-[13px] leading-relaxed text-ink-2">
				This comes from the time zone on their last email ({formatUtcOffset(clock.offsetMin)}), sent {formatAgo(clock.at, now)}. It can be wrong if they
				have travelled or their clocks have changed since.
			</p>
		</Bento>
	);
}

function shownOf(shown: number, total: number, noun: string, window: string): string {
	return `${shown < total ? `newest ${formatCount(shown)} of ${formatCount(total)}` : plural(total, noun)} · ${window}`;
}

function Conversations({ data, address, now }: { data: PersonPage; address: string; now: number | null }) {
	const window = `last ${data.windowDays} days`;
	return (
		<Bento i={4}>
			<CardHead title="Conversations" caption={shownOf(data.conversations.length, data.conversationsTotal, "conversation", window)} />
			<ul className="mt-3 space-y-0.5">
				{data.conversations.map((c) => (
					<li key={`${c.folder}:${c.uid}`}>
						<RowLink
							href={threadHref(c)}
							title={c.subject}
							dot={c.unread}
							meta={`${plural(c.messages, "email")} between you · ${c.lastFrom === "you" ? "you wrote last" : "they wrote last"}`}
							age={ageOf(c, now)}
						/>
					</li>
				))}
			</ul>
			<p className="mt-3 px-2.5 text-[12px] text-ink-2">
				Older mail and other folders are not counted here.{" "}
				<Link href={searchLink(address)} className="text-signal-ink underline-offset-4 hover:underline dark:text-signal">
					Search the Inbox
				</Link>{" "}
				for more, or pick another folder in Mail and search there.
			</p>
		</Bento>
	);
}

function Files({ data, now }: { data: PersonPage; now: number | null }) {
	const window = `last ${data.windowDays} days`;
	return (
		<Bento i={5}>
			<CardHead title="Mail with files" caption={shownOf(data.files.length, data.filesTotal, "email", window)} />
			<ul className="mt-3 space-y-0.5">
				{data.files.map((f) => (
					<li key={`${f.folder}:${f.uid}`}>
						<RowLink
							href={threadHref(f)}
							title={f.subject}
							meta={`${formatBytes(f.bytes)} of files`}
							age={ageOf(f, now)}
							icon={<Paperclip aria-hidden className="size-4 shrink-0 text-ink-2" />}
						/>
					</li>
				))}
			</ul>
		</Bento>
	);
}

function Skeleton() {
	const block = "animate-pulse rounded-card bg-card delay-300";
	return (
		<div aria-busy="true" aria-label="Loading this person" className="grid gap-4 xl:grid-cols-12">
			<div className={cn(block, "h-[220px] xl:col-span-8")} />
			<div className={cn(block, "h-[220px] xl:col-span-4")} />
			<div className={cn(block, "h-[320px] xl:col-span-8")} />
		</div>
	);
}

export function PersonView({ address }: { address: string }) {
	const { data, isPending, isError, error, refetch } = usePerson(address);
	const now = useNow();
	const openCompose = useComposeStore((s) => s.openCompose);
	const empty = data !== undefined && data.received + data.sent === 0;
	const note = data ? KIND_NOTE[data.kind] : null;

	return (
		<PeopleFrame
			header={
				<>
					<Header address={address} name={empty ? undefined : data?.person.name} kind={data?.kind} />
					{data && !empty && <Stats data={data} />}
				</>
			}
		>
			{data === undefined && isError ? (
				<PaneState
					tone="critical"
					title="Couldn't load this page"
					action={
						<Button variant="surface" size="pill-sm" onClick={() => void refetch()}>
							Try again
						</Button>
					}
				>
					{error.message}
				</PaneState>
			) : data === undefined || isPending ? (
				<Skeleton />
			) : empty ? (
				<PaneState
					title={`No mail with this address in the last ${data.windowDays} days`}
					action={
						<div className="flex flex-wrap justify-center gap-2">
							<Link href={searchLink(address)} className={buttonVariants({ variant: "surface", size: "pill-sm" })}>
								Search the Inbox
							</Link>
							<Button variant="surface" size="pill-sm" onClick={() => openCompose("new", { to: address })}>
								Write to them
							</Button>
						</div>
					}
				>
					This page only counts Inbox and Sent mail from that time. Older mail is still in your mailbox, and the search looks in the Inbox.
				</PaneState>
			) : (
				<div className="space-y-4">
					{(note || data.truncated) && (
						<p className="font-mono text-[11px] leading-relaxed text-ink-2">
							{[note, data.truncated ? "Based on the latest 1,500 messages per folder." : null].filter(Boolean).join(" ")}
						</p>
					)}
					<div className="grid gap-4 xl:grid-cols-12">
						<div className="min-w-0 space-y-4 xl:col-span-8">
							<Volume data={data} />
							<Conversations data={data} address={address} now={now} />
						</div>
						<div className="min-w-0 space-y-4 xl:col-span-4">
							{data.kind === "person" && <OpenItems data={data} address={address} now={now} />}
							{data.clock && <Clock clock={data.clock} now={now} />}
							{data.filesTotal > 0 && <Files data={data} now={now} />}
						</div>
					</div>
				</div>
			)}
		</PeopleFrame>
	);
}
