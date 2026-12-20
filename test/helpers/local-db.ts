import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function openTestDb(): { close(): Promise<void> } {
	const dir = mkdtempSync(path.join(tmpdir(), "raven-test-db-"));
	process.env.RAVEN_DESKTOP_BUILD = "1";
	process.env.RAVEN_DB = "pglite";
	process.env.RAVEN_PGLITE_DIR = path.join(dir, "db");
	process.env.RAVEN_MIGRATIONS_DIR = path.resolve(import.meta.dir, "../../lib/db/migrations");
	return {
		async close() {
			const { closeLocalDb } = await import("@/lib/db/local");
			await closeLocalDb();
			for (const key of ["RAVEN_DESKTOP_BUILD", "RAVEN_DB", "RAVEN_PGLITE_DIR", "RAVEN_MIGRATIONS_DIR"]) delete process.env[key];
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
