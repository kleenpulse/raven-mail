import { afterEach, describe, expect, test } from "bun:test";
import net from "node:net";
import { buildRawMessage, sendRaw, SendUnsureError } from "@/lib/mail/smtp";
import { SendCancelledError } from "@/lib/mail/send-cancel";
import { makeSession } from "@/test/helpers/session";

type Inbox = {
	accepted: string[];
	commands: string[];
	onCommand?: (line: string) => void | Promise<void>;
	onMail?: string | "hang up";
	auth?: string;
};

const servers: net.Server[] = [];

async function smtpServer(inbox: Inbox): Promise<number> {
	const server = net.createServer((socket) => {
		let buffer = "";
		let inData = false;
		let busy = Promise.resolve();
		socket.on("error", () => undefined);
		socket.write("220 test ESMTP\r\n");
		const handle = async (line: string) => {
			inbox.commands.push(line.split(" ")[0]!.toUpperCase());
			await inbox.onCommand?.(line);
			if (/^EHLO/i.test(line)) socket.write("250-test\r\n250 AUTH PLAIN LOGIN\r\n");
			else if (/^AUTH/i.test(line)) socket.write(`${inbox.auth ?? "235 ok"}\r\n`);
			else if (/^DATA/i.test(line)) {
				inData = true;
				socket.write("354 go\r\n");
			} else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
			else socket.write("250 ok\r\n");
		};
		const drain = async () => {
			for (;;) {
				if (inData) {
					const end = buffer.indexOf("\r\n.\r\n");
					if (end < 0) return;
					inbox.accepted.push(buffer.slice(0, end + 2));
					buffer = buffer.slice(end + 5);
					inData = false;
					if (inbox.onMail === "hang up") return void socket.destroy();
					socket.write(`${inbox.onMail ?? "250 queued"}\r\n`);
					continue;
				}
				const eol = buffer.indexOf("\r\n");
				if (eol < 0) return;
				const line = buffer.slice(0, eol);
				buffer = buffer.slice(eol + 2);
				await handle(line);
			}
		};
		socket.on("data", (chunk) => {
			buffer += chunk.toString("latin1");
			busy = busy.then(drain);
		});
	});
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return (server.address() as net.AddressInfo).port;
}

const sessionOn = (port: number) =>
	makeSession({ dev: false, email: "me@home.example", smtp: { host: "127.0.0.1", port, secure: false } });

const draft = (text = "Hello there.\r\n.a line that starts with a dot") => ({ to: "ada@example.com", cc: "", bcc: "", subject: "Plan", text });

const settle = () => new Promise((r) => setTimeout(r, 50));

