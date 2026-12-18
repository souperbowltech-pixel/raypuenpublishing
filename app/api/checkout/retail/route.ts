import { NextRequest, NextResponse } from "next/server";
import { stripe, isStripeConfigured, STRIPE_NOT_CONFIGURED_MESSAGE } from "@/lib/stripe";
import { PRINTED_BOOKS, findPrintedBook } from "@/lib/checkout";
import { publisherBrand } from "@/lib/book";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { getSiteOrigin } from "@/lib/site";
import { CHURCH_COOKIE, SHARER_COOKIE } from "@/lib/church-cookie";
import { readReferralCookie } from "@/lib/referral-cookie";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // Never let the build-time placeholder key reach a paying customer: fail
  // honestly instead of surfacing an opaque Stripe authentication error.
  if (!isStripeConfigured()) {
    console.error("[checkout/retail] STRIPE_SECRET_KEY is not configured.");
    return NextResponse.json(
      { error: STRIPE_NOT_CONFIGURED_MESSAGE },
      { status: 503 }
    );
  }

  // Rate limit: 10 requests / minute / IP
  const limit = await rateLimit(`checkout-retail:${clientIp(request)}`, 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  try {
    const raw = await request.json().catch(() => ({}));
    // A JSON null, string or array is treated as an empty order, never a crash.
    const body: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    // Geezy when no book is named, so older pages and links keep working.
    const book = body.book === undefined ? PRINTED_BOOKS["geezy-book-1"] : findPrintedBook(body.book);
    if (!book) {
      return NextResponse.json({ error: "Please choose a book." }, { status: 400 });
    }
    let quantity = 1;
    if (body.quantity !== undefined) {
      if (
        typeof body.quantity !== "number" ||
        !Number.isInteger(body.quantity) ||
        body.quantity < 1 ||
        body.quantity > 50
      ) {
        return NextResponse.json(
          { error: "Quantity must be a whole number between 1 and 50." },
          { status: 400 }
        );
      }
      quantity = body.quantity;
    }

    const origin = getSiteOrigin();
    // Who brought this family (a church link, a sharer's link), so the sale can
    // be credited (lib/credit-sale.ts). Only the format is checked here; the
    // webhook looks each code up again.
    const churchCode = readReferralCookie(request.cookies?.get(CHURCH_COOKIE)?.value);
    const sharerCode = readReferralCookie(request.cookies?.get(SHARER_COOKIE)?.value);

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: book.title,
              description: book.description,
              metadata: {
                sku: book.sku,
              },
            },
            unit_amount: book.unitAmountCents,
          },
          quantity,
        },
      ],
      mode: "payment",
      shipping_address_collection: {
        allowed_countries: ["US", "CA", "GB", "AU"],
      },
      metadata: {
        channel: "retail",
        sku: book.sku,
        quantity: quantity.toString(),
        ...(churchCode ? { church_code: churchCode } : {}),
        ...(sharerCode ? { sharer_code: sharerCode } : {}),
      },
      // Legal credit line, shown to the customer on the Stripe Checkout page.
      custom_text: {
        submit: { message: publisherBrand.fullCredit },
      },
      success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/checkout/cancel?book=${book.key}`,
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("[Retail Checkout Error]:", error);
    return NextResponse.json(
      { error: "Failed to create checkout session" },
      { status: 500 }
    );
  }
}
