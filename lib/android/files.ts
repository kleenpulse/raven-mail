import { toast } from "sonner";
import { ravenAndroid, type AndroidFileResult, type RavenAndroid } from "@/lib/android/bridge";
import { base64ToBytes, bytesToBase64 } from "@/lib/mail/attachment";
import { fileAllowanceMb } from "@/lib/mail/inline-images";
import { useComposeStore } from "@/lib/store/compose";

export const FILE_PART_BYTES = 768 * 1024;
export const SHARED_BYTES = 256 * 1024 * 1024;
export const APP_FOLDER = "Android/data/io.github.kleenpulse.raven/files/Download";

export type BlobLink = { href: string; name: string; open: boolean };

export function blobLink(target: EventTarget | null): BlobLink | null {
	const link = target instanceof Element ? target.closest<HTMLAnchorElement>('a[href^="blob:"]') : null;
	if (!link) return null;
	const open = !link.hasAttribute("download");
	if (open && link.target !== "_blank") return null;
	return { href: link.href, name: link.getAttribute("download") || link.dataset.filename || "file", open };
}

export async function sendFile(android: RavenAndroid, blob: Blob, name: string, open: boolean): Promise<AndroidFileResult> {
	const id = crypto.randomUUID();
	for (let index = 0; ; index++) {
		const start = index * FILE_PART_BYTES;
		const last = start + FILE_PART_BYTES >= blob.size;
		const bytes = new Uint8Array(await blob.slice(start, start + FILE_PART_BYTES).arrayBuffer());
		const result = await android.file({ id, index, last, open, name, type: blob.type, data: bytesToBase64(bytes) });
		if (last) return result;
	}
}

export async function handToPhone({ href, name, open }: BlobLink): Promise<void> {
	const android = ravenAndroid();
	if (!android) return;
	const id = toast.loading(open ? `Opening ${name}…` : `Saving ${name}…`);
	try {
		const blob = await (await fetch(href)).blob();
		const result = await sendFile(android, blob, name, open);
		if (open) toast.dismiss(id);
		else toast.success(`Saved ${name}`, { id, description: result === "app" ? `It's in ${APP_FOLDER}.` : "It's in your Downloads." });
	} catch (err) {
		const noApp = (err as { code?: unknown } | null)?.code === "no_app";
		toast.error(open ? `Couldn't open ${name}` : `Couldn't save ${name}`, {
			id,
			description: noApp ? "No app on this phone opens that kind of file." : undefined,
		});
	}
}

export async function receiveFile(android: RavenAndroid, id: string): Promise<File> {
	const parts: BlobPart[] = [];
	for (let index = 0; ; index++) {
		const part = await android.shared(id, index);
		parts.push(base64ToBytes(part.data));
		if (part.last) return new File(parts, part.name, { type: part.type });
	}
}

export async function bringSharedFiles(android: RavenAndroid, ids: readonly string[], room = SHARED_BYTES): Promise<void> {
	const { session } = useComposeStore.getState();
	const left = () => !useComposeStore.getState().open || useComposeStore.getState().session !== session;
	const files: File[] = [];
	const tooBig: string[] = [];
	let unread = 0;
	let total = 0;
	for (const id of ids) {
		if (total > room) {
			tooBig.push("");
			continue;
		}
		try {
			const file = await receiveFile(android, id);
			files.push(file);
			total += file.size;
		} catch (err) {
			const { code, data } = (err ?? {}) as { code?: unknown; data?: { name?: unknown } };
			if (code === "too_big") tooBig.push(typeof data?.name === "string" ? data.name : "");
			else unread++;
		}
		if (left()) return;
	}
	useComposeStore.getState().offerFiles(files);
	if (tooBig.length) {
		toast.error(tooBig[0] ? `"${tooBig[0]}" doesn't fit.` : "Those files don't all fit.", {
			description: `The files in one message can add up to about ${fileAllowanceMb()} MB.`,
		});
	}
	if (unread) toast.error(unread === 1 ? "Couldn't read a shared file." : `Couldn't read ${unread} shared files.`);
}
