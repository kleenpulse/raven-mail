import "server-only";
import type { ImapFlow } from "imapflow";

export type StorageUse = { usedBytes: number; limitBytes: number };

export async function storageUse(client: Pick<ImapFlow, "getQuota">, path?: string): Promise<StorageUse | undefined> {
	const quota = await client.getQuota(path).catch(() => false as const);
	const storage: { usage?: number; limit?: number } | undefined = quota ? quota.storage : undefined;
	return storage?.limit ? { usedBytes: storage.usage ?? 0, limitBytes: storage.limit } : undefined;
}
