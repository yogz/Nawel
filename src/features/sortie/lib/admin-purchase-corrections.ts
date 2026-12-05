import { z } from "zod";
import { shortIdSchema } from "@/features/sortie/actions/schemas";

/**
 * Pure rules for the admin corrections of an existing purchase (price, seats)
 * on `/admin/dettes/[shortId]`. Cf.
 * docs/superpowers/specs/2026-12-05-sortie-admin-purchase-corrections-design.md
 */

export const UNSUPPORTED_MODE_MESSAGE = "Ce mode de tarif n'est pas géré ici.";

/** Same ceiling as the RSVP and « Qui vient ? » forms. */
export const MAX_GUESTS_PER_PERSON = 10;

type Extras = { extraAdults: number; extraChildren: number };

/**
 * Guests follow the seats beyond a person's first one, so the public headcount
 * matches what was bought. Adding an ADULT seat: the first seat is the
 * person's own, each further one is a guest. A guest already announced but
 * not yet served is not counted twice.
 */
export function extrasAfterAddingSeat(c: Extras & { adultSeatsBefore: number }): Extras {
  // One step at a time, so that removing the seat again undoes exactly this
  // (a person can already hold more seats than announced, after a cession).
  const everyoneServed = c.adultSeatsBefore >= 1 + c.extraAdults;
  return {
    extraAdults: everyoneServed ? c.extraAdults + 1 : c.extraAdults,
    extraChildren: c.extraChildren,
  };
}

/**
 * Removing one seat (counts taken BEFORE the removal). A guest goes away only
 * when every announced person was served; removing someone's only seat changes
 * nothing, they still come (they may have bought their own ticket).
 */
export function extrasAfterRemovingSeat(
  c: Extras & { adultSeatsBefore: number; childSeatsBefore: number; isChild: boolean }
): Extras {
  if (c.isChild) {
    const everyoneServed = c.extraChildren > 0 && c.childSeatsBefore >= c.extraChildren;
    return {
      extraAdults: c.extraAdults,
      extraChildren: everyoneServed ? c.extraChildren - 1 : c.extraChildren,
    };
  }
  const everyoneServed = c.extraAdults > 0 && c.adultSeatsBefore >= 1 + c.extraAdults;
  return {
    extraAdults: everyoneServed ? c.extraAdults - 1 : c.extraAdults,
    extraChildren: c.extraChildren,
  };
}

const MAX_PRICE_EUROS = 10_000;

// The form posts euros; the DB stores cents. An empty field is invalid, not 0
// (`z.coerce.number()` alone would turn "" into 0 and wipe every debt).
export const adminPriceSchema = z
  .object({
    shortId: shortIdSchema,
    priceEuros: z.string().trim().min(1).pipe(z.coerce.number().min(0).max(MAX_PRICE_EUROS)),
  })
  .transform(({ shortId, priceEuros }) => ({
    shortId,
    priceCents: Math.round(priceEuros * 100),
  }));
