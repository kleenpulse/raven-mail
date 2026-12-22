import "@/test/dom";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { AndroidFilePart } from "@/lib/android/bridge";

type Toast = { kind: string; title: string; id?: string; description?: string };
const toasts: Toast[] = [];
let next = 0;
const push =
	(kind: string) =>
	(title: string, options: Omit<Toast, "kind" | "title"> = {}) => {
		toasts.push({ kind, title, ...options });
		return options.id ?? `toast-${++next}`;
	};
mock.module("sonner", () => ({
	toast: Object.assign(push("plain"), {
		loading: push("loading"),
		success: push("success"),
		error: push("error"),
		dismiss: (id: string) => void toasts.push({ kind: "dismiss", title: "", id }),
	}),
}));

const { installShell } = await import("@/test/helpers/phone");
const { ravenAndroid } = await import("./bridge");
const { APP_FOLDER, FILE_PART_BYTES, blobLink, bringSharedFiles, handToPhone, receiveFile, sendFile } = await import("./files");
const { useComposeStore } = await import("@/lib/store/compose");

const realFetch = globalThis.fetch;
const parts = (calls: { method: string; options: unknown }[]) =>
	calls.filter((call) => call.method === "file").map((call) => call.options as AndroidFilePart);

function served(blob: Blob) {
	globalThis.fetch = (async () => new Response(blob)) as unknown as typeof fetch;
}

beforeEach(() => {
	toasts.length = 0;
	next = 0;
});

afterEach(() => {
	document.body.innerHTML = "";
	useComposeStore.getState().closeCompose();
	delete window.Capacitor;
	globalThis.fetch = realFetch;
});

describe("which clicks are files", () => {
	const click = (html: string, at = "a") => {
		document.body.innerHTML = html;
		return blobLink(document.querySelector(at));
	};

	test("a download saves under its own name, also when the click lands on the icon inside", () => {
		expect(click('<a href="blob:https://x/1" download="report.pdf"><i></i></a>', "i")).toEqual({
			href: "blob:https://x/1",
			name: "report.pdf",
			open: false,
		});
	});

	test("a new-tab link opens in another app", () => {
		expect(click('<a href="blob:https://x/1" target="_blank" data-filename="report.pdf">Open</a>')).toEqual({
			href: "blob:https://x/1",
			name: "report.pdf",
			open: true,
		});
	});

	test("every other click is left alone", () => {
		expect(click('<a href="/api/mail/attachment?part=2" download="a.pdf">Save</a>')).toBeNull();
		expect(click('<a href="https://example.com" target="_blank">Site</a>')).toBeNull();
		expect(click('<a href="blob:https://x/1">Here</a>')).toBeNull();
		expect(click("<button>Go</button>", "button")).toBeNull();
		expect(blobLink(null)).toBeNull();
	});
});

describe("sending a file to the phone", () => {
	test("goes in order, in parts that add up to the same bytes", async () => {
		const shell = installShell((_method, options) => ((options as AndroidFilePart).last ? { where: "downloads" } : {}));
		const bytes = new Uint8Array(FILE_PART_BYTES * 2 + 5).map((_, i) => i % 251);
		const where = await sendFile(ravenAndroid()!, new Blob([bytes], { type: "application/pdf" }), "big.pdf", false);
		expect(where).toBe("downloads");
		const sent = parts(shell.calls);
		expect(sent.map((part) => [part.index, part.last])).toEqual([
			[0, false],
			[1, false],
			[2, true],
		]);
		expect(new Set(sent.map((part) => part.id)).size).toBe(1);
		expect(sent.every((part) => part.name === "big.pdf" && part.type === "application/pdf" && !part.open)).toBe(true);
		expect(Buffer.concat(sent.map((part) => Buffer.from(part.data, "base64"))).equals(Buffer.from(bytes))).toBe(true);
	});

	test("a file of exactly one part, and an empty one, are a single last part", async () => {
		const shell = installShell(() => ({ where: "opened" }));
		await sendFile(ravenAndroid()!, new Blob([new Uint8Array(FILE_PART_BYTES)]), "a.bin", true);
		await sendFile(ravenAndroid()!, new Blob([]), "b.txt", true);
		expect(parts(shell.calls).map((part) => [part.index, part.last, part.data.length > 0])).toEqual([
			[0, true, true],
			[0, true, false],
		]);
	});
});

describe("what the user is told", () => {
	test("a saved file says where it is", async () => {
		installShell(() => ({ where: "downloads" }));
		served(new Blob(["hi"]));
		await handToPhone({ href: "blob:x", name: "notes.txt", open: false });
		expect(toasts.map((toast) => [toast.kind, toast.title])).toEqual([
			["loading", "Saving notes.txt…"],
			["success", "Saved notes.txt"],
		]);
		expect(toasts[1]).toMatchObject({ id: "toast-1", description: "It's in your Downloads." });
	});

	test("on an old Android it names the app's own folder", async () => {
		installShell(() => ({ where: "app" }));
		served(new Blob(["hi"]));
		await handToPhone({ href: "blob:x", name: "notes.txt", open: false });
		expect(toasts.at(-1)!.description).toBe(`It's in ${APP_FOLDER}.`);
	});

	test("an opened file needs no words once the other app is up", async () => {
		installShell(() => ({ where: "opened" }));
		served(new Blob(["hi"]));
		await handToPhone({ href: "blob:x", name: "notes.txt", open: true });
		expect(toasts.map((toast) => toast.kind)).toEqual(["loading", "dismiss"]);
	});

	test("with no app for the file it says so, and other failures stay plain", async () => {
		served(new Blob(["hi"]));
		installShell(() => {
			throw Object.assign(new Error("none"), { code: "no_app" });
		});
		await handToPhone({ href: "blob:x", name: "model.step", open: true });
		expect(toasts.at(-1)).toMatchObject({
			kind: "error",
			title: "Couldn't open model.step",
			description: "No app on this phone opens that kind of file.",
		});
		installShell(() => {
			throw new Error("disk full");
		});
		await handToPhone({ href: "blob:x", name: "a.txt", open: false });
		expect(toasts.at(-1)).toMatchObject({ kind: "error", title: "Couldn't save a.txt" });
		expect(toasts.at(-1)!.description).toBeUndefined();
	});
});

