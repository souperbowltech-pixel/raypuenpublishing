import type { Metadata } from "next";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { ShareConfirm } from "@/components/share/ShareConfirm";
import { parseConfirmToken } from "@/lib/partner-confirm";

export const dynamic = "force-dynamic";
// The token in the address is a one-time credential: never indexed, never sent on as a referrer.
export const metadata: Metadata = {
  title: "Confirm your email | Puen Publishing",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * /share/confirm/<token>: the inbox owner confirms their email to get their own
 * link. Opening the page changes nothing; only the button does. The database is
 * not asked here: the button's answer says whether the link is still good.
 */
export default function ShareConfirmPage({ params }: { params: { token: string } }) {
  const token = parseConfirmToken(decoded(params.token));
  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-paper px-4 py-10 sm:py-16">
        <div className="mx-auto max-w-2xl rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
          {token ? (
            <>
              <h1 className="break-words font-display text-3xl font-bold leading-tight text-ink">Confirm your email</h1>
              <p className="mt-4 text-lg leading-relaxed text-ink-soft">
                Press the button to confirm this is your email. You will then see your own link and handbill.
              </p>
              <div className="mt-6"><ShareConfirm token={token} /></div>
            </>
          ) : (
            <>
              <h1 className="break-words font-display text-2xl font-bold text-ink">This link is not valid</h1>
              <p className="mt-3 text-ink-soft">Please use the link in your email, or sign up again.</p>
              <a href="/share" className="btn-secondary mt-6 inline-flex min-h-11">Sign up again</a>
            </>
          )}
        </div>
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
