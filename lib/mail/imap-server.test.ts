import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { release } from "node:os";
import { mailDiagnostics } from "@/lib/integrations/diagnostics/mail";
import { verifyCredentials } from "@/lib/mail/imap";
import { getSnapshot } from "@/lib/mail/snapshot";
import { startImapServer } from "@/test/helpers/imap-server";

const server = await startImapServer();

afterAll(() => server.close());
beforeEach(() => server.reset());

describe("the real IMAP library against a small local server", () => {
  test("the mail server is not told which version of the system Raven runs on", async () => {
    await verifyCredentials(server.session());
    const id = server.line("ID") ?? "";
    expect(id).toContain(`"os" "${process.platform}"`);
    expect(id).not.toContain("os-version");
    expect(id).not.toContain(release());
  });

  test("the mailbox check still counts folders when the server refuses the inbox count", async () => {
    server.refuse.add("STATUS");
    const { ctx, steps, cleanup } = mailDiagnostics(server.session());
    const run = (id: string) => steps.find((step) => step.id === id)!.run(ctx, new AbortController().signal);
    try {
      await run("signin");
      expect(await run("mailbox")).toBe("2 folders");
    } finally {
      cleanup();
    }
    expect(server.line("STATUS")).toBeDefined();
  });

  test("the Overview still loads when the server refuses the inbox count", async () => {
    server.refuse.add("STATUS");
    const snapshot = await getSnapshot(server.session(), { days: 7 });
    expect(snapshot.rows).toEqual([]);
    expect(server.line("STATUS")).toBeDefined();
  });
});
