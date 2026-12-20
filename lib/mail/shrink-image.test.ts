import { describe, expect, test } from "bun:test";
import { SHRINKABLE, shrunkName, shrunkSize } from "@/lib/mail/shrink-image";

describe("shrunkSize", () => {
	test("a phone photo comes down to 2048 on its long edge", () => {
		expect(shrunkSize(4000, 3000)).toEqual({ width: 2048, height: 1536 });
		expect(shrunkSize(3000, 4000)).toEqual({ width: 1536, height: 2048 });
	});

	test("a small picture keeps its size", () => {
		expect(shrunkSize(800, 600)).toEqual({ width: 800, height: 600 });
	});

	test("never gives a zero side", () => {
		expect(shrunkSize(10000, 2)).toEqual({ width: 2048, height: 1 });
		expect(shrunkSize(0, 0)).toEqual({ width: 1, height: 1 });
	});
});

describe("shrunkName", () => {
	test("the result is a jpg under the same name", () => {
		expect(shrunkName("IMG_2041.HEIC.png")).toBe("IMG_2041.HEIC.jpg");
		expect(shrunkName("holiday photo.webp")).toBe("holiday photo.jpg");
		expect(shrunkName(".png")).toBe("photo.jpg");
	});
});

describe("SHRINKABLE", () => {
	test("covers the photo types a canvas can read, and nothing else", () => {
		expect(SHRINKABLE.test("image/jpeg")).toBe(true);
		expect(SHRINKABLE.test("image/PNG")).toBe(true);
		expect(SHRINKABLE.test("image/webp")).toBe(true);
		expect(SHRINKABLE.test("image/gif")).toBe(false);
		expect(SHRINKABLE.test("image/svg+xml")).toBe(false);
		expect(SHRINKABLE.test("application/pdf")).toBe(false);
	});
});
