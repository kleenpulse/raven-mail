import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { jevStatus } from "@/lib/jev/client";
import { AccountProvider } from "@/components/providers/account-provider";
import { PersistedQueries } from "@/components/providers/persisted-queries";
import { WorkspaceFrame } from "@/components/shell/workspace-frame";
import { PrefsDom } from "@/components/providers/prefs-dom";
import { WhatsNew } from "@/components/whats-new/whats-new";
import { releases } from "@/lib/changelog/data";
import { sessionKey } from "@/lib/server/session-key";
import { TourMount } from "@/components/tour/tour-mount";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const account = {
    key: sessionKey(session),
    email: session.email,
    displayName: session.displayName,
    provider: session.dev ? "dev · local mailbox" : session.provider,
    // Asks TypeSafe (cached) before paint, so a dead key reads as Kage from the first frame.
    jev: await jevStatus(session),
  };

  return (
    <>
      {/* First in the app's markup: prefs land on <html> before anything paints. */}
      <PrefsDom />
      <AccountProvider account={account}>
        <PersistedQueries>
          <WhatsNew releases={releases}>
            <WorkspaceFrame>{children}</WorkspaceFrame>
            <TourMount owner={account.key} />
          </WhatsNew>
        </PersistedQueries>
      </AccountProvider>
    </>
  );
}
