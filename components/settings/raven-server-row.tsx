"use client";

import * as React from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import { commitMovesNow } from "@/hooks/use-deferred-mail-action";
import { sendWaitingNow } from "@/hooks/use-undo-send";
import { ravenAndroid } from "@/lib/android/bridge";

export function RavenServerRow() {
	const [busy, setBusy] = React.useState(false);

	async function change() {
		setBusy(true);
		try {
			commitMovesNow({ keepalive: true });
			await sendWaitingNow();
		} finally {
			setBusy(false);
			ravenAndroid()?.changeServer();
		}
	}

	return (
		<SettingRow id="raven-server" layout="wide">
			{(labelId) => (
				<div className="flex min-w-0 flex-wrap items-center gap-3 sm:justify-end">
					<span className="min-w-0 truncate font-mono text-[12px] text-ink-2">{window.location.host}</span>
					<Button variant="surface" size="pill-sm" aria-describedby={labelId} disabled={busy} onClick={() => void change()}>
						Change server
					</Button>
				</div>
			)}
		</SettingRow>
	);
}
