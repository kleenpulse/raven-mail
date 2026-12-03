import { describe, expect, test } from "bun:test";
import { addTiming, timePhase, timed } from "./request-timing";

const request = () => new Request("http://localhost:3000/api/x");

function phasesOf(response: Response): Record<string, number> {
	const header = response.headers.get("server-timing") ?? "";
	return Object.fromEntries(
		header
			.split(", ")
			.filter(Boolean)
			.map((entry) => {
				const [name, dur] = entry.split(";dur=");
				return [name, Number(dur)];
			}),
	);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("timed", () => {
	test("reports each phase and the total, total last", async () => {
		const handler = timed(async () => {
			addTiming("connect", 210);
			addTiming("fetch", 40.26);
			return Response.json({ ok: true });
		});
		const response = await handler(request());
		expect(response.headers.get("server-timing")).toMatch(/^connect;dur=210, fetch;dur=40\.3, total;dur=[\d.]+$/);
		expect(await response.json()).toEqual({ ok: true });
	});

	test("adds up a phase that runs more than once", async () => {
		const response = await timed(async () => {
			addTiming("connect", 100);
			addTiming("connect", 150);
			return new Response(null);
		})(request());
		expect(phasesOf(response).connect).toBe(250);
	});

	test("timePhase measures the work and passes its result through", async () => {
		const response = await timed(async () => {
			const value = await timePhase("fetch", async () => {
				await pause(25);
				return "rows";
			});
			return new Response(value);
		})(request());
		const phases = phasesOf(response);
		expect(await response.text()).toBe("rows");
		expect(phases.fetch).toBeGreaterThanOrEqual(15);
		expect(phases.total).toBeGreaterThanOrEqual(phases.fetch!);
	});

	test("a phase that throws is still timed, and the error still reaches the caller", async () => {
		const response = await timed(async () => {
			const failed = await timePhase("connect", async () => {
				await pause(10);
				throw new Error("refused");
			}).catch((err: Error) => err.message);
			return new Response(failed);
		})(request());
		expect(await response.text()).toBe("refused");
		expect(phasesOf(response).connect).toBeGreaterThan(0);
	});

	test("two requests at once keep their own numbers", async () => {
		const slow = timed(async () => {
			await timePhase("fetch", () => pause(40));
			return new Response(null);
		});
		const fast = timed(async () => {
			addTiming("parse", 3);
			return new Response(null);
		});
		const [a, b] = await Promise.all([slow(request()), fast(request())]);
		expect(Object.keys(phasesOf(a))).toEqual(["fetch", "total"]);
		expect(Object.keys(phasesOf(b))).toEqual(["parse", "total"]);
	});

	test("outside a timed request, marks are dropped and the work still runs", async () => {
		addTiming("connect", 5);
		expect(await timePhase("fetch", async () => 7)).toBe(7);
	});
});
