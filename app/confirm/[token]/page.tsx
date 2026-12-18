import type { Metadata } from "next";
import { headers } from "next/headers";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { ConfirmButton } from "@/components/join/ConfirmButton";
import { LEVEL_LABEL } from "@/lib/partners";
import { CONFIRMS_PER_MINUTE, hashConfirmToken, parseConfirmToken } from "@/lib/partner-confirm";
import { pendingByToken } from "@/lib/partner-store";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
// The token in the address is a one-time credential: never indexed, never sent on as a referrer.
export const metadata: Metadata = {
  title: "Confirm a sign up | Puen Publishing",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * /confirm/<token>: the body above is asked whether a pending sign up is really
 * one of its own. Opening the page changes nothing; only the button does.
 */
export default async function ConfirmPage({ params }: { params: { token: string } }) {
  const token = parseConfirmToken(decoded(params.token));
  // The page and the button share one count, so reading tokens here is no cheaper than posting them.
  const limit = token
    ? await rateLimit(`confirm:${clientIp(new Request("http://confirm", { headers: headers() }))}`, CONFIRMS_PER_MINUTE, 60_000)
    : null;
  const pending = !token ? "missing" : limit && !limit.ok ? null : await pendingByToken(hashConfirmToken(token));

  let body: React.ReactNode;
  if (pending === null) {
    body = <Notice title="Please try again in a minute">This page cannot be opened right now.</Notice>;
  } else if (pending === "missing" || !token) {
    body = (
      <Notice title="This link was already used or is no longer valid">
        Nothing more is needed from you. If something looks wrong, please reply to the email that brought you here; it reaches Puen Publishing.
      </Notice>
    );
  } else {
    const label = LEVEL_LABEL[pending.level];
    body = (
      <div className="rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
        <p className="font-semibold text-clay">Puen Publishing church network</p>
        <h1 className="mt-3 break-words font-display text-3xl font-bold leading-tight text-ink">
          Confirm {pending.name} as a {label}{pending.parentName ? ` under ${pending.parentName}` : ""}?
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-ink-soft">
          Please confirm only if you know it is genuinely one of yours. If you do not, simply close this page.
        </p>
        <div className="mt-6">
          <ConfirmButton token={token} name={pending.name} />
        </div>
      </div>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-paper px-4 py-10 sm:py-16">
        <div className="mx-auto max-w-2xl">{body}</div>
      </main>
      <SiteFooter />
    </>
  );
}

/** A malformed escape in the address is a token that cannot be one, not a server error. */
function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
      <h1 className="break-words font-display text-2xl font-bold text-ink">{title}</h1>
      <p className="mt-3 text-ink-soft">{children}</p>
      <a href="/" className="btn-secondary mt-6 inline-flex min-h-11">Go to the home page</a>
    </div>
  );
}
