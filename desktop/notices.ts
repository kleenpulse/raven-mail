export type Closable = { close(): void };

export type NoticeAbout = { account?: string; uids: readonly string[] };

export const MAX_KEPT = 100;

export type NoticeBook<T extends Closable> = {
	add(notice: T, about?: NoticeAbout): void;
	forget(notice: T): void;
	read(account: string, uids: readonly string[]): number;
	readonly size: number;
};

export function createNoticeBook<T extends Closable>(max = MAX_KEPT): NoticeBook<T> {
	const kept = new Map<T, { account?: string; uids: Set<string> } | null>();
	return {
		add(notice, about) {
			kept.delete(notice);
			kept.set(notice, about ? { account: about.account, uids: new Set(about.uids) } : null);
			for (const oldest of kept.keys()) {
				if (kept.size <= max) break;
				kept.delete(oldest);
			}
		},
		forget(notice) {
			kept.delete(notice);
		},
		read(account, uids) {
			let closed = 0;
			for (const [notice, about] of [...kept]) {
				if (!about || (about.account !== undefined && about.account !== account)) continue;
				for (const uid of uids) about.uids.delete(uid);
				if (about.uids.size > 0) continue;
				kept.delete(notice);
				notice.close();
				closed++;
			}
			return closed;
		},
		get size() {
			return kept.size;
		},
	};
}
