"use client";

import { useActionState, useId, useState } from "react";
import { adminAddAllocationAction } from "@/features/sortie/actions/admin-debt-actions";
import type { FormActionState } from "@/features/sortie/actions/outing-actions";

type Props = {
  shortId: string;
  /** Seats currently shown: sent back so a double submit or a stale page is refused. */
  seatCount: number;
  candidates: { participantId: string; name: string }[];
};

/**
 * Admin control to add one seat to a confirmed participant. The select is
 * controlled so the person stays selected after a submit: several seats for
 * the same person (their guests) are one click each.
 */
export function AdminAllocationAddForm({ shortId, seatCount, candidates }: Props) {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(
    adminAddAllocationAction,
    {} as FormActionState
  );
  const [target, setTarget] = useState("");
  const selectId = useId();

  if (candidates.length === 0) {
    return <p className="text-xs text-ink-400">Aucun participant confirmé sur cette sortie.</p>;
  }

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="shortId" value={shortId} />
      <input type="hidden" name="expectedSeatCount" value={seatCount} />
      <label htmlFor={selectId} className="text-sm text-ink-500">
        Ajouter une place à
      </label>
      <select
        id={selectId}
        name="participantId"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        className="h-9 rounded-md border border-surface-400 bg-surface-50 px-2 text-sm text-ink-700"
      >
        <option value="">Choisir…</option>
        {candidates.map((c) => (
          <option key={c.participantId} value={c.participantId}>
            {c.name}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={pending || !target}
        className="inline-flex h-9 items-center rounded-full bg-acid-600 px-4 text-xs font-bold uppercase tracking-[0.12em] text-surface-50 transition-colors hover:bg-acid-700 disabled:opacity-40 motion-safe:active:scale-95"
      >
        {pending ? "…" : "Ajouter"}
      </button>
      {state.message && <p className="basis-full text-xs text-red-700">{state.message}</p>}
    </form>
  );
}
