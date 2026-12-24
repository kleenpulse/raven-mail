import { describe, expect, mock, test } from "bun:test";
import { makeSession } from "@/test/helpers/session";

let source = Buffer.alloc(0);

class FakeImapFlow {
  on() {}
  usable = true;
  capabilities = new Map();
  mailbox: { path: string; uidValidity: bigint } | null = null;
  async connect() {}
  async list() {
    return [{ path: "INBOX", delimiter: "/", specialUse: "\\Inbox", flags: new Set() }];
  }
  async getMailboxLock(path: string) {
    this.mailbox = { path, uidValidity: BigInt(1) };
    return { release() {} };
  }
  async fetchOne(uid: string) {
    return { uid: Number(uid), flags: new Set(), envelope: {}, source };
  }
  async logout() {}
  close() {}
}

mock.module("imapflow", () => ({ ImapFlow: FakeImapFlow }));
const { getMessage } = await import("@/lib/mail/imap");

const MB = 1024 * 1024;

type Picture = { cid: string; bytes: Buffer; type?: string };

function read(html: string, pictures: Picture[]) {
  source = Buffer.from(
    [
      "From: Ada <ada@x.example>",
      "To: me@x.example",
      "Subject: Pictures",
      "MIME-Version: 1.0",
      'Content-Type: multipart/related; boundary="b"',
      "",
      "--b",
      "Content-Type: text/html; charset=utf-8",
      "",
      html,
      ...pictures.flatMap(({ cid, bytes, type = "image/png" }) => [
        "--b",
        `Content-Type: ${type}`,
        "Content-Transfer-Encoding: base64",
        `Content-ID: <${cid}>`,
        "Content-Disposition: inline",
        "",
        bytes.toString("base64").replace(/.{76}/g, "$&\r\n"),
      ]),
      "--b--",
      "",
    ].join("\r\n"),
  );
  return getMessage(makeSession({ dev: false }), "INBOX", "7");
}

const url = (bytes: Buffer, type = "image/png") => `data:${type};base64,${bytes.toString("base64")}`;
const times = (text: string, part: string) => text.split(part).length - 1;

describe("pictures inside a mail", () => {
  test("a small mail that names one picture thousands of times stays small", async () => {
    const bytes = Buffer.alloc(300_000, 7);
    const message = await read('<img src="cid:p@x">\r\n'.repeat(5_000), [{ cid: "p@x", bytes }]);
    expect(source.length).toBeLessThan(MB);
    expect(message.html.length).toBeLessThan(21 * MB);
    expect(message.html.startsWith(`<img src="${url(bytes)}"`)).toBe(true);
  }, 20_000);

  test("a big mail shows every one of its pictures", async () => {
    const pictures = [1, 2, 3, 4].map((n) => ({ cid: `p${n}@x`, bytes: Buffer.alloc(4.2 * MB, n) }));
    const message = await read(pictures.map((p) => `<img src="cid:${p.cid}">`).join(""), pictures);
    expect(message.html.length).toBeGreaterThan(20 * MB);
    expect(times(message.html, 'src="data:image/png')).toBe(4);
    expect(message.html).not.toContain("cid:");
    expect(message.attachments).toEqual([]);
  }, 20_000);

  test("ids that start the same way each get their own picture", async () => {
    const [one, ten] = [Buffer.from("one"), Buffer.from("ten")];
    const message = await read('<img src="cid:img1"><img src="cid:img10">', [
      { cid: "img1", bytes: one },
      { cid: "img10", bytes: ten },
    ]);
    expect(message.html).toContain(`src="${url(one)}"`);
    expect(message.html).toContain(`src="${url(ten)}"`);
  });

  test("an id the mail does not hold is not mistaken for a shorter one", async () => {
    const message = await read('<img src="cid:img12"><p>Placid:img1</p>', [{ cid: "img1", bytes: Buffer.from("one") }]);
    expect(message.html).toContain('src="cid:img12"');
    expect(message.html).toContain("<p>Placid:img1</p>");
  });

  test("ids with brackets or spaces work inside quotes", async () => {
    const [one, two] = [Buffer.from("one"), Buffer.from("two")];
    const message = await read("<img src=\"cid:photo(1).png\"><img src='cid:my logo.png'><img src=\" cid:photo(1).png \">", [
      { cid: "photo(1).png", bytes: one },
      { cid: "my logo.png", bytes: two },
    ]);
    expect(times(message.html, url(one))).toBe(2);
    expect(times(message.html, url(two))).toBe(1);
  });

  test("hundreds of ids of every length and a body full of links are read quickly", async () => {
    const pictures = Array.from({ length: 900 }, (_, i) => ({ cid: "x".repeat(i + 1), bytes: Buffer.from("p") }));
    const started = performance.now();
    await read("cid:".repeat(400_000), pictures);
    expect(performance.now() - started).toBeLessThan(2_000);
  }, 60_000);

  test("an SVG, a picture without quotes and one in a style are filled in too", async () => {
    const bytes = Buffer.from("picture");
    const message = await read(
      '<img src="cid:logo@x"><img src=cid:p@x><table style="background:url(cid:p@x),url(cid:p@x)"><tr><td>Hi</td></tr></table>',
      [
        { cid: "logo@x", bytes, type: "image/svg+xml" },
        { cid: "p@x", bytes },
      ],
    );
    expect(message.html).toContain(`src="${url(bytes, "image/svg+xml")}"`);
    expect(times(message.html, url(bytes))).toBe(3);
    expect(message.html).not.toContain("cid:");
  });

  test("a picture the mail does not hold stays a dead link", async () => {
    const message = await read('<img src="cid:gone@x"><p>Hi</p>', [{ cid: "p@x", bytes: Buffer.from("p") }]);
    expect(message.html).toContain('src="cid:gone@x"');
    expect(message.html).toContain("<p>Hi</p>");
  });
});
