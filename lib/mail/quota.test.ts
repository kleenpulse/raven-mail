import { describe, expect, test } from "bun:test";
import type { ImapFlow } from "imapflow";
import quotaCommand from "imapflow/lib/commands/quota.js";
import { mailDiagnostics } from "@/lib/integrations/diagnostics/mail";
import { storageUse } from "@/lib/mail/quota";
import { makeSession } from "@/test/helpers/session";

const GB = 1024 ** 3;

type Answer = { usedKb: number; limitKb: number } | "no quota" | "refused";

function mailServer(answer: Answer) {
	const atom = (value: string) => ({ type: "ATOM", value });
	const connection = {
		states: { AUTHENTICATED: 2, SELECTED: 3 },
		state: 2,
		capabilities: new Map([["QUOTA", true]]),
		namespace: { prefix: "", delimiter: "/" },
		enabled: new Set<string>(),
		log: { warn: () => {} },
		exec: async (_command: string, _attributes: unknown, { untagged }: { untagged: Record<string, (reply: unknown) => Promise<void>> }) => {
			if (answer === "refused") throw new Error("NO");
			if (answer !== "no quota") {
				await untagged.QUOTA!({ attributes: [atom(""), [atom("STORAGE"), atom(String(answer.usedKb)), atom(String(answer.limitKb))]] });
			}
			return { next: () => {} };
		},
	};
	return {
		capabilities: connection.capabilities,
		getQuota: (path = "INBOX") => (quotaCommand as (connection: unknown, path: string) => ReturnType<ImapFlow["getQuota"]>)(connection, path),
	};
}

async function serverFeatures(answer: Answer) {
	const { steps } = mailDiagnostics(makeSession({ dev: false }));
	const step = steps.find((s) => s.id === "features")!;
	return step.run({ held: { client: mailServer(answer) as unknown as ImapFlow, release: () => {} } });
}

describe("how full a mailbox is", () => {
	test("reads the numbers the mail library really gives", async () => {
		expect(await storageUse(mailServer({ usedKb: 6 * 1024 ** 2, limitKb: 15 * 1024 ** 2 }))).toEqual({ usedBytes: 6 * GB, limitBytes: 15 * GB });
	});

	test("an empty mailbox has used nothing", async () => {
		expect(await storageUse(mailServer({ usedKb: 0, limitKb: 1024 }))).toEqual({ usedBytes: 0, limitBytes: 1024 ** 2 });
	});

	test("says nothing when the server gives no limit or refuses", async () => {
		expect(await storageUse(mailServer("no quota"))).toBeUndefined();
		expect(await storageUse(mailServer("refused"))).toBeUndefined();
		expect(await storageUse({ getQuota: () => Promise.reject(new Error("closed")) })).toBeUndefined();
	});

	test("the mailbox check shows the space in use", async () => {
		expect(await serverFeatures({ usedKb: 6 * 1024 ** 2, limitKb: 15 * 1024 ** 2 })).toBe("QUOTA · 6.0 GB of 15.0 GB used");
	});

	test("the mailbox check warns from 90 percent", async () => {
		expect(await serverFeatures({ usedKb: 89, limitKb: 100 })).toBeString();
		expect(await serverFeatures({ usedKb: 14 * 1024 ** 2, limitKb: 15 * 1024 ** 2 })).toEqual({
			detail: "QUOTA · 14.0 GB of 15.0 GB used — nearly full, new mail may bounce",
			warn: true,
		});
	});
});
