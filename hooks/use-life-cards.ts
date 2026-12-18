"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount } from "@/components/providers/account-provider";
import { getJson } from "@/hooks/use-mail";
import { useTimeZone } from "@/hooks/use-overview";
import type { LifeResponse } from "@/lib/life/types";
import { focusRefetch, stale } from "@/lib/prefs/query";
import { usePref } from "@/lib/prefs/store";
import { qk } from "@/lib/query-keys";

export function useLifeCards() {
	const { email, key: account } = useAccount();
	const tz = useTimeZone();
	const on = usePref("overview.lifeCards");
	return useQuery({
		queryKey: qk.life(email, tz),
		queryFn: ({ signal }) => getJson<LifeResponse>(account, `/api/life?${new URLSearchParams({ tz })}`, signal),
		enabled: on && Boolean(tz),
		staleTime: stale(5 * 60_000),
		refetchOnWindowFocus: focusRefetch,
	});
}
