import { computeInsights, isMachineAddress, OBLIGATION_DAYS, person, toThreadRef, type ComputeOptions, type EnrichedRow } from "@/lib/insights/metrics";
import type { MixBucket, PersonRef, Snapshot, ThreadRef, WaitingRef } from "@/lib/insights/types";

export const PERSON_CONVERSATIONS = 30;
export const PERSON_FILES = 12;
export const MIN_REPLY_SAMPLES = 2;

export type PersonOptions = ComputeOptions & { own?: string[] };
export type PersonKind = "person" | "machine" | "self";
export type PersonReply = { medianMin: number | null; samples: number };
export type PersonConversation = ThreadRef & { messages: number; lastFrom: "them" | "you"; unread: boolean };
export type PersonFile = ThreadRef & { bytes: number };

export type PersonPage = {
	v: 1;
	person: PersonRef;
	domain: string;
	kind: PersonKind;
	bucket: MixBucket | null;
	windowDays: number;
	openDays: number;
	truncated: boolean;
	syncedAt: string;
	received: number;
	unread: number;
	sent: number;
	lastAt: string | null;
	days: { date: string; received: number; sent: number }[];
	yourReply: PersonReply | null;
	theirReply: PersonReply | null;
	clock: { offsetMin: number; at: string } | null;
	needsReply: ThreadRef[];
	waitingOn: WaitingRef[];
	conversations: PersonConversation[];
	conversationsTotal: number;
	files: PersonFile[];
	filesTotal: number;
};

const lc = (s: string | undefined) => (s ?? "").trim().toLowerCase();

function reply(stat: { medianMin: number | null; samples: number }): PersonReply {
	return { medianMin: stat.samples >= MIN_REPLY_SAMPLES ? stat.medianMin : null, samples: stat.samples };
}

export function computePerson(snapshot: Snapshot, address: string, options: PersonOptions): PersonPage {
	const key = lc(address);
	const { overview, rows, senders, replies } = computeInsights(snapshot, options);
	const { now } = options;
	const wroteTo = (row: EnrichedRow) => [...row.to, ...row.cc].find((a) => lc(a.address) === key);
	const dayIndex = new Map(overview.volume.days.map((d, i) => [d.date, i]));
	const shown = (row: EnrichedRow) => dayIndex.has(row.local.dateKey);
	const inbound = rows.filter((r) => r.folder === "inbox" && r.fromKey === key && shown(r));
	const outbound = rows.filter((r) => r.folder === "sent" && wroteTo(r) && shown(r));
	const stat = senders.find((s) => lc(s.address) === key);

	const self = [...options.self, ...(options.own ?? [])].some((a) => lc(a) === key);
	const machine = isMachineAddress(key) || (stat !== undefined && stat.bucket !== "people");
	const kind: PersonKind = self ? "self" : machine ? "machine" : "person";
	const human = kind === "person";

	const addressed = [...outbound].reverse().map(wroteTo).find((a) => a?.name);
	const named = person({ address: stat?.address ?? addressed?.address ?? key, name: stat?.name ?? addressed?.name });

	const days = overview.volume.days.map((d) => ({ date: d.date, received: 0, sent: 0 }));
	for (const r of inbound) {
		const day = days[dayIndex.get(r.local.dateKey) ?? -1];
		if (day) day.received += 1;
	}
	for (const r of outbound) {
		const day = days[dayIndex.get(r.local.dateKey) ?? -1];
		if (day) day.sent += 1;
	}

	const threads = new Map<string, EnrichedRow[]>();
	for (const r of [...inbound, ...outbound].sort((a, b) => a.date - b.date)) {
		threads.set(r.threadKey, [...(threads.get(r.threadKey) ?? []), r]);
	}
	const conversations = [...threads.values()]
		.sort((a, b) => b[b.length - 1]!.date - a[a.length - 1]!.date)
		.map((thread): PersonConversation => {
			const latest = thread[thread.length - 1]!;
			return {
				...toThreadRef(latest, now),
				messages: thread.length,
				lastFrom: latest.folder === "sent" ? "you" : "them",
				unread: thread.some((r) => r.folder === "inbox" && !r.seen),
			};
		});

	const files = inbound
		.filter((r) => r.hasAttachments)
		.reverse()
		.map((r): PersonFile => ({ ...toThreadRef(r, now), bytes: r.attachmentBytes }));

	const stamped = [...inbound].reverse().find((r) => r.tzOffsetMin !== undefined);
	const speeds = replies(key);
	const last = Math.max(inbound[inbound.length - 1]?.date ?? 0, outbound[outbound.length - 1]?.date ?? 0);

	return {
		v: 1,
		person: named,
		domain: key.split("@")[1] ?? "",
		kind,
		bucket: stat?.bucket ?? null,
		windowDays: snapshot.days,
		openDays: OBLIGATION_DAYS,
		truncated: snapshot.truncated,
		syncedAt: overview.syncedAt,
		received: inbound.length,
		unread: inbound.filter((r) => !r.seen).length,
		sent: outbound.length,
		lastAt: last ? new Date(last).toISOString() : null,
		days,
		yourReply: human ? reply(speeds.yours) : null,
		theirReply: human ? reply(speeds.theirs) : null,
		clock: human && stamped ? { offsetMin: stamped.tzOffsetMin!, at: new Date(stamped.date).toISOString() } : null,
		needsReply: human ? overview.obligations.needsReply.filter((r) => lc(r.from.address) === key) : [],
		waitingOn: human ? overview.obligations.waitingOn.filter((w) => lc(w.to.address) === key) : [],
		conversations: conversations.slice(0, PERSON_CONVERSATIONS),
		conversationsTotal: conversations.length,
		files: files.slice(0, PERSON_FILES),
		filesTotal: files.length,
	};
}
