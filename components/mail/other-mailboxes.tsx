"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AccountProvider, useAccount, useAccounts } from "@/components/providers/account-provider";
import { useInboxUnread } from "@/components/shell/nav-rail";
import { useDeepTriageMap } from "@/hooks/use-deep-triage";
import { useFolders } from "@/hooks/use-mail";
import { useNewMail } from "@/hooks/use-new-mail";
import { ApiError } from "@/lib/api-error";
import { newMailForDesktop, ravenDesktop } from "@/lib/desktop/bridge";
import { announceArrivals, forgetUnread, noteUnread, settleLeaving, useOtherMail } from "@/lib/mail/other-mail";
import { ofKinds } from "@/lib/mail/split-inbox";
import { usePref } from "@/lib/prefs/store";

function OtherMailbox() {
	const { key, email } = useAccount();
	const router = useRouter();
	const kinds = usePref("notify.kinds");
	const systemNotify = usePref("notify.system");
	const deep = useDeepTriageMap();
	const unread = useInboxUnread();
	const { error, isSuccess } = useFolders();
	const asked = React.useRef(false);

	useNewMail((all) => {
		const messages = ofKinds(all, kinds, deep);
		if (!messages.length) return;
		announceArrivals({ mailbox: { key, email }, messages });
		const notice = newMailForDesktop(messages, { enabled: systemNotify, focused: document.hasFocus() });
		if (notice) ravenDesktop()?.notifyNewMail(notice, { account: key, label: email });
	});

	React.useEffect(() => {
		if (isSuccess) noteUnread(key, unread);
	}, [key, unread, isSuccess]);

	React.useEffect(() => () => forgetUnread(key), [key]);

	React.useEffect(() => {
		if (asked.current || !(error instanceof ApiError) || error.status !== 401) return;
		asked.current = true;
		router.refresh();
	}, [error, router]);

	return null;
}

export function OtherMailboxes() {
	const open = useAccount();
	const { accounts } = useAccounts();
	const leaving = useOtherMail((s) => s.leaving);
	React.useEffect(() => settleLeaving(accounts.map((account) => account.key)), [accounts]);
	return accounts
		.filter((account) => account.key !== open.key && !leaving.includes(account.key))
		.map((account) => (
			<AccountProvider key={account.key} account={account}>
				<OtherMailbox />
			</AccountProvider>
		));
}
