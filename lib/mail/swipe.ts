export type SwipeSide = "left" | "right";
export type SwipeChoice = "archive" | "trash" | "read" | "none";
export type SwipeKind = "archive" | "trash" | "read" | "unread";

export const SWIPE_SLOP = 10;
export const SWIPE_EDGE = 24;
export const PULL_MAX = 88;
export const PULL_TRIGGER = 56;

export function swipeAxis(dx: number, dy: number): "x" | "y" | null {
	const ax = Math.abs(dx);
	const ay = Math.abs(dy);
	if (ax < SWIPE_SLOP && ay < SWIPE_SLOP) return null;
	return ax > ay * 1.5 ? "x" : "y";
}

export function swipeThreshold(width: number): number {
	return Math.min(120, Math.max(72, width * 0.3));
}

export function swipeSide(dx: number, width: number): SwipeSide | null {
	if (Math.abs(dx) < swipeThreshold(width)) return null;
	return dx > 0 ? "right" : "left";
}

export function nearScreenEdge(x: number, viewport: number): boolean {
	return x < SWIPE_EDGE || x > viewport - SWIPE_EDGE;
}

export function swipeKind(
	choice: SwipeChoice,
	row: { unread: boolean },
	can: { archive: boolean; trash: boolean },
): SwipeKind | null {
	if (choice === "archive") return can.archive ? "archive" : null;
	if (choice === "trash") return can.trash ? "trash" : null;
	if (choice === "read") return row.unread ? "read" : "unread";
	return null;
}

export function pullDistance(dy: number): number {
	return Math.max(0, Math.min(PULL_MAX, dy * 0.45));
}
