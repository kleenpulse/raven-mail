"use client";

import * as React from "react";
import { Switch } from "@/components/ui/switch";
import { PrefSwitchRow, SettingRow } from "@/components/settings/setting-row";
import { useAndroidInfo } from "@/hooks/use-android";
import { useWebNotifyState } from "@/hooks/use-system-notice";
import { ANDROID_CHECK_MINUTES, type AndroidNotices } from "@/lib/android/bridge";
import { askAndroidNotices } from "@/lib/android/state";
import { askWebNotify, type WebNotifyState } from "@/lib/notify/web";
import { setPref, usePref } from "@/lib/prefs/store";

const DESKTOP = Boolean(process.env.RAVEN_DESKTOP_BUILD);

const NOTE: Record<WebNotifyState, string | null> = {
	unsupported: "This browser can't show notifications from an open page.",
	denied: "Your browser blocks notifications from Raven. Allow them in the browser's site settings.",
	default: null,
	granted: null,
};

export function WebNotificationsRow() {
	const enabled = usePref("notify.system");
	const state = useWebNotifyState();
	const [busy, setBusy] = React.useState(false);
	const note = NOTE[state];

	async function change(next: boolean) {
		if (!next) {
			setPref("notify.system", false);
			return;
		}
		setBusy(true);
		try {
			if ((await askWebNotify()) === "granted") setPref("notify.system", true);
		} finally {
			setBusy(false);
		}
	}

	return (
		<SettingRow id="system-notifications" layout={note ? "wide" : "inline"}>
			{(labelId) => (
				<div className="flex flex-col items-start sm:items-end">
					<Switch
						checked={enabled && state === "granted"}
						disabled={busy || note !== null}
						onCheckedChange={(next) => void change(next)}
						aria-labelledby={labelId}
						className={note ? "origin-left scale-125 sm:origin-right" : "origin-right scale-125"}
					/>
					<p role="status" className="mt-2 max-w-[34ch] text-[12px] leading-snug text-pretty text-ink-2 empty:mt-0 sm:text-right">
						{note}
					</p>
				</div>
			)}
		</SettingRow>
	);
}

export const ANDROID_LABEL = "Phone Notifications";
export const ANDROID_DESCRIPTION = "Show a notification on your phone when new mail reaches your Inbox. Tap it to open the message.";
export const ANDROID_CLOSED = `Raven checks about every ${ANDROID_CHECK_MINUTES} minutes while it is closed. Android may wait longer to save battery.`;
export const ANDROID_DENIED = "Android blocks notifications from Raven. Allow them in your phone's settings, under Apps, Raven, Notifications.";

export function AndroidNotificationsRow({ notices }: { notices: AndroidNotices }) {
	const enabled = usePref("notify.system");
	const [busy, setBusy] = React.useState(false);

	async function change(next: boolean) {
		if (!next) {
			setPref("notify.system", false);
			return;
		}
		setBusy(true);
		try {
			if ((await askAndroidNotices()) === "granted") setPref("notify.system", true);
		} finally {
			setBusy(false);
		}
	}

	return (
		<SettingRow id="system-notifications" layout="wide" label={ANDROID_LABEL} description={ANDROID_DESCRIPTION}>
			{(labelId) => (
				<div className="flex flex-col items-start sm:items-end">
					<Switch
						checked={enabled && notices === "granted"}
						disabled={busy}
						onCheckedChange={(next) => void change(next)}
						aria-labelledby={labelId}
						className="origin-left scale-125 sm:origin-right"
					/>
					<p role="status" className="mt-2 max-w-[34ch] text-[12px] leading-snug text-pretty text-ink-2 sm:text-right">
						{notices === "denied" ? ANDROID_DENIED : ANDROID_CLOSED}
					</p>
				</div>
			)}
		</SettingRow>
	);
}

export function SystemNotificationsRow() {
	const android = useAndroidInfo();
	if (android) return <AndroidNotificationsRow notices={android.notices} />;
	return DESKTOP ? <PrefSwitchRow id="system-notifications" pref="notify.system" /> : <WebNotificationsRow />;
}
