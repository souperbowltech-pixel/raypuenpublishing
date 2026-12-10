import { NextRequest, NextResponse } from "next/server";
import { stripe, isStripeConfigured, STRIPE_NOT_CONFIGURED_MESSAGE } from "@/lib/stripe";
import { findGuide, guideOffer } from "@/lib/guides";
import { publisherBrand } from "@/lib/book";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { getSiteOrigin } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => ({}));
  // A JSON null, string or array names no Guide, never a crash.
  const body: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const guide = findGuide(body.guide);
  if (!guide) {
    return NextResponse.json({ error: "Please choose a Parent's Guide." }, { status: 400 });
  }
  // Only a Book 2 Guide is sold on its own: Book 1's is free after two
  // families, and from Book 3 the Guide comes inside the book kit.
  const offer = guideOffer(guide.book);
  if (offer.kind !== "paid") {
    return NextResponse.json({ error: "This Parent's Guide is not sold on its own." }, { status: 400 });
  }
  // Closed until its file is in the library and can be delivered. Enforced
  // here and not only on the page, because a hidden button is not a rule.
  if (!guide.available) {
    return NextResponse.json({ error: "This Parent's Guide is not on sale yet." }, { status: 503 });
  }

  // Never let the build-time placeholder key reach a paying customer: fail
  // honestly instead of surfacing an opaque Stripe authentication error.
  if (!isStripeConfigured()) {
    console.error("[checkout/guide] STRIPE_SECRET_KEY is not configured.");
    return NextResponse.json(
      { error: STRIPE_NOT_CONFIGURED_MESSAGE },
      { status: 503 }
    );
  }

  const limit = await rateLimit(`checkout-guide:${clientIp(request)}`, 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  try {
    const origin = getSiteOrigin();

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: guide.title,
              description: "A download in full colour. Your library code arrives by email.",
            },
            unit_amount: Math.round(offer.price * 100),
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      metadata: {
        channel: "guide_digital",
        order_type: "guide_digital",
        guide: guide.slug,
      },
      custom_text: {
        submit: { message: publisherBrand.fullCredit },
      },
      success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/guide`,
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[Guide Checkout Error]:", error);
    return NextResponse.json(
      { error: "Failed to create checkout session" },
      { status: 500 }
    );
  }
}
