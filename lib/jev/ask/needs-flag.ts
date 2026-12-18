import type { MessagesCache } from "@/lib/mail/cache-pages";

export function needsFlag(
	lists: readonly (MessagesCache | undefined)[],
	uids: readonly string[],
	flag: "seen" | "flagged",
): string[] {
	const set = new Set<string>();
	for (const list of lists) {
		for (const page of list?.pages ?? []) {
			for (const message of page.messages) {
				if (message.flags[flag]) set.add(message.uid);
			}
		}
	}
	return uids.filter((uid) => !set.has(uid));
}
