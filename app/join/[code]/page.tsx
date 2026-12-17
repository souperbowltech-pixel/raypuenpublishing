import type { Metadata } from "next";
import { headers } from "next/headers";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { JoinForm } from "@/components/join/JoinForm";
import { LEVEL_LABEL } from "@/lib/partners";
import { LOOKUPS_PER_MINUTE, joinLevel, parseJoinCode } from "@/lib/partner-signup";
import { partnerByCode } from "@/lib/partner-store";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
// A sign up link is handed from person to person; it is not a page for search results,
// and the code in its address must not travel on to other sites as a referrer.
export const metadata: Metadata = {
  title: "Church network sign up | Puen Publishing",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * /join/<code>: a church body registers itself under the body whose link this
 * is. The page shows only the owner's name and level, never its contact.
 */
export default async function JoinPage({ params }: { params: { code: string } }) {
  const code = parseJoinCode(decoded(params.code));
  // The page and the form share one count, so reading codes here is no cheaper than posting them.
  const lookups = code ? await rateLimit(`join-lookup:${clientIp(new Request("http://join", { headers: headers() }))}`, LOOKUPS_PER_MINUTE, 60_000) : null;
  const owner = !code ? "missing" : lookups && !lookups.ok ? null : await partnerByCode(code);
  const level = owner && owner !== "missing" ? joinLevel(owner.level) : null;

  let body: React.ReactNode;
  if (owner === null) {
    body = <Notice title="Please try again in a minute">The sign up page cannot be opened right now.</Notice>;
  } else if (owner === "missing" || !code) {
    body = <Notice title="This link is not valid">Please check the link with the person who sent it to you.</Notice>;
  } else if (!level) {
    body = (
      <Notice title={`This is the link of ${owner.name}`}>
        A church&apos;s own link is for its families. Nothing can register under it here.
      </Notice>
    );
  } else {
    body = (
      <>
        <p className="font-semibold text-clay">Puen Publishing church network</p>
        <h1 className="mt-3 break-words font-display text-3xl font-bold leading-tight text-ink sm:text-4xl">
          Register your {LEVEL_LABEL[level]} under {owner.name}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-ink-soft">
          Once registered, you get your own link to pass on to the bodies under you.
        </p>
        <div className="mt-8 rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
          <JoinForm code={code} level={level} />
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
