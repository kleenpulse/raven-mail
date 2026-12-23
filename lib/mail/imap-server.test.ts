import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import net, { type AddressInfo } from "node:net";
import { release } from "node:os";
import { mailDiagnostics } from "@/lib/integrations/diagnostics/mail";
import { verifyCredentials } from "@/lib/mail/imap";
import { getSnapshot } from "@/lib/mail/snapshot";
import { makeSession } from "@/test/helpers/session";

const lines: string[] = [];
const ANSWERS: Record<string, string[]> = {
  CAPABILITY: ["* CAPABILITY IMAP4rev1 ID"],
  ID: ["* ID NIL"],
  LIST: ['* LIST (\\HasNoChildren) "/" INBOX', '* LIST (\\HasNoChildren) "/" Notes'],
  EXAMINE: ["* 0 EXISTS", "* OK [UIDVALIDITY 1] ok", "* OK [UIDNEXT 1] ok"],
  LOGOUT: ["* BYE bye"],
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
      const [tag, command = ""] = line.split(" ");
      const verdict = command === "STATUS" ? "NO not allowed" : "OK done";
      socket.write([...(ANSWERS[command] ?? []), `${tag} ${verdict}`, ""].join("\r\n"));
      if (command === "LOGOUT") socket.end();
    }
  });
});

const session = () => {
  const { port } = server.address() as AddressInfo;
  return makeSession({ dev: false, imap: { host: "127.0.0.1", port, secure: false } });
};

beforeAll(() => new Promise<void>((done) => void server.listen(0, "127.0.0.1", done)));
afterAll(() => void server.close());
beforeEach(() => void (lines.length = 0));

describe("the real IMAP library against a small local server", () => {
  test("the mail server is not told which version of the system Raven runs on", async () => {
    await verifyCredentials(session());
    const id = lines.find((line) => line.split(" ")[1] === "ID") ?? "";
    expect(id).toContain(`"os" "${process.platform}"`);
    expect(id).not.toContain("os-version");
    expect(id).not.toContain(release());
  });

  test("the mailbox check still counts folders when the server refuses the inbox count", async () => {
    const { ctx, steps, cleanup } = mailDiagnostics(session());
    const run = (id: string) => steps.find((step) => step.id === id)!.run(ctx, new AbortController().signal);
    try {
      await run("signin");
      expect(await run("mailbox")).toBe("2 folders");
    } finally {
      cleanup();
    }
    expect(lines.some((line) => line.split(" ")[1] === "STATUS")).toBe(true);
  });

  test("the Overview still loads when the server refuses the inbox count", async () => {
    const snapshot = await getSnapshot(session(), { days: 7 });
    expect(snapshot.rows).toEqual([]);
    expect(lines.some((line) => line.split(" ")[1] === "STATUS")).toBe(true);
  });
});
