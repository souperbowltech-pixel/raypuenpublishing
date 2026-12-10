import { describe, it, expect, vi } from "vitest";
import { loopMessage, readyMessage, runSendLoop, type SendCall } from "@/lib/ordering-send-loop";

const calls = (...results: Awaited<ReturnType<SendCall>>[]) => {
  const fn = vi.fn<SendCall>();
  for (const r of results) fn.mockResolvedValueOnce(r);
  return fn;
};

describe("runSendLoop", () => {
  it("keeps sending until a batch sends nothing, and adds up the batches", async () => {
    const call = calls({ ok: true, accepted: 5 }, { ok: true, accepted: 3 }, { ok: true, accepted: 0 });
    expect(await runSendLoop(call, () => false)).toEqual({ total: 8, error: null, stopped: false });
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("keeps the server's refusal, so the reason is shown, not hidden by the total", async () => {
    const call = calls({ ok: true, accepted: 5 }, { ok: false, error: "Ordering is not open yet." });
    const outcome = await runSendLoop(call, () => false);
    expect(outcome).toEqual({ total: 5, error: "Ordering is not open yet.", stopped: false });
    expect(loopMessage(outcome)).toBe("Ordering is not open yet. 5 emails sent in this run.");
  });

  it("stops after the batch in hand when Stop is pressed", async () => {
    let stop = false;
    const call = vi.fn<SendCall>().mockImplementation(async () => {
      stop = true;
      return { ok: true, accepted: 5 };
    });
    expect(await runSendLoop(call, () => stop)).toEqual({ total: 5, error: null, stopped: true });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when stopped before it starts", async () => {
    const call = calls();
    expect(await runSendLoop(call, () => true)).toEqual({ total: 0, error: null, stopped: true });
    expect(call).not.toHaveBeenCalled();
  });
});

describe("the messages", () => {
  it("reads naturally for one and for many", () => {
    expect(loopMessage({ total: 1, error: null, stopped: false })).toBe("1 email sent in this run.");
    expect(loopMessage({ total: 12, error: null, stopped: true })).toBe("Stopped. 12 emails sent in this run.");
    expect(readyMessage(0)).toBe("No parent is waiting for this email.");
    expect(readyMessage(1)).toBe("1 parent is ready to be emailed.");
    expect(readyMessage(7)).toBe("7 parents are ready to be emailed.");
  });
});
