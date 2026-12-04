import { redirect } from "next/navigation";
import { getSession, listSessions } from "@/lib/session";
import { decisionEngine, jevStatus } from "@/lib/jev/client";
import { AccountScope, AccountsProvider } from "@/components/providers/account-provider";
import { PersistedQueries } from "@/components/providers/persisted-queries";
import { WorkspaceFrame } from "@/components/shell/workspace-frame";
import { PrefsDom } from "@/components/providers/prefs-dom";
import { WhatsNew } from "@/components/whats-new/whats-new";
import { releases } from "@/lib/changelog/data";
import { sessionKey } from "@/lib/server/session-key";
import { TourMount } from "@/components/tour/tour-mount";
import { OtherMailboxes } from "@/components/mail/other-mailboxes";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [sessions, active] = await Promise.all([listSessions(), getSession()]);
  if (!active) redirect("/login");

  const accounts = await Promise.all(
    sessions.map(async (session) => ({
      key: sessionKey(session),
      email: session.email,
      displayName: session.displayName,
      provider: session.dev ? "dev · local mailbox" : session.provider,
      // Asks TypeSafe (cached) before paint, so a dead key reads as Kage from the first frame.
      jev: await jevStatus(session),
      engine: await decisionEngine(session),
    })),
  );

  return (
    <>
      {/* First in the app's markup: prefs land on <html> before anything paints. */}
      <PrefsDom />
      <AccountsProvider accounts={accounts} initial={sessionKey(active)}>
        <PersistedQueries>
          <WhatsNew releases={releases}>
            <AccountScope>
              <WorkspaceFrame>{children}</WorkspaceFrame>
              <TourMount />
            </AccountScope>
            <OtherMailboxes />
          </WhatsNew>
        </PersistedQueries>
      </AccountsProvider>
    </>
  );
}
