/**
 * The /admin send loop, kept apart from the page so its stopping rules are
 * tested: it calls "send" until a batch sends nothing, the server refuses, or
 * the person presses Stop. A refusal's message is kept, never replaced by the
 * running total, so the person sees why sending stopped.
 */

export type SendCall = () => Promise<{ ok: true; accepted: number } | { ok: false; error: string }>;

export interface LoopOutcome {
  total: number;
  /** The server's refusal, when that is what stopped the run. */
  error: string | null;
  stopped: boolean;
}

export async function runSendLoop(call: SendCall, shouldStop: () => boolean): Promise<LoopOutcome> {
  let total = 0;
  while (!shouldStop()) {
    const result = await call();
    if (!result.ok) return { total, error: result.error, stopped: false };
    total += result.accepted;
    // Nothing was sent in this batch: the rest are failing and wait for a later retry.
    if (result.accepted === 0) return { total, error: null, stopped: false };
  }
  return { total, error: null, stopped: true };
}

export function loopMessage({ total, error, stopped }: LoopOutcome): string {
  const sent = `${total} ${total === 1 ? "email" : "emails"} sent in this run.`;
  if (error) return `${error} ${sent}`;
  return stopped ? `Stopped. ${sent}` : sent;
}

export function readyMessage(waiting: number): string {
  if (waiting === 0) return "No parent is waiting for this email.";
  return waiting === 1 ? "1 parent is ready to be emailed." : `${waiting} parents are ready to be emailed.`;
}
