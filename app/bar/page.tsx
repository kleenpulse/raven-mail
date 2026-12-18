import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RavenBar } from "@/components/bar/raven-bar";
import { sessionKey } from "@/lib/server/session-key";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Raven bar" };

export default async function BarPage() {
	if (!process.env.RAVEN_DESKTOP_BUILD) notFound();
	const session = await getSession();
	return <RavenBar account={session ? { key: sessionKey(session), email: session.email } : null} />;
}
