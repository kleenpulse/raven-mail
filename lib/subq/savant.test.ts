import { describe, expect, test } from "bun:test";
import { savantError, savantTextStream } from "@/lib/subq/savant";
import { splitSavantError } from "@/lib/subq/writing";

const chunk = (content: string | null, finish: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;

async function run(parts: string[]): Promise<string> {
  const source = new ReadableStream<string>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
  let out = "";
  const reader = source.pipeThrough(savantTextStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out += value;
  }
}

describe("savantTextStream", () => {
  test("joins content deltas, skips reasoning, keepalives and split lines", async () => {
    const reasoning = `data: ${JSON.stringify({ choices: [{ delta: { reasoning: "thinking" } }] })}\n\n`;
    const whole = `: keepalive\n\n${reasoning}${chunk("Hello")}${chunk(" there", "stop")}data: [DONE]\n\n`;
    expect(await run([whole.slice(0, 50), whole.slice(50, 97), whole.slice(97)])).toBe("Hello there");
  });

  test("a stream that ends before [DONE] is an error, not a short answer", async () => {
    expect(splitSavantError(await run([chunk("Half an ans")]))).toEqual({ text: "Half an ans", error: "SubQ stopped before it finished. Try again." });
  });

  test("a cap hit during reasoning is reported as running out of room", async () => {
    expect(splitSavantError(await run([chunk(null, "length"), "data: [DONE]\n\n"]))).toEqual({
      text: "",
      error: "SubQ ran out of room before it wrote anything. Try again.",
    });
  });

  test("a whole answer carries no error", async () => {
    expect(splitSavantError(await run([chunk("Done."), "data: [DONE]\n\n"]))).toEqual({ text: "Done.", error: null });
  });
});

describe("savantError", () => {
  const res = (status: number, message?: string) => new Response(JSON.stringify({ error: { message } }), { status });

  test.each([
    [401, 409, "savant_key_rejected"],
    [403, 409, "savant_key_rejected"],
    [402, 402, "savant_no_credits"],
    [429, 429, "savant_rate_limited"],
    [529, 502, "savant_unavailable"],
  ])("upstream %i becomes %i %s, never a 401 that would sign the user out", async (upstream, status, code) => {
    const err = await savantError(res(upstream));
    expect(err).toMatchObject({ status, code });
  });

  test("a context overflow says the conversation is too long", async () => {
    expect(await savantError(res(400, "context_length_exceeded: too many tokens"))).toMatchObject({ status: 413, code: "savant_too_long" });
  });
});

describe("savantTextStream and the error mark", () => {
  test("a mark echoed by the model never turns the answer into an error", async () => {
    expect(splitSavantError(await run([chunk("Quoted \u001e mark"), "data: [DONE]\n\n"]))).toEqual({ text: "Quoted  mark", error: null });
  });
});
