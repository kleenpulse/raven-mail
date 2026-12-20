import { describe, expect, test } from "bun:test";
import { cancelSend, SendCancelledError, throwIfCancelled, trackSend } from "@/lib/mail/send-cancel";

const id = () => crypto.randomUUID();

describe("send-cancel", () => {
	test("a tracked send is stopped by a cancel with the same owner and id", () => {
		const send = id();
		const tracked = trackSend("me", send);
		expect(tracked.signal.aborted).toBe(false);
		cancelSend("me", send);
		expect(tracked.signal.aborted).toBe(true);
		expect(() => throwIfCancelled(tracked.signal)).toThrow(SendCancelledError);
		tracked.done();
	});

	test("a cancel waits for a send that has not arrived yet", () => {
		const send = id();
		cancelSend("me", send);
		const tracked = trackSend("me", send);
		expect(tracked.signal.aborted).toBe(true);
		tracked.done();
		expect(trackSend("me", send).signal.aborted).toBe(false);
	});

	test("a cancel nobody collects is forgotten after five minutes", () => {
		const send = id();
		cancelSend("me", send, 1000);
		expect(trackSend("me", send, 1000 + 5 * 60_000 + 1).signal.aborted).toBe(false);
	});

	test("no signal means nothing to stop", () => {
		expect(() => throwIfCancelled(undefined)).not.toThrow();
	});
});
