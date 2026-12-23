"use client";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { logoutAction, signOutAccountAction } from "@/lib/actions/auth";
import { forgetCompose, useComposeStore } from "@/lib/store/compose";
import { exportRun } from "@/lib/store/export-run";
import { forgetWeatherPlace } from "@/hooks/use-local-weather";
import { stopPreloading } from "@/hooks/use-preload-in-view";
import { commitMovesNow } from "@/hooks/use-deferred-mail-action";
import { sendWaitingNow } from "@/hooks/use-undo-send";
import { forgetPersistedQueries } from "@/lib/query-persist";
import { forgetPreviews } from "@/lib/mail/preview-cache";
import { forgetHiddenLife, showAllLifeCards } from "@/lib/life/hidden";
import { forgetAskTurns } from "@/components/jev/ask-store";
import { forgetOtherMail, resumeWatching, stopWatching } from "@/lib/mail/other-mail";
import { useAccounts, type Account } from "@/components/providers/account-provider";
import { unbindAccount } from "@/lib/account-bind";
import { qk } from "@/lib/query-keys";
import { signOutNote } from "@/lib/scheduled/when";
import type { ScheduledView } from "@/lib/scheduled/types";

/** Nothing from any signed-in mailbox may survive into the next session on this device. */
export function useSignOut() {
	const queryClient = useQueryClient();
	return async () => {
		// An export in flight belongs to this mailbox; its partial file is discarded.
		exportRun.abort();
		// Before the clear: a preload landing after it would put this mailbox's mail back.
		stopPreloading();
		const waiting = queryClient
			.getQueriesData<ScheduledView[]>({ predicate: (query) => query.queryKey[2] === "scheduled" })
			.reduce((n, [, items]) => n + (items?.length ?? 0), 0);
		if (waiting) toast.warning("Scheduled messages are waiting", { description: signOutNote(waiting), duration: 20_000 });
		queryClient.clear();
		forgetPreviews();
		// Where this person said they are is theirs, not the next person's on this device.
		forgetWeatherPlace();
		await forgetPersistedQueries();
		useComposeStore.getState().closeCompose();
		forgetCompose();
		showAllLifeCards();
		forgetOtherMail();
		try {
			sessionStorage.clear();
		} catch {
			/* storage unavailable */
		}
		unbindAccount();
		await logoutAction();
	};
}

export function useSignOutMailbox() {
	const queryClient = useQueryClient();
	const { accounts, switchTo } = useAccounts();
	const signOutAll = useSignOut();
	return async (leaving: Account) => {
		const next = accounts.find((a) => a.key !== leaving.key);
		if (!next) return signOutAll();
		if (exportRun.mailbox() === leaving.key) exportRun.abort();
		stopPreloading();
		commitMovesNow();
		await sendWaitingNow();
		stopWatching(leaving.key);
		switchTo(next.key);
		try {
			await signOutAccountAction(leaving.key);
		} catch (err) {
			resumeWatching(leaving.key);
			throw err;
		}
		const waiting = queryClient.getQueryData<ScheduledView[]>(qk.scheduled(leaving.email))?.length ?? 0;
		queryClient.removeQueries({ queryKey: qk.all(leaving.email) });
		forgetPreviews();
		forgetCompose(leaving.key);
		forgetAskTurns(leaving.key);
		forgetHiddenLife(leaving.key);
		forgetOtherMail(leaving.key);
		toast(`Signed out of ${leaving.email}`, waiting ? { description: signOutNote(waiting), duration: 20_000 } : undefined);
	};
}
