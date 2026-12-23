"use client";

import * as React from "react";
import { unstable_rethrow } from "next/navigation";
import { toast } from "sonner";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { useDeleteSavedData, useSavedCounts } from "@/hooks/use-saved-data";
import { useSignOutMailbox } from "@/hooks/use-sign-out";
import { mailWaitsForUndo } from "@/hooks/use-undo-send";
import { toApiError, type ApiError } from "@/lib/api-error";
import { PRIVACY_FACTS } from "@/lib/privacy";
import type { SavedCounts } from "@/lib/saved-data/types";

const some = (n: number, one: string, many = `${one}s`) => (n ? [`${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`] : []);

function savedLines(counts: SavedCounts): string[] {
	return [
		...some(counts.rules, "rule, with its history", "rules, with their history"),
		...some(counts.blocked, "blocked sender"),
		...some(counts.reminders, "reminder"),
		...some(counts.connections, "connection to Slack, Discord or a webhook", "connections to Slack, Discord or a webhook"),
		...some(counts.activity, "line in the activity list of Integrations", "lines in the activity list of Integrations"),
		"How you arranged your Overview, and your place in the welcome tour",
	];
}

function scheduledLine(n: number): string {
	return n === 1 ? "1 scheduled message will be cancelled. It will not be sent." : `${n} scheduled messages will be cancelled. They will not be sent.`;
}

function whatStays(): string {
	const always = "Your mail stays at your mail provider, and your settings stay on this device.";
	if (process.env.RAVEN_DESKTOP_BUILD)
		return `${always} Raven can have up to ${PRIVACY_FACTS.desktopCopies} older copies of its database on this computer, in the folder db.backups. They stay until newer copies replace them, or until you delete that folder. The privacy page says where it is.`;
	return `${always} Backups of the database can keep an old copy for a while. Another device that uses this mailbox in Raven can save its Overview and its place in the tour again.`;
}

function midSendLine(n: number): string | undefined {
	if (!n) return undefined;
	return n === 1
		? "1 scheduled message was being sent at that moment, so it may still go out. Look in Sent."
		: `${n} scheduled messages were being sent at that moment, so they may still go out. Look in Sent.`;
}

function Problem({ error }: { error: ApiError }) {
	return (
		<div role="alert" className="rounded-[16px] bg-critical/8 px-3.5 py-3 text-[13px] ring-1 ring-critical/20">
			<p className="font-medium">{error.message}</p>
			{error.hint && <p className="mt-0.5 text-ink-2">{error.hint}</p>}
		</div>
	);
}

export function DeleteDataRow() {
	const account = useAccount();
	const [open, setOpen] = React.useState(false);
	const [busy, setBusy] = React.useState(false);
	const [failed, setFailed] = React.useState<ApiError | null>(null);
	const [sendsFirst, setSendsFirst] = React.useState(false);
	const several = useAccounts().accounts.length > 1;
	const saved = useSavedCounts(open);
	const deleteSavedData = useDeleteSavedData();
	const signOutMailbox = useSignOutMailbox();
	const counts = saved.isFetching ? undefined : saved.data;
	const problem = failed ?? (saved.isError && !saved.isFetching ? toApiError(saved.error) : null);

	async function run() {
		setBusy(true);
		setFailed(null);
		try {
			const { midSend } = await deleteSavedData();
			setOpen(false);
			toast.success(`Saved data deleted for ${account.email}`, { description: midSendLine(midSend), duration: midSend ? 20_000 : 8000 });
		} catch (err) {
			setFailed(toApiError(err));
			return;
		} finally {
			setBusy(false);
		}
		try {
			await signOutMailbox(account);
		} catch (err) {
			unstable_rethrow(err);
			toast.error("Raven couldn't sign you out", { description: "The saved data is deleted. Use Sign Out in Settings, under Account." });
		}
	}

	return (
		<SettingRow id="delete-data">
			{(labelId) => (
				<Dialog
					open={open}
					onOpenChange={(next) => {
						if (busy) return;
						setFailed(null);
						setSendsFirst(several && mailWaitsForUndo());
						setOpen(next);
					}}
				>
					<DialogTrigger render={<Button variant="destructive" size="pill-sm" aria-describedby={labelId} />}>Delete…</DialogTrigger>
					<DialogContent className="rounded-[24px] p-5">
						<DialogHeader>
							<DialogTitle>Delete saved data?</DialogTitle>
							<DialogDescription>
								{counts === null
									? "This Raven has no database, so it keeps nothing for your mailbox."
									: `Raven deletes what its database holds for ${account.email}, and signs you out of that mailbox. You can't undo this.`}
							</DialogDescription>
						</DialogHeader>
						{saved.isFetching && <p className="text-[13px] text-ink-2">Looking up what is saved…</p>}
						{counts && (
							<div className="space-y-3 text-[13px]">
								<ul className="list-disc space-y-1 pl-5">
									{savedLines(counts).map((line) => (
										<li key={line}>{line}</li>
									))}
								</ul>
								{counts.scheduled > 0 && <p className="font-medium">{scheduledLine(counts.scheduled)}</p>}
								{sendsFirst && <p className="font-medium">A message that you can still undo will be sent first.</p>}
								<p className="text-ink-2">{whatStays()}</p>
							</div>
						)}
						{problem && <Problem error={problem} />}
						<DialogFooter className="-mx-5 -mb-5 rounded-b-[24px] px-5">
							<DialogClose render={<Button variant="surface" size="pill-sm" disabled={busy} />}>{counts === null ? "Close" : "Cancel"}</DialogClose>
							{saved.isError && !saved.isFetching ? (
								<Button variant="surface" size="pill-sm" onClick={() => void saved.refetch()}>
									Try again
								</Button>
							) : (
								counts !== null && (
									<Button variant="destructive" size="pill-sm" disabled={busy || !counts} onClick={() => void run()}>
										{busy ? "Deleting…" : "Delete and sign out"}
									</Button>
								)
							)}
						</DialogFooter>
					</DialogContent>
				</Dialog>
			)}
		</SettingRow>
	);
}
