"use client";

import { useActionState, useId } from "react";
import { adminUpdatePurchasePriceAction } from "@/features/sortie/actions/admin-debt-actions";
import type { FormActionState } from "@/features/sortie/actions/outing-actions";

type Props = {
  shortId: string;
  uniquePriceCents: number | null;
};

/**
 * Admin control to correct the per-seat price of a purchase in `unique`
 * pricing mode (the page does not render it for other modes). Debts are
 * re-derived server-side; no e-mail is sent.
 */
export function AdminPurchasePriceForm({ shortId, uniquePriceCents }: Props) {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(
    adminUpdatePurchasePriceAction,
    {} as FormActionState
  );
  const inputId = useId();

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="shortId" value={shortId} />
      <label htmlFor={inputId} className="text-sm text-ink-500">
        Prix la place (€)
      </label>
      <input
        id={inputId}
        name="priceEuros"
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        max="10000"
        required
        defaultValue={((uniquePriceCents ?? 0) / 100).toFixed(2)}
        className="h-9 w-28 rounded-md border border-surface-400 bg-surface-50 px-2 text-sm text-ink-700"
      />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-9 items-center rounded-full bg-acid-600 px-4 text-xs font-bold uppercase tracking-[0.12em] text-surface-50 transition-colors hover:bg-acid-700 disabled:opacity-40 motion-safe:active:scale-95"
      >
        {pending ? "…" : "Modifier le prix"}
      </button>
      {state.message && <p className="basis-full text-xs text-red-700">{state.message}</p>}
    </form>
  );
}
