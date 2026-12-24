const KEEP_MS = 10 * 60_000;

type Entry = { answer: Promise<unknown>; expires: number };

const answers = new Map<string, Entry>();

export function sendOnce<T>(owner: string, id: string, send: () => Promise<T>): Promise<T> {
	const now = Date.now();
	for (const [key, entry] of answers) if (entry.expires <= now) answers.delete(key);
	const key = `${owner}:${id}`;
	const known = answers.get(key);
	if (known) return known.answer as Promise<T>;
	const entry: Entry = { answer: send(), expires: Infinity };
	answers.set(key, entry);
	const settle = () => void (entry.expires = Date.now() + KEEP_MS);
	entry.answer.then(settle, settle);
	return entry.answer as Promise<T>;
}
