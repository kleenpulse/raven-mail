"use client";

import * as React from "react";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { useAndroidInfo } from "@/hooks/use-android";
import { ravenAndroid } from "@/lib/android/bridge";
import { androidNotice } from "@/lib/android/notice";
import { newMailForDesktop, ravenDesktop } from "@/lib/desktop/bridge";
import { showWebNotice, subscribeWebNotify, webNotifyState, type WebNotifyState } from "@/lib/notify/web";
import { usePref } from "@/lib/prefs/store";
import type { MailSummary } from "@/lib/mail/types";

const DESKTOP = Boolean(process.env.RAVEN_DESKTOP_BUILD);

const onServer = (): WebNotifyState => "default";

export function useWebNotifyState(): WebNotifyState {
	return React.useSyncExternalStore(subscribeWebNotify, webNotifyState, onServer);
}

export function useChecksInBackground(): boolean {
	const enabled = usePref("notify.system");
	const state = useWebNotifyState();
	const android = useAndroidInfo();
	if (android) return false;
	return DESKTOP || (enabled && state === "granted");
}

export function useSystemNotice(): (messages: readonly MailSummary[]) => void {
	const { key, email } = useAccount();
	const named = useAccounts().accounts.length > 1;
	const enabled = usePref("notify.system");
	return React.useCallback(
		(messages: readonly MailSummary[]) => {
			const items = newMailForDesktop(messages, { enabled, focused: document.hasFocus() });
			if (!items) return;
			const mailbox = { account: key, label: email };
			const android = ravenAndroid();
			if (android) {
				const notice = androidNotice(items, mailbox, named);
				if (notice) android.notify(notice);
				return;
			}
			const desktop = ravenDesktop();
			if (desktop) desktop.notifyNewMail(items, named ? mailbox : undefined);
			else void showWebNotice(items, mailbox, named);
		},
		[key, email, named, enabled],
	);
}
