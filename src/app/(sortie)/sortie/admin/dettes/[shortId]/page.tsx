import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, FileText } from "lucide-react";
import { getAdminDebtView } from "@/features/sortie/queries/admin-debt-queries";
import { canonicalPathSegment } from "@/features/sortie/lib/parse-outing-path";
import { Eyebrow } from "@/features/sortie/components/eyebrow";
import { SwapPurchaserForm } from "@/features/sortie/components/admin/swap-purchaser-form";
import { AdminDebtRow } from "@/features/sortie/components/admin/admin-debt-row";
import { AdminAllocationGiftForm } from "@/features/sortie/components/admin/admin-allocation-gift-form";
import { AdminPurchasePriceForm } from "@/features/sortie/components/admin/admin-purchase-price-form";
import { AdminAllocationAddForm } from "@/features/sortie/components/admin/admin-allocation-add-form";
import { AdminAllocationRemoveForm } from "@/features/sortie/components/admin/admin-allocation-remove-form";
import { isLedgerLockingStatus } from "@/features/sortie/lib/compute-debt-rows";
import { UNSUPPORTED_MODE_MESSAGE } from "@/features/sortie/lib/admin-purchase-corrections";

export const metadata = {
  title: "Dettes — admin",
  robots: { index: false, follow: false },
};

const DATE_FMT = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

function fmtEuros(cents: number): string {
  return (cents / 100).toFixed(2);
}

function formatPurchasePricing(purchase: {
  pricingMode: "unique" | "category" | "nominal";
  uniquePriceCents: number | null;
  adultPriceCents: number | null;
  childPriceCents: number | null;
}): string {
  switch (purchase.pricingMode) {
    case "unique":
      return purchase.uniquePriceCents !== null
        ? ` · ${fmtEuros(purchase.uniquePriceCents)}€/place`
        : "";
    case "category":
      return ` · adulte ${fmtEuros(purchase.adultPriceCents ?? 0)}€ / enfant ${fmtEuros(purchase.childPriceCents ?? 0)}€`;
    case "nominal":
      return " · prix par allocation (voir ci-dessous)";
  }
}

type Props = { params: Promise<{ shortId: string }> };

