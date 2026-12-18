"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { ArrowRight } from "lucide-react";
import { SenderAvatar } from "@/components/mail/mail-row";
import { PaneState } from "@/components/mail/skeletons";
import { formatAgo, formatCount, plural } from "@/components/overview/orbit/format";
import { PeopleFrame } from "@/components/people/frame";
import { PersonView } from "@/components/people/person-view";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNow } from "@/hooks/use-now";
import { useOverview } from "@/hooks/use-overview";
import type { SenderStat } from "@/lib/insights/types";
import { cleanAddress, PERSON_PARAM, personLink } from "@/lib/people/link";

const WINDOW_DAYS = 30;

function Lookup() {
	const router = useRouter();
	const [value, setValue] = React.useState("");
	const [bad, setBad] = React.useState(false);
	const errorId = React.useId();
	return (
		<form
			role="search"
			aria-label="Open a person page"
			noValidate
			className="w-full sm:w-auto"
			onSubmit={(e) => {
				e.preventDefault();
				const address = cleanAddress(value);
				if (!address) {
					setBad(true);
					return;
				}
				router.push(personLink(address));
			}}
		>
			<div className="flex items-center gap-2">
				<label className="sr-only" htmlFor={`${errorId}-input`}>
					Email address
				</label>
				<Input
					id={`${errorId}-input`}
					type="text"
					inputMode="email"
					autoComplete="off"
					spellCheck={false}
					placeholder="name@example.com"
					value={value}
					aria-invalid={bad || undefined}
					aria-describedby={bad ? errorId : undefined}
					onChange={(e) => {
						setValue(e.target.value);
						setBad(false);
					}}
					className="h-9 rounded-pill px-4 sm:w-64"
				/>
				<Button type="submit" variant="surface" size="pill-sm" className="h-9 shrink-0">
					Open
					<ArrowRight aria-hidden />
				</Button>
			</div>
			{bad && (
				<p id={errorId} role="alert" className="mt-1.5 px-4 text-[12px] text-critical">
					Type one full email address.
				</p>
			)}
		</form>
	);
}

function PersonCard({ sender, now, i }: { sender: SenderStat; now: number | null; i: number }) {
	return (
		<Link
			href={personLink(sender.address)}
			style={{ ["--i" as string]: Math.min(i, 12) }}
			className="bento entrance group flex h-full min-w-0 flex-col gap-3 p-4 outline-none transition-[box-shadow,transform] focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
		>
			<span className="flex min-w-0 items-center gap-3">
				<SenderAvatar name={sender.name} address={sender.address} className="size-11 text-[12px]" />
				<span className="min-w-0 flex-1 leading-snug">
					<span className="block truncate text-[14px] font-medium">{sender.name || sender.address}</span>
					<span className="block truncate font-mono text-[11.5px] text-ink-2">{sender.address}</span>
				</span>
			</span>
			<span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[12px] text-ink-2">
				<span>
					{formatCount(sender.count)} from them · {formatCount(sender.sentToThem)} to them
					{now !== null && ` · ${formatAgo(sender.lastAt, now)}`}
				</span>
				{sender.needsReply > 0 && (
					<span className="rounded-pill bg-signal-soft px-2.5 py-1 font-mono text-[11px] text-signal-ink dark:text-signal">
						{plural(sender.needsReply, "reply", "replies")} owed
					</span>
				)}
			</span>
		</Link>
	);
}

function PeopleIndex() {
	const { data, isPending, isError, error, refetch } = useOverview(WINDOW_DAYS);
	const now = useNow();
	const people = (data?.senders ?? []).filter((s) => s.bucket === "people");
	const block = "animate-pulse rounded-card bg-card delay-300 h-[92px]";

	return (
		<PeopleFrame
			header={
				<header className="entrance flex flex-wrap items-end justify-between gap-4">
					<div className="min-w-0">
						<h1 className="font-display text-[22px] leading-tight tracking-[-0.01em]">People</h1>
						<p className="text-[13px] text-ink-2">Who wrote to you most · Inbox + Sent · last {WINDOW_DAYS} days</p>
					</div>
					<Lookup />
				</header>
			}
		>
			{data === undefined && isError ? (
				<PaneState
					tone="critical"
					title="Couldn't load your people"
					action={
						<Button variant="surface" size="pill-sm" onClick={() => void refetch()}>
							Try again
						</Button>
					}
				>
					{error.message}
				</PaneState>
			) : data === undefined || isPending ? (
				<div aria-busy="true" aria-label="Loading people" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{[0, 1, 2, 3, 4, 5].map((n) => (
						<div key={n} className={block} />
					))}
				</div>
			) : people.length === 0 ? (
				<PaneState title="No people yet">
					People who wrote to you in the last {WINDOW_DAYS} days show up here. To open anyone else, type their address above.
				</PaneState>
			) : (
				<ul aria-label="People" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{people.map((s, i) => (
						<li key={s.address} className="min-w-0">
							<PersonCard sender={s} now={now} i={i} />
						</li>
					))}
				</ul>
			)}
		</PeopleFrame>
	);
}

export function PeopleBoard() {
	const [raw] = useQueryState(PERSON_PARAM, parseAsString);
	if (raw === null) return <PeopleIndex />;
	const address = cleanAddress(raw);
	if (!address) {
		return (
			<PeopleFrame
				header={
					<header className="entrance">
						<h1 className="font-display text-[22px] leading-tight tracking-[-0.01em]">People</h1>
					</header>
				}
			>
				<PaneState
					title="That is not an email address"
					action={
						<Link href="/people" className={buttonVariants({ variant: "surface", size: "pill-sm" })}>
							Back to People
						</Link>
					}
				>
					A person page needs one full address, like name@example.com.
				</PaneState>
			</PeopleFrame>
		);
	}
	return <PersonView key={address} address={address} />;
}
