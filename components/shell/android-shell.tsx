"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAccounts } from "@/components/providers/account-provider";
import { useAndroidInfo } from "@/hooks/use-android";
import { splitAccountLink } from "@/lib/account-link";
import { ANDROID_CHECK_MINUTES, ravenAndroid } from "@/lib/android/bridge";
import { blobLink, bringSharedFiles, handToPhone } from "@/lib/android/files";
import { pageColor } from "@/lib/android/page-color";
import { isAppPath } from "@/lib/desktop/bridge";
import { mailtoDraft } from "@/lib/mail/headers";
import { usePref } from "@/lib/prefs/store";
import { useComposeStore } from "@/lib/store/compose";

export function AndroidShell() {
	const router = useRouter();
	const { accounts, switchTo } = useAccounts();
	const info = useAndroidInfo();
	const enabled = usePref("notify.system");
	const kinds = usePref("notify.kinds");
	const hideOnLock = usePref("notify.hideOnLock");
	const openCompose = useComposeStore((s) => s.openCompose);

	React.useEffect(() => {
		const android = ravenAndroid();
		return android?.onOpen((target) => {
			if ("compose" in target) {
				const draft = mailtoDraft(target.compose);
				const { files } = target;
				if (draft) openCompose("new", draft, files.length ? { attachmentsLoading: true, onOpen: () => void bringSharedFiles(android, files) } : undefined);
				return;
			}
			if (!isAppPath(target.path)) return;
			const link = splitAccountLink(target.path);
			if (link.account === null) router.push(target.path);
			else switchTo(link.account, link.path);
		});
	}, [router, switchTo, openCompose]);

	React.useEffect(() => {
		if (!ravenAndroid()) return;
		const onClick = (event: MouseEvent) => {
			const link = blobLink(event.target);
			if (!link) return;
			event.preventDefault();
			void handToPhone(link);
		};
		document.addEventListener("click", onClick, true);
		return () => document.removeEventListener("click", onClick, true);
	}, []);

	React.useEffect(() => {
		const android = ravenAndroid();
		if (!android) return;
		let sent = "";
		const send = () => {
			const page = pageColor();
			if (!page || page.color === sent) return;
			sent = page.color;
			android.theme(page.dark, page.color);
		};
		send();
		const themes = new MutationObserver(send);
		themes.observe(document.documentElement, { attributes: true });
		return () => themes.disconnect();
	}, []);

	const granted = info?.notices === "granted";
	React.useEffect(() => {
		if (!info) return;
		ravenAndroid()?.watch({
			enabled: enabled && granted,
			minutes: ANDROID_CHECK_MINUTES,
			kinds,
			accounts: accounts.map((account) => account.key),
			hideOnLock,
		});
	}, [info, enabled, granted, kinds, accounts, hideOnLock]);

	return null;
}
