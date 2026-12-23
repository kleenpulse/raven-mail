"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { getJson, sendJson } from "@/hooks/use-mail";
import { sendWaitingNow } from "@/hooks/use-undo-send";
import { forgetBoardState, stopBoardSync } from "@/lib/overview-board/state";
import { qk } from "@/lib/query-keys";
import type { DeletedSavedData, SavedCounts } from "@/lib/saved-data/types";
import type { ScheduledView } from "@/lib/scheduled/types";
import { forgetTourState, stopTourSync } from "@/lib/tour/state";

const ENDPOINT = "/api/account/data";

export function useSavedCounts(enabled: boolean) {
	const { email, key: account } = useAccount();
	return useQuery({
		queryKey: qk.savedData(email),
		queryFn: ({ signal }) => getJson<SavedCounts | null>(account, ENDPOINT, signal),
		enabled,
		staleTime: 0,
		gcTime: 0,
		retry: false,
		refetchOnWindowFocus: false,
	});
}

export function useDeleteSavedData() {
	const queryClient = useQueryClient();
	const { email, key: account } = useAccount();
	const several = useAccounts().accounts.length > 1;
	return async (): Promise<DeletedSavedData> => {
		if (several) await sendWaitingNow();
		const resume = [stopBoardSync(account), stopTourSync(account)];
		let deleted: DeletedSavedData;
		try {
			deleted = await sendJson<DeletedSavedData>(account, "DELETE", ENDPOINT);
		} catch (err) {
			for (const start of resume) start();
			throw err;
		}
		forgetBoardState(account);
		forgetTourState(account);
		queryClient.setQueryData<ScheduledView[]>(qk.scheduled(email), (list) => list && []);
		return deleted;
	};
}
