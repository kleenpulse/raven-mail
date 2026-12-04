"use client";

import * as React from "react";
import { useAccount } from "@/components/providers/account-provider";
import { withAccount } from "@/lib/account-request";
import { readApiError } from "@/lib/api-error";
import { splitSavantError } from "@/lib/subq/writing";

export type SavantState =
  | { status: "idle"; text: "" }
  | { status: "streaming"; text: string }
  | { status: "done"; text: string }
  | { status: "error"; text: string; error: string };

const IDLE: SavantState = { status: "idle", text: "" };
const MAX_CACHED = 50;
const finished = new Map<string, string>();

function remember(key: string, text: string) {
  finished.delete(key);
  if (finished.size >= MAX_CACHED) finished.delete(finished.keys().next().value!);
  finished.set(key, text);
}

export function forgetSavant(key: string) {
  finished.delete(key);
}

export function useSavant(url: string, cacheKey?: string) {
  const [state, setState] = React.useState<SavantState>(() => {
    const hit = cacheKey ? finished.get(cacheKey) : undefined;
    return hit ? { status: "done", text: hit } : IDLE;
  });
  const abortRef = React.useRef<AbortController | null>(null);
  const { key: account } = useAccount();

  React.useEffect(() => () => abortRef.current?.abort(), []);

  const run = React.useCallback(
    async (body: unknown) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setState({ status: "streaming", text: "" });
      let text = "";
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: withAccount(account, { "content-type": "application/json", accept: "text/plain" }),
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw await readApiError(res);
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += value;
          setState({ status: "streaming", text: splitSavantError(text).text });
        }
        const { text: written, error } = splitSavantError(text);
        if (error) {
          setState({ status: "error", text: written.trim(), error });
          return;
        }
        const final = written.trim();
        if (cacheKey) remember(cacheKey, final);
        setState({ status: "done", text: final });
      } catch (err) {
        if (controller.signal.aborted) return;
        const offline = err instanceof TypeError;
        const message = offline ? "Couldn't reach Raven. Check your connection and try again." : err instanceof Error && err.message ? err.message : "SubQ couldn't finish.";
        const written = splitSavantError(text).text;
        setState({ status: "error", text: written, error: written ? "SubQ stopped before it finished. Try again." : message });
      }
    },
    [url, cacheKey, account],
  );

  const stop = React.useCallback(() => {
    abortRef.current?.abort();
    setState((s) => (s.status === "streaming" ? (s.text ? { status: "done", text: s.text.trim() } : IDLE) : s));
  }, []);

  const reset = React.useCallback(() => {
    abortRef.current?.abort();
    if (cacheKey) forgetSavant(cacheKey);
    setState(IDLE);
  }, [cacheKey]);

  return { ...state, run, stop, reset };
}

export type SavantBlock = { kind: "text"; text: string } | { kind: "label"; text: string } | { kind: "list"; items: string[] };

export function savantBlocks(text: string): SavantBlock[] {
  const blocks: SavantBlock[] = [];
  let gap = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      gap = true;
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const last = gap ? undefined : blocks.at(-1);
    gap = false;
    if (bullet) {
      if (last?.kind === "list") last.items.push(bullet[1]!);
      else blocks.push({ kind: "list", items: [bullet[1]!] });
    } else if (/^[^.!?]{1,40}:$/.test(line)) {
      blocks.push({ kind: "label", text: line.slice(0, -1) });
    } else if (last?.kind === "text") {
      last.text += ` ${line}`;
    } else {
      blocks.push({ kind: "text", text: line });
    }
  }
  return blocks;
}
