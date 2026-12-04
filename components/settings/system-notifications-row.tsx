"use client";

import * as React from "react";
import { Switch } from "@/components/ui/switch";
import { PrefSwitchRow, SettingRow } from "@/components/settings/setting-row";
import { useWebNotifyState } from "@/hooks/use-system-notice";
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

export function SystemNotificationsRow() {
	return DESKTOP ? <PrefSwitchRow id="system-notifications" pref="notify.system" /> : <WebNotificationsRow />;
}
