import { z } from "zod";
import { shortIdSchema } from "@/features/sortie/actions/schemas";

/**
 * Pure rules for the admin corrections of an existing purchase (price, seats)
 * on `/admin/dettes/[shortId]`. Cf.
 * docs/superpowers/specs/2026-12-05-sortie-admin-purchase-corrections-design.md
 */

export const UNSUPPORTED_MODE_MESSAGE = "Ce mode de tarif n'est pas géré ici.";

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
