import "server-only";
import { SUBQ_API_URL } from "@/lib/jev/client";
import { HttpError } from "@/lib/server/guard";
import { SAVANT_ERROR_MARK } from "@/lib/subq/writing";
import type { MailSession } from "@/lib/session";

export type SavantPrompt = { system: string; user: string; maxTokens?: number };

const DEFAULT_MAX_TOKENS = 16_000;
const CONNECT_TIMEOUT_MS = 60_000;

const WRITER_MODELS = ["subq-savant-1.5", "subq-savant-1.4"];
const MODEL_DENIED = new Set(["model_not_found", "model_not_allowed"]);

function savantModels(): string[] {
  const chosen = process.env.SUBQ_WRITER_MODEL?.trim();
  return chosen ? [chosen] : WRITER_MODELS;
}

export function savantKey(session: Pick<MailSession, "subqKey">): string {
  if (!session.subqKey) {
    throw new HttpError(409, "Writing help needs your own SubQ key. Add it in Settings → Account.", "savant_no_key");
  }
  return session.subqKey;
}

async function upstreamProblem(res: Response): Promise<{ message?: string; code?: string }> {
  try {
    const { error } = (await res.json()) as { error?: { message?: unknown; code?: unknown } };
    return {
      message: typeof error?.message === "string" ? error.message : undefined,
      code: typeof error?.code === "string" ? error.code : undefined,
    };
  } catch {
    return {};
  }
}

export async function savantError(res: Response): Promise<HttpError> {
  const { message: detail, code = "" } = await upstreamProblem(res);
  if (MODEL_DENIED.has(code)) {
    return new HttpError(409, "Your SubQ key can't use SubQ's writing model. Check your key's models at console.subq.ai.", "savant_no_model");
  }
  if (res.status === 401 || res.status === 403) {
    return new HttpError(409, "SubQ didn't accept your key. Replace it in Settings → Account.", "savant_key_rejected");
  }
  if (res.status === 402) return new HttpError(402, "Your SubQ account is out of credits. Add credits at console.subq.ai.", "savant_no_credits");
  if (res.status === 429) return new HttpError(429, "SubQ is busy or rate limiting your key. Try again in a minute.", "savant_rate_limited");
  if (code === "context_length_exceeded" || (res.status === 400 && detail && /context/i.test(detail))) {
    return new HttpError(413, "This conversation is too long for SubQ to read at once.", "savant_too_long");
  }
  if (res.status >= 500) return new HttpError(502, "SubQ had a problem answering. Try again.", "savant_unavailable");
  return new HttpError(502, detail ? `SubQ refused the request: ${detail}` : "SubQ refused the request.", "savant_rejected");
}

type Chunk = { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[] };

export function savantTextStream(): TransformStream<string, string> {
  let buffer = "";
  let done = false;
  let wrote = false;
  let finish: string | null = null;
  const read = (line: string, controller: TransformStreamDefaultController<string>) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      return;
    }
    let chunk: Chunk;
    try {
      chunk = JSON.parse(data) as Chunk;
    } catch {
      return;
    }
    const choice = chunk.choices?.[0];
    if (choice?.finish_reason) finish = choice.finish_reason;
    const text = choice?.delta?.content?.replaceAll(SAVANT_ERROR_MARK, "");
    if (text) {
      wrote = true;
      controller.enqueue(text);
    }
  };
  return new TransformStream({
    transform(part, controller) {
      buffer += part;
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        read(buffer.slice(0, end).trim(), controller);
        buffer = buffer.slice(end + 1);
      }
    },
    flush(controller) {
      if (buffer.trim()) read(buffer.trim(), controller);
      const fail = (message: string) => controller.enqueue(`${SAVANT_ERROR_MARK}${message}`);
      if (!done) fail("SubQ stopped before it finished. Try again.");
      else if (!wrote) fail(finish === "length" ? "SubQ ran out of room before it wrote anything. Try again." : "SubQ sent an empty answer. Try again.");
    },
  });
}

export async function streamSavant(apiKey: string, prompt: SavantPrompt, signal: AbortSignal): Promise<ReadableStream<string>> {
  let res: Response;
  const connect = new AbortController();
  const timer = setTimeout(() => connect.abort(new DOMException("SubQ took too long", "TimeoutError")), CONNECT_TIMEOUT_MS);
  const ask = (model: string) =>
    fetch(`${SUBQ_API_URL}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: true,
        reasoning_effort: "low",
        max_tokens: prompt.maxTokens ?? DEFAULT_MAX_TOKENS,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      }),
      signal: AbortSignal.any([signal, connect.signal]),
    });
  try {
    const [model, older] = savantModels();
    res = await ask(model);
    if (older && !res.ok && MODEL_DENIED.has((await upstreamProblem(res.clone())).code ?? "")) res = await ask(older);
  } catch (err) {
    if (signal.aborted) throw err;
    if (connect.signal.aborted) throw new HttpError(504, "SubQ took too long to start answering. Try again.", "savant_timeout");
    throw new HttpError(502, "Couldn't reach SubQ. Check the server's network.", "savant_unreachable");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || !res.body) throw await savantError(res);
  return res.body.pipeThrough(new TextDecoderStream()).pipeThrough(savantTextStream());
}

export function textStreamResponse(stream: ReadableStream<string>): Response {
  return new Response(stream.pipeThrough(new TextEncoderStream()), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
