import net, { type AddressInfo } from "node:net";
import type { MailSession } from "@/lib/session";
import { makeSession } from "./session";

type Options = { capabilities?: string; permanentFlags?: string };

export async function startImapServer({ capabilities = "IMAP4rev1 ID", permanentFlags = "\\Seen \\Flagged \\Answered \\Deleted \\*" }: Options = {}) {
	const lines: string[] = [];
	const refuse = new Set<string>();
	const hangUp = new Set<string>();
	const slam = new Set<string>();
	const bye = new Set<string>();
	const opened = ["* 1 EXISTS", "* OK [UIDVALIDITY 1] ok", "* OK [UIDNEXT 8] ok", `* OK [PERMANENTFLAGS (${permanentFlags})] ok`];
	const answers: Record<string, string[]> = {
		CAPABILITY: [`* CAPABILITY ${capabilities}`],
		ID: ["* ID NIL"],
		LIST: ['* LIST (\\HasNoChildren) "/" INBOX', '* LIST (\\HasNoChildren \\Trash) "/" Trash'],
		EXAMINE: opened,
		SELECT: opened,
		SEARCH: ["* SEARCH"],
		"UID SEARCH": ["* SEARCH"],
		LOGOUT: ["* BYE bye"],
	};
	const nameOf = (line: string) => {
		const [, first = "", second = ""] = line.split(" ");
		return first === "UID" ? `UID ${second}` : first;
	};
	const server = net.createServer((socket) => {
		socket.on("error", () => {});
		socket.write("* OK ready\r\n");
		let rest = "";
		socket.on("data", (chunk) => {
			const parts = (rest + chunk.toString()).split("\r\n");
			rest = parts.pop() ?? "";
			for (const line of parts) {
				lines.push(line);
				const tag = line.split(" ")[0];
				const name = nameOf(line);
				if (hangUp.has(name)) return void socket.end();
				if (slam.has(name)) return void socket.resetAndDestroy();
				if (bye.has(name)) {
					socket.write(`${tag} BYE shutting down\r\n`);
					continue;
				}
				const untagged = line.endsWith('LIST "" ""') ? ['* LIST (\\Noselect) "/" ""'] : (answers[name] ?? []);
				const moved = name === "UID COPY" || name === "UID MOVE" ? "[COPYUID 1 7 42] " : "";
				const verdict = refuse.has(name) ? "NO [OVERQUOTA] mailbox is full" : `OK ${moved}done`;
				socket.write([...(refuse.has(name) ? [] : untagged), `${tag} ${verdict}`, ""].join("\r\n"));
				if (name === "LOGOUT") socket.end();
			}
		});
	});
	await new Promise<void>((done) => void server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	return {
		lines,
		refuse,
		hangUp,
		slam,
		bye,
		reset: () => {
			lines.length = 0;
			for (const set of [refuse, hangUp, slam, bye]) set.clear();
		},
		session: (): MailSession => makeSession({ dev: false, imap: { host: "127.0.0.1", port, secure: false } }),
		line: (name: string) => lines.find((line) => nameOf(line) === name),
		changes: () => lines.filter((line) => /^UID (COPY|MOVE|STORE|EXPUNGE)$|^EXPUNGE$/.test(nameOf(line))).map((line) => line.slice(line.indexOf(" ") + 1)),
		close: () => void server.close(),
	};
}
