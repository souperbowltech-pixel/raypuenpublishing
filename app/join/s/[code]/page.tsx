import type { Metadata } from "next";
import { headers } from "next/headers";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { JoinForm } from "@/components/join/JoinForm";
import { LOOKUPS_PER_MINUTE, parseJoinCode } from "@/lib/partner-signup";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { sharerByCode } from "@/lib/sharer-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Church sign up | Puen Publishing",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * /join/s/<code>: a church signs up through a sharer's link, brought in by
 * them. The page shows only the sharer's name, never their email.
 */
export default async function SharerJoinPage({ params }: { params: { code: string } }) {
  const code = parseJoinCode(decoded(params.code));
  // The page and the form share one count with /join, so reading codes here is no cheaper.
  const lookups = code ? await rateLimit(`join-lookup:${clientIp(new Request("http://join", { headers: headers() }))}`, LOOKUPS_PER_MINUTE, 60_000) : null;
  const sharer = !code ? "missing" : lookups && !lookups.ok ? null : await sharerByCode(code);

  let body: React.ReactNode;
  if (sharer === null) {
    body = <Notice title="Please try again in a minute">The sign up page cannot be opened right now.</Notice>;
  } else if (sharer === "missing" || !code) {
    body = <Notice title="This link is not valid">Please check the link with the person who sent it to you.</Notice>;
  } else {
    body = (
      <>
        <p className="font-semibold text-clay">Puen Publishing church network</p>
        <h1 className="mt-3 break-words font-display text-3xl font-bold leading-tight text-ink sm:text-4xl">
          Register your church, brought in by {sharer.name}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-ink-soft">
          Once registered, you get your church&apos;s own link and handbill for your families. Puen Publishing confirms each new church.
        </p>
        <div className="mt-8 rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
          <JoinForm code={code} level="church" endpoint="/api/join/s" />
        </div>
      </>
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

/** A malformed escape in the address is a code that cannot be one, not a server error. */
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
