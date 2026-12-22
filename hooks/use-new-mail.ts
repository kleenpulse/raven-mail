"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "@/components/providers/account-provider";
import { getJson, useInvalidateMail, type MessagesPage } from "@/hooks/use-mail";
import { useBlockedSender } from "@/hooks/use-blocks";
import { useRulesOnArrival } from "@/hooks/use-rules";
import { useChecksInBackground } from "@/hooks/use-system-notice";
import { ravenAndroid } from "@/lib/android/bridge";
import { detectArrivals } from "@/lib/mail/arrivals";
import { noticesRead } from "@/lib/notify/read";
import { usePref } from "@/lib/prefs/store";
import { qk } from "@/lib/query-keys";
import type { MailSummary } from "@/lib/mail/types";

const WATCH_LIMIT = 10;

const POLL_MS = { live: 20_000, balanced: 60_000, saver: 5 * 60_000 } as const;

/**
 * Polls the newest Inbox rows and hands over unread arrivals, newest first.
 * On the web, polling pauses in a background tab unless system notifications
 * are on; the focus refetch on return reports whatever landed meanwhile.
 */
export function useNewMail(onArrive: (messages: MailSummary[]) => void) {
	const { email, key: account } = useAccount();
	const freshness = usePref("sync.freshness");
	const invalidate = useInvalidateMail();
	const watermark = React.useRef<number | null>(null);
	const arrive = React.useEffectEvent(onArrive);
	const blocked = useBlockedSender();
	const runRules = useRulesOnArrival();
	const inBackground = useChecksInBackground();

	const { data } = useQuery({
		queryKey: qk.inboxWatch(email),
		queryFn: ({ signal }) =>
			getJson<MessagesPage>(account, `/api/mail/messages?folder=INBOX&limit=${WATCH_LIMIT}`, signal),
		refetchInterval: POLL_MS[freshness],
		refetchIntervalInBackground: inBackground,
		staleTime: 0,
	});

	React.useEffect(() => {
		if (!data) return;
		noticesRead(account, "INBOX", data.messages.filter((m) => m.flags.seen).map((m) => m.uid));
		const next = detectArrivals(watermark.current, data.messages);
		if (next.watermark !== null && next.watermark !== watermark.current) ravenAndroid()?.seen(account, String(next.watermark));
		watermark.current = next.watermark;
		if (!next.arrivals.length) return;
		// Rules judge every arrival, blocked senders' too: blocks only hide.
		runRules(next.arrivals.map((m) => m.uid));
		const wanted = next.arrivals.filter((m) => !blocked(m.from.address));
		if (wanted.length) arrive(wanted);
		// The list, unread badges and Overview should agree with the banner.
		void invalidate.invalidateMessages("INBOX");
		void invalidate.invalidateFolders();
	}, [data, account, invalidate, blocked, runRules]);
}
