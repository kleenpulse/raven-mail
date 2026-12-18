"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount } from "@/components/providers/account-provider";
import { getJson } from "@/hooks/use-mail";
import { useTimeZone } from "@/hooks/use-overview";
import type { PersonPage } from "@/lib/insights/person";
import { focusRefetch, stale } from "@/lib/prefs/query";
import { qk } from "@/lib/query-keys";

export function usePerson(address: string | null) {
	const { email, key: account } = useAccount();
	const tz = useTimeZone();
	return useQuery({
		queryKey: qk.person(email, address ?? "", tz),
		queryFn: ({ signal }) => getJson<PersonPage>(account, `/api/people?${new URLSearchParams({ address: address ?? "", tz })}`, signal),
		enabled: Boolean(address) && Boolean(tz),
		staleTime: stale(60_000),
		refetchOnWindowFocus: focusRefetch,
	});
}
