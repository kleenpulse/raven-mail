import type { ImapFlow } from "imapflow";

export class MailRefusedError extends Error {
  override name = "MailRefusedError";
}

export class MailInterruptedError extends Error {
  override name = "MailInterruptedError";
}

type Session = Pick<ImapFlow, "state" | "states">;
type Notice = { refused: string; dropped: string };

export function accepted<T>(client: Session, answer: T | false | null | undefined, notice: Notice): T {
  if (answer) return answer;
  if (client.state === client.states.LOGOUT) throw new MailInterruptedError(notice.dropped);
  throw new MailRefusedError(notice.refused);
}