afterEach(async () => {
	await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

describe("sendRaw: did the mail server take it?", () => {
	async function failing(inbox: Partial<Inbox>, port?: number) {
		const box: Inbox = { accepted: [], commands: [], ...inbox };
		const session = sessionOn(port ?? (await smtpServer(box)));
		const { raw, envelope } = await buildRawMessage(session, draft());
		const err = await sendRaw(session, raw, envelope, new AbortController().signal).then(
			() => null,
			(e: unknown) => e as Error,
		);
		return { err, accepted: box.accepted.length };
	}

	test("the line drops right after it had the whole mail: nobody can know", async () => {
		const { err, accepted } = await failing({ onMail: "hang up" });
		expect(err).toBeInstanceOf(SendUnsureError);
		expect(accepted).toBe(1);
	});

	test("it answers no to the whole mail: not sent", async () => {
		const { err } = await failing({ onMail: "552 mailbox full" });
		expect(err).not.toBeInstanceOf(SendUnsureError);
		expect(err!.message).toContain("552 mailbox full");
	});

	test("a wrong password, or nobody there: not sent", async () => {
		const password = await failing({ auth: "535 wrong password" });
		expect(password.err).not.toBeInstanceOf(SendUnsureError);
		expect(password.err).toMatchObject({ code: "EAUTH" });
		const empty = net.createServer();
		await new Promise<void>((resolve) => empty.listen(0, "127.0.0.1", resolve));
		const { port } = empty.address() as net.AddressInfo;
		await new Promise((resolve) => empty.close(resolve));
		const nobody = await failing({}, port);
		expect(nobody.err).toBeInstanceOf(Error);
		expect(nobody.err).not.toBeInstanceOf(SendUnsureError);
	});
});

describe("sendRaw with a cancel signal", () => {
	test("not cancelled: the server gets the same message it gets without a signal", async () => {
		const inbox: Inbox = { accepted: [], commands: [] };
		const session = sessionOn(await smtpServer(inbox));
		const { raw, envelope } = await buildRawMessage(session, draft());
		await sendRaw(session, raw, envelope);
		await sendRaw(session, raw, envelope, new AbortController().signal);
		expect(inbox.accepted).toHaveLength(2);
		expect(inbox.accepted[1]).toBe(inbox.accepted[0]!);
		expect(inbox.accepted[0]).toContain("Subject: Plan");
	});

	test("a large message arrives whole through the gate", async () => {
		const inbox: Inbox = { accepted: [], commands: [] };
		const session = sessionOn(await smtpServer(inbox));
		const body = Array.from({ length: 4000 }, (_, i) => `line ${i} of a long message`).join("\r\n");
		const { raw, envelope } = await buildRawMessage(session, draft(body));
		expect(raw.length).toBeGreaterThan(64 * 1024);
		await sendRaw(session, raw, envelope, new AbortController().signal);
		expect(inbox.accepted[0]).toContain("line 3999 of a long message");
		expect(inbox.accepted[0]!.length).toBe(raw.toString("latin1").replace(/\r\n\./g, "\r\n..").length);
	});

	test("cancelled before it starts: nothing connects", async () => {
		const inbox: Inbox = { accepted: [], commands: [] };
		const session = sessionOn(await smtpServer(inbox));
		const { raw, envelope } = await buildRawMessage(session, draft());
		const controller = new AbortController();
		controller.abort();
		await expect(sendRaw(session, raw, envelope, controller.signal)).rejects.toBeInstanceOf(SendCancelledError);
		await settle();
		expect(inbox.commands).toEqual([]);
	});

	test("cancelled while signing in: the server never accepts a message", async () => {
		const controller = new AbortController();
		const inbox: Inbox = {
			accepted: [],
			commands: [],
			onCommand: (line) => {
				if (/^AUTH/i.test(line)) controller.abort();
			},
		};
		const session = sessionOn(await smtpServer(inbox));
		const { raw, envelope } = await buildRawMessage(session, draft());
		await expect(sendRaw(session, raw, envelope, controller.signal)).rejects.toBeInstanceOf(SendCancelledError);
		await settle();
		expect(inbox.accepted).toEqual([]);
	});

	test("cancelled part way through a large upload: the server never accepts it", async () => {
		const controller = new AbortController();
		const inbox: Inbox = {
			accepted: [],
			commands: [],
			onCommand: async (line) => {
				if (!/^RCPT/i.test(line)) return;
				await new Promise((r) => setTimeout(r, 30));
				controller.abort();
			},
		};
		const session = sessionOn(await smtpServer(inbox));
		const body = Array.from({ length: 40_000 }, (_, i) => `line ${i} of a long message`).join("\r\n");
		const { raw, envelope } = await buildRawMessage(session, draft(body));
		await expect(sendRaw(session, raw, envelope, controller.signal)).rejects.toBeInstanceOf(SendCancelledError);
		await settle();
		expect(inbox.accepted).toEqual([]);
	});

	test("cancelled after the server took it: the send stands", async () => {
		const controller = new AbortController();
		const inbox: Inbox = { accepted: [], commands: [], onCommand: (line) => void (/^QUIT/i.test(line) && controller.abort()) };
		const session = sessionOn(await smtpServer(inbox));
		const { raw, envelope } = await buildRawMessage(session, draft());
		const sending = sendRaw(session, raw, envelope, controller.signal);
		await sending;
		expect(inbox.accepted).toHaveLength(1);
	});
});