export default async function AdminDebtDetailPage({ params }: Props) {
  const { shortId } = await params;
  const view = await getAdminDebtView(shortId);
  if (!view) {
    notFound();
  }

  const { outing, purchase, participants, allocations, debts: debtRows, audit } = view;

  // `gifted` est un état terminal sans paiement — toléré. Seuls
  // `declared_paid`/`confirmed` bloquent le swap (et le recalcul serveur).
  const swapLocked = debtRows.some((d) => isLedgerLockingStatus(d.status));
  const canonical = canonicalPathSegment({ slug: outing.slug, shortId: outing.shortId });
  const buyerName = participants.find((p) => p.id === purchase.purchaserParticipantId)?.name ?? "—";
  // Price edit and seat addition only handle the `unique` pricing mode.
  const seatAndPriceEditable = purchase.pricingMode === "unique";

  return (
    <main className="mx-auto max-w-3xl px-6 pb-24 pt-10">
      <nav className="mb-8">
        <Link
          href="/admin/dettes"
          className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-400 transition-colors hover:bg-surface-100 hover:text-acid-600"
        >
          <ArrowLeft size={14} strokeWidth={2.2} />
          dettes
        </Link>
      </nav>

      <header className="mb-8">
        <Eyebrow className="mb-3">─ {outing.status} ─</Eyebrow>
        <h1 className="text-3xl leading-[0.95] font-black tracking-[-0.03em] text-ink-700 sm:text-4xl">
          {outing.title}
        </h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-500">
          {outing.fixedDatetime ? <span>{DATE_FMT.format(outing.fixedDatetime)}</span> : null}
          <Link
            href={`/${canonical}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-acid-700 underline-offset-4 hover:underline"
          >
            page publique
            <ArrowUpRight size={12} strokeWidth={2.2} />
          </Link>
        </p>
      </header>

      <section className="mb-8 rounded-2xl border border-surface-300 bg-surface-50 p-5">
        <h2 className="text-[11px] font-mono uppercase tracking-[0.16em] text-ink-400">payeur</h2>
        <p className="mt-2 text-2xl font-black tracking-[-0.02em] text-ink-700">{buyerName}</p>
        <p className="mt-1 text-[12px] text-ink-500">
          {purchase.totalPlaces} place{purchase.totalPlaces > 1 ? "s" : ""} · mode{" "}
          <strong>{purchase.pricingMode}</strong>
          {formatPurchasePricing(purchase)}
        </p>
        {purchase.proofFileUrl ? (
          <p className="mt-2 text-[12px]">
            <a
              href={purchase.proofFileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-acid-700 underline-offset-4 hover:underline"
            >
              <FileText size={12} strokeWidth={2.2} />
              preuve d&rsquo;achat
            </a>
          </p>
        ) : null}

        <div className="mt-4">
          <SwapPurchaserForm
            shortId={outing.shortId}
            currentBuyerName={buyerName}
            candidates={participants
              .filter((p) => p.canBePurchaser)
              .map((p) => ({
                participantId: p.id,
                name: p.name,
                isBuyer: p.isBuyer,
              }))}
            locked={swapLocked}
          />
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-[11px] font-mono uppercase tracking-[0.16em] text-ink-400">
          allocations ({allocations.length})
        </h2>
        <ul className="space-y-1.5">
          {allocations.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-surface-300 bg-surface-50 px-3 py-2 text-sm"
            >
              <span className="text-ink-700">
                {a.participantName}
                {a.isChild ? <span className="ml-2 text-ink-400">(enfant)</span> : null}
                {a.giftedAt ? <span className="ml-2 text-acid-700">· offerte</span> : null}
              </span>
              <span className="flex items-center gap-3">
                {a.nominalPriceCents !== null ? (
                  <span className="text-xs text-ink-500">{fmtEuros(a.nominalPriceCents)}€</span>
                ) : null}
                {/* L'acheteur n'a pas de dette → rien à offrir sur sa place. */}
                {a.participantId !== purchase.purchaserParticipantId ? (
                  <AdminAllocationGiftForm allocationId={a.id} gifted={a.giftedAt !== null} />
                ) : null}
                <AdminAllocationRemoveForm
                  allocationId={a.id}
                  participantName={a.participantName}
                />
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4">
          {seatAndPriceEditable ? (
            <AdminAllocationAddForm
              shortId={outing.shortId}
              seatCount={allocations.length}
              candidates={participants
                .filter((p) => p.isConfirmed)
                .map((p) => ({ participantId: p.id, name: p.name }))}
            />
          ) : (
            <p className="text-xs text-ink-400">{UNSUPPORTED_MODE_MESSAGE}</p>
          )}
        </div>
      </section>

      {/* After the seats on purpose: fix who is served first, then the price,
          so debts are not rebuilt on every added seat. */}
      <section className="mb-8">
        <h2 className="mb-3 text-[11px] font-mono uppercase tracking-[0.16em] text-ink-400">
          prix
        </h2>
        {seatAndPriceEditable ? (
          <AdminPurchasePriceForm
            shortId={outing.shortId}
            uniquePriceCents={purchase.uniquePriceCents}
          />
        ) : (
          <p className="text-xs text-ink-400">{UNSUPPORTED_MODE_MESSAGE}</p>
        )}
        <p className="mt-3 text-[12px] text-ink-500">
          Aucun mail n&rsquo;est envoyé par ces corrections, préviens les personnes concernées.
          Chaque correction recalcule les dettes, y compris un montant ajusté ou une dette supprimée
          à la main.
        </p>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-[11px] font-mono uppercase tracking-[0.16em] text-ink-400">
          dettes ({debtRows.length})
        </h2>
        {debtRows.length === 0 ? (
          <p className="text-ink-500">Aucune dette enregistrée.</p>
        ) : (
          <ul className="space-y-2">
            {debtRows.map((d) => (
              <AdminDebtRow
                key={d.id}
                debtId={d.id}
                amountCents={d.amountCents}
                status={d.status}
                declaredAt={d.declaredAt}
                confirmedAt={d.confirmedAt}
                debtorName={d.debtor.name}
                creditorName={d.creditor.name}
              />
            ))}
          </ul>
        )}
      </section>

      {audit.length > 0 ? (
        <section>
          <h2 className="mb-3 text-[11px] font-mono uppercase tracking-[0.16em] text-ink-400">
            audit ({audit.length})
          </h2>
          <ul className="space-y-1 font-mono text-[11px] text-ink-500">
            {audit.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-3">
                <span className="text-ink-400">{DATE_FMT.format(a.createdAt)}</span>
                <strong className="text-ink-700">{a.action}</strong>
                {a.actorName ? <span>par {a.actorName}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
