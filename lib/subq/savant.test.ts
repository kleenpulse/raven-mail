import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { savantError, savantTextStream, streamSavant } from "@/lib/subq/savant";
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

describe("streamSavant and the model it asks for", () => {
  const realFetch = globalThis.fetch;
  const realModel = process.env.SUBQ_WRITER_MODEL;
  beforeEach(() => {
    delete process.env.SUBQ_WRITER_MODEL;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realModel === undefined) delete process.env.SUBQ_WRITER_MODEL;
    else process.env.SUBQ_WRITER_MODEL = realModel;
  });

  const problem = (status: number, code: string) => () => Response.json({ error: { message: "No.", type: "invalid_request_error", code } }, { status });
  const answer = () => new Response(`${chunk("Hello", "stop")}data: [DONE]\n\n`);

  function upstream(...replies: (() => Response)[]): string[] {
    const asked: string[] = [];
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      asked.push((JSON.parse(String(init?.body)) as { model: string }).model);
      const reply = replies[asked.length - 1];
      if (!reply) throw new Error("one request too many");
      return reply();
    }) as typeof fetch;
    return asked;
  }

  const write = async () => new Response((await streamSavant("sk-user", { system: "s", user: "u" }, new AbortController().signal)).pipeThrough(new TextEncoderStream())).text();

  test("1.5 answers, so 1.4 is never asked", async () => {
    const asked = upstream(answer);
    expect(await write()).toBe("Hello");
    expect(asked).toEqual(["subq-savant-1.5"]);
  });

  test.each([
    [404, "model_not_found"],
    [403, "model_not_allowed"],
  ])("a %i %s falls back to 1.4 once", async (status, code) => {
    const asked = upstream(problem(status, code), answer);
    expect(await write()).toBe("Hello");
    expect(asked).toEqual(["subq-savant-1.5", "subq-savant-1.4"]);
  });

  test.each([
    [401, "invalid_api_key", "savant_key_rejected"],
    [402, "insufficient_credits", "savant_no_credits"],
    [403, "org_suspended", "savant_key_rejected"],
    [429, "rate_limit_exceeded", "savant_rate_limited"],
    [400, "context_length_exceeded", "savant_too_long"],
    [502, "model_backend_unavailable", "savant_unavailable"],
  ])("a %i %s does not spend a second request", async (status, code, shown) => {
    const asked = upstream(problem(status, code));
    await expect(write()).rejects.toMatchObject({ code: shown });
    expect(asked).toEqual(["subq-savant-1.5"]);
  });

  test("a key that may use neither model hears about the model, not that the key is wrong", async () => {
    const asked = upstream(problem(403, "model_not_allowed"), problem(403, "model_not_allowed"));
    await expect(write()).rejects.toMatchObject({ status: 409, code: "savant_no_model" });
    expect(asked).toHaveLength(2);
  });

  test("a model the operator chose is never swapped for another", async () => {
    process.env.SUBQ_WRITER_MODEL = "subq-savant-latest";
    const asked = upstream(problem(404, "model_not_found"));
    await expect(write()).rejects.toMatchObject({ code: "savant_no_model" });
    expect(asked).toEqual(["subq-savant-latest"]);
  });
});

describe("savantTextStream and the error mark", () => {
  test("a mark echoed by the model never turns the answer into an error", async () => {
    expect(splitSavantError(await run([chunk("Quoted \u001e mark"), "data: [DONE]\n\n"]))).toEqual({ text: "Quoted  mark", error: null });
  });
});
