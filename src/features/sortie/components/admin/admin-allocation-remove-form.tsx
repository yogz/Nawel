"use client";

import { useActionState } from "react";
import { X } from "lucide-react";
import { adminRemoveAllocationAction } from "@/features/sortie/actions/admin-debt-actions";
import type { FormActionState } from "@/features/sortie/actions/outing-actions";

type Props = {
  allocationId: string;
  participantName: string;
};

/** Admin control « Retirer » on one seat of a purchase. Debts are re-derived server-side. */
export function AdminAllocationRemoveForm({ allocationId, participantName }: Props) {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(
    adminRemoveAllocationAction,
    {} as FormActionState
  );

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (
      !window.confirm(
        `Retirer la place de ${participantName} ? Les dettes seront recalculées. Si c'était la place d'un invité, il ne sera plus compté.`
      )
    ) {
      e.preventDefault();
    }
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="flex items-center gap-2">
      <input type="hidden" name="allocationId" value={allocationId} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`Retirer la place de ${participantName}`}
        className="inline-flex h-8 items-center gap-1 rounded-full border border-surface-400 px-3 text-xs text-ink-500 transition-colors hover:border-red-700 hover:text-red-700 disabled:opacity-40 motion-safe:active:scale-95"
      >
        <X size={12} strokeWidth={2.2} />
        {pending ? "…" : "Retirer"}
      </button>
      {state.message && <span className="text-xs text-red-700">{state.message}</span>}
    </form>
  );
}
