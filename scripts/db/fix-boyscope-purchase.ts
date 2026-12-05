import * as dotenv from "dotenv";
dotenv.config();
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/db";
import {
  outings,
  participants,
  purchases,
  purchaseAllocations,
  debts,
  auditLog,
} from "../../drizzle/sortie-schema";
import { user } from "../../drizzle/schema";
import { computeDebtRows } from "../../src/features/sortie/lib/compute-debt-rows";

// Fix one-shot pour la sortie « BOYSCOPE » (shortId=HwP5zZrR).
//
// Contexte : la sortie a été créée par Nicolas pour le compte de Julien, et
// l'achat déclaré à 0 € pour 2 places (Nicolas, Vangelis) avant qu'Eric et
// Julien ne soient ajoutés. Le payeur a déjà été basculé sur Julien
// (scripts/db/swap-purchaser.ts). La page « Qui vient ? » est figée après
// l'achat : aucun chemin de l'app ne permet d'ajouter des places.
//
// Réalité : Julien a acheté 6 places à 59 € — Julien, Nicolas, Vangelis, Eric
// et 2 invités de Julien (noms inconnus).
//
// État attendu avant :
//   - Achat Julien, totalPlaces=2, unique 0 €, allocations [Nicolas, Vangelis]
//   - 0 dette
//
// État cible :
//   - Julien : +2 adultes (ses deux invités)
//   - Achat Julien, totalPlaces=6, unique 59 €
//   - Allocations [Nicolas, Vangelis, Eric, Julien ×3]
//   - Dettes Nicolas, Vangelis, Eric → Julien : 59 € chacune
//
// Aucun e-mail n'est envoyé.
//
// Usage:
//   npx tsx scripts/db/fix-boyscope-purchase.ts          (dry-run)
//   npx tsx scripts/db/fix-boyscope-purchase.ts --apply  (exécute)

const SHORT_ID = "HwP5zZrR";
const JULIEN = "e588b887-1c48-48c5-8f7d-4027ab05d896";
const NICOLAS = "f664d571-6e69-4bb4-b25c-836079a9784f";
const VANGELIS = "f3151edc-3511-4f16-a23e-abd3e5ba257f";
const ERIC = "13a54397-f066-444d-8da1-47bf389a5f40";
const JULIEN_GUESTS = 2;
const TOTAL_PLACES = 6;
const PRICE_CENTS = 5900;

function refuse(message: string): never {
  console.error(`Refus : ${message}`);
  process.exit(1);
}

