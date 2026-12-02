export type DecisionEngine = "jev" | "subq" | "kage";
export type EngineName = "Jev" | "SubQ" | "Kage";

const NAMES: Record<DecisionEngine, EngineName> = { jev: "Jev", subq: "SubQ", kage: "Kage" };

export function engineName(engine: DecisionEngine): EngineName {
  return NAMES[engine];
}

export function isEngine(value: unknown): value is DecisionEngine {
  return value === "jev" || value === "subq" || value === "kage";
}

export type Provider = "typesafe" | "subq";
export type KeySource = "user" | "server";

const PROVIDERS: readonly Provider[] = ["typesafe", "subq"];
const SOURCES: readonly KeySource[] = ["user", "server"];
const PROVIDER_ENGINE: Record<Provider, Exclude<DecisionEngine, "kage">> = { typesafe: "jev", subq: "subq" };

export function providerEngine(provider: Provider): Exclude<DecisionEngine, "kage"> {
  return PROVIDER_ENGINE[provider];
}

export function inEngineOrder<K>(pick: (source: KeySource, provider: Provider) => K | null | undefined): { source: KeySource; provider: Provider; key: K }[] {
  const found: { source: KeySource; provider: Provider; key: K }[] = [];
  for (const source of SOURCES) {
    for (const provider of PROVIDERS) {
      const key = pick(source, provider);
      if (key !== null && key !== undefined) found.push({ source, provider, key });
    }
  }
  return found;
}
