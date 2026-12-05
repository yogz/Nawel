/**
 * Who an admin may set as the purchaser of an existing purchase. Shared by
 * `swapPurchaserAction`, the admin debts page and `scripts/db/swap-purchaser.ts`
 * so the three never drift.
 *
 * The purchaser does not need a seat on the purchase: someone can pay for
 * others (same state as the `ghostBuyer` option at declaration). They must
 * belong to the outing and either be confirmed ("yes") or hold a seat.
 */
export function mayBecomePurchaser(c: {
  outingId: string;
  /** `null` when the participant row was not found. */
  participantOutingId: string | null;
  response: string | null;
  hasAllocation: boolean;
}): boolean {
  if (c.participantOutingId !== c.outingId) {
    return false;
  }
  return c.hasAllocation || c.response === "yes";
}