async function main() {
  const apply = process.argv.includes("--apply");

  const outing = await db.query.outings.findFirst({ where: eq(outings.shortId, SHORT_ID) });
  if (!outing) {
    refuse(`sortie ${SHORT_ID} introuvable.`);
  }
  const purchase = await db.query.purchases.findFirst({
    where: eq(purchases.outingId, outing.id),
  });
  if (!purchase) {
    refuse("aucun achat sur cette sortie.");
  }

  const parts = await db
    .select({
      id: participants.id,
      userId: participants.userId,
      response: participants.response,
      extraAdults: participants.extraAdults,
      extraChildren: participants.extraChildren,
      anonName: participants.anonName,
      userName: user.name,
      role: user.role,
    })
    .from(participants)
    .leftJoin(user, eq(participants.userId, user.id))
    .where(eq(participants.outingId, outing.id));
  const byId = new Map(parts.map((p) => [p.id, p]));
  const nameOf = (id: string) => byId.get(id)?.userName ?? byId.get(id)?.anonName ?? id;

  for (const id of [JULIEN, NICOLAS, VANGELIS, ERIC]) {
    const p = byId.get(id);
    if (!p || p.response !== "yes") {
      refuse(`participant ${id} absent de la sortie ou non confirmé.`);
    }
    if (p.extraAdults !== 0 || p.extraChildren !== 0) {
      refuse(`${nameOf(id)} a déjà des invités — état inattendu, inspecter d'abord.`);
    }
  }
  // L'auteur du journal d'audit : Nicolas, qui doit être admin.
  const actor = byId.get(NICOLAS);
  if (!actor?.userId || actor.role !== "admin") {
    refuse("Nicolas n'est pas rattaché à un compte admin.");
  }

  const allocs = await db.query.purchaseAllocations.findMany({
    where: eq(purchaseAllocations.purchaseId, purchase.id),
  });
  const existingDebts = await db.query.debts.findMany({ where: eq(debts.outingId, outing.id) });

  const allocIds = allocs.map((a) => a.participantId).sort();
  const stateIsExpected =
    purchase.purchaserParticipantId === JULIEN &&
    purchase.pricingMode === "unique" &&
    purchase.uniquePriceCents === 0 &&
    purchase.totalPlaces === 2 &&
    allocIds.length === 2 &&
    allocIds[0] === [NICOLAS, VANGELIS].sort()[0] &&
    allocIds[1] === [NICOLAS, VANGELIS].sort()[1] &&
    allocs.every((a) => !a.isChild && a.giftedAt === null) &&
    existingDebts.length === 0;
  if (!stateIsExpected) {
    refuse("l'état de l'achat n'est pas celui attendu (déjà corrigé ?). Inspecter d'abord.");
  }

  const newAllocations = [
    { purchaseId: purchase.id, participantId: ERIC, isChild: false },
    ...Array.from({ length: 1 + JULIEN_GUESTS }, () => ({
      purchaseId: purchase.id,
      participantId: JULIEN,
      isChild: false,
    })),
  ];
  if (allocs.length + newAllocations.length !== TOTAL_PLACES) {
    refuse("le total des places ne tombe pas sur 6.");
  }

  // Même calcul que l'app : chaque personne servie qui n'est pas le payeur
  // doit le prix de ses places au payeur.
  const newDebts = computeDebtRows(
    [...allocs, ...newAllocations.map((a) => ({ ...a, nominalPriceCents: null, giftedAt: null }))],
    { ...purchase, uniquePriceCents: PRICE_CENTS }
  ).map((r) => ({
    outingId: outing.id,
    debtorParticipantId: r.debtorParticipantId,
    creditorParticipantId: JULIEN,
    amountCents: r.amountCents,
    status: r.status,
  }));

  console.log(`\nSortie  : ${outing.title} (${outing.shortId})`);
  console.log(`Payeur  : ${nameOf(JULIEN)}`);
  console.log(`\nActions :`);
  console.log(`  - ${nameOf(JULIEN)} : invités adultes 0 → ${JULIEN_GUESTS}`);
  console.log(
    `  - Achat : places ${purchase.totalPlaces} → ${TOTAL_PLACES}, prix ${(purchase.uniquePriceCents ?? 0) / 100} € → ${PRICE_CENTS / 100} € la place`
  );
  console.log(`  - Places ajoutées (${newAllocations.length}) :`);
  newAllocations.forEach((a) => console.log(`      · ${nameOf(a.participantId)}`));
  console.log(`  - Dettes créées (${newDebts.length}) :`);
  newDebts.forEach((d) =>
    console.log(
      `      · ${nameOf(d.debtorParticipantId)} doit ${(d.amountCents / 100).toFixed(2)} € à ${nameOf(d.creditorParticipantId)} [${d.status}]`
    )
  );
  console.log(`  - Journal d'audit : PURCHASE_ADMIN_SEATS_AND_PRICE_FIXED`);
  console.log(`  - Aucun e-mail envoyé`);

  if (!apply) {
    console.log("\n[dry-run] Relance avec --apply pour exécuter.");
    process.exit(0);
  }

  await db.transaction(async (tx) => {
    await tx
      .update(participants)
      .set({ extraAdults: JULIEN_GUESTS })
      .where(eq(participants.id, JULIEN));
    await tx.insert(purchaseAllocations).values(newAllocations);
    await tx
      .update(purchases)
      .set({ totalPlaces: TOTAL_PLACES, uniquePriceCents: PRICE_CENTS })
      .where(eq(purchases.id, purchase.id));
    if (newDebts.length > 0) {
      await tx.insert(debts).values(newDebts);
    }
    await tx.insert(auditLog).values({
      actorUserId: actor.userId,
      outingId: outing.id,
      action: "PURCHASE_ADMIN_SEATS_AND_PRICE_FIXED",
      payload: JSON.stringify({
        purchaseId: purchase.id,
        before: { totalPlaces: purchase.totalPlaces, uniquePriceCents: purchase.uniquePriceCents },
        after: { totalPlaces: TOTAL_PLACES, uniquePriceCents: PRICE_CENTS },
        addedAllocations: newAllocations.map((a) => a.participantId),
        buyerExtraAdults: JULIEN_GUESTS,
        debts: newDebts,
        reason:
          "Achat réel : 6 places à 59 € payées par Julien ; places ajoutées après la déclaration",
      }),
    });
  });

  console.log(`\nDone. Re-inspect : npx tsx scripts/db/inspect-purchase.ts ${SHORT_ID}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