describe("files another app shares into Raven", () => {
	type OnPhone = { name: string; type?: string; bytes: Uint8Array };
	const text = (value: string) => new TextEncoder().encode(value);
	const compose = () => useComposeStore.getState();
	const writeMail = () => compose().openCompose("new", { subject: "cat.jpg" }, { attachmentsLoading: true });
	const tooBig = (name: string) => Object.assign(new Error("That file is too big to add."), { code: "too_big", data: { name } });
	const asked = (calls: { options: unknown }[]) => calls.map(({ options }) => Object.values(options as { id: string; index: number }).join(":"));

	function phoneWith(files: Record<string, OnPhone | Error>, before: () => void = () => {}) {
		return installShell((_method, options) => {
			const { id, index } = options as { id: string; index: number };
			before();
			const file = files[id];
			if (!file || file instanceof Error) throw file ?? Object.assign(new Error("gone"), { code: "failed" });
			const bytes = file.bytes.slice(index * FILE_PART_BYTES, (index + 1) * FILE_PART_BYTES);
			return { name: file.name, type: file.type ?? "", last: bytes.length < FILE_PART_BYTES, data: Buffer.from(bytes).toString("base64") };
		});
	}

	test("a file arrives whole, piece by piece, with its name and type", async () => {
		const bytes = new Uint8Array(FILE_PART_BYTES * 2 + 9).map((_, i) => i % 251);
		const shell = phoneWith({ a: { name: "cat.jpg", type: "image/jpeg", bytes } });
		const file = await receiveFile(ravenAndroid()!, "a");
		expect([file.name, file.type, file.size]).toEqual(["cat.jpg", "image/jpeg", bytes.length]);
		expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
		expect(asked(shell.calls)).toEqual(["a:0", "a:1", "a:2"]);
	});

	test("all of them are offered to the message that waits for them", async () => {
		phoneWith({ a: { name: "cat.jpg", type: "image/jpeg", bytes: text("cat") }, b: { name: "notes.pdf", bytes: text("notes") } });
		writeMail();
		await bringSharedFiles(ravenAndroid()!, ["a", "b"]);
		expect(compose().offered.map((file) => [file.name, file.size])).toEqual([
			["cat.jpg", 3],
			["notes.pdf", 5],
		]);
		expect(compose().attachmentsLoading).toBe(false);
		expect(toasts).toEqual([]);
	});

	test("one that is too big is named, those that can't be read are counted, the rest still come", async () => {
		phoneWith({ a: tooBig("film.mp4"), b: { name: "notes.txt", bytes: text("notes") } });
		writeMail();
		await bringSharedFiles(ravenAndroid()!, ["a", "gone", "b", "lost"]);
		expect(compose().offered.map((file) => file.name)).toEqual(["notes.txt"]);
		expect(toasts.map((toast) => [toast.kind, toast.title])).toEqual([
			["error", '"film.mp4" doesn\'t fit.'],
			["error", "Couldn't read 2 shared files."],
		]);
		expect(toasts[0]!.description).toMatch(/can add up to about \d+ MB/);
	});

	test("a message whose only file can't be read is still free to be sent", async () => {
		phoneWith({});
		writeMail();
		await bringSharedFiles(ravenAndroid()!, ["gone"]);
		expect(compose()).toMatchObject({ open: true, attachmentsLoading: false, offered: [] });
		expect(toasts.map((toast) => toast.title)).toEqual(["Couldn't read a shared file."]);
	});

	test("once far more than a message holds has come over, the rest stay on the phone", async () => {
		const shell = phoneWith({ a: { name: "a.bin", bytes: text("1234") }, b: { name: "b.bin", bytes: text("1234") } });
		writeMail();
		await bringSharedFiles(ravenAndroid()!, ["a", "b", "c"], 3);
		expect(asked(shell.calls)).toEqual(["a:0"]);
		expect(compose().offered.map((file) => file.name)).toEqual(["a.bin"]);
		expect(toasts.map((toast) => toast.title)).toEqual(["Those files don't all fit."]);
	});

	test("nothing lands once the message is closed, or another one took its place", async () => {
		for (const leave of [() => compose().closeCompose(), () => void compose().openCompose("new", { subject: "Another" }, { force: true })]) {
			const shell = phoneWith({ a: { name: "cat.jpg", bytes: text("cat") }, b: { name: "dog.jpg", bytes: text("dog") } }, leave);
			writeMail();
			await bringSharedFiles(ravenAndroid()!, ["a", "b"]);
			expect(asked(shell.calls)).toEqual(["a:0"]);
			expect(compose().offered).toEqual([]);
			expect(toasts).toEqual([]);
		}
	});
});
