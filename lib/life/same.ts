import type { PackageFact } from "./types";

export function samePackage(a: PackageFact, b: PackageFact): boolean {
	return Boolean((a.tracking && a.tracking === b.tracking) || (a.order && a.order === b.order));
}
