# Sortie — corriger un achat depuis l'admin — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Depuis `/admin/dettes/[shortId]`, l'admin peut modifier le prix d'un achat, y ajouter une place et en retirer une ; les dettes sont re-dérivées et tout est journalisé.

**Architecture:** Trois Server Actions dans `admin-debt-actions.ts`, calquées sur `applyAdminAllocationGift` (garde `assertSortieAdmin`, transaction, `recomputeDebtsForPurchase`, audit, revalidation). Le comptage des invités et la validation du prix vivent dans un module pur testé. Trois petits formulaires client sur la page existante.

**Tech Stack:** Next.js 16 Server Actions, React 19 `useActionState`, Drizzle (transactions, `.for("update")`, `.returning()`), Zod, Vitest. Uniquement des API déjà utilisées dans ces fichiers.

**Spec:** `docs/superpowers/specs/2026-12-05-sortie-admin-purchase-corrections-design.md`

## Global Constraints

- Sortie = FR-only, strings en dur, pas de `useTranslations`. Code neuf (noms, commentaires) en anglais.
- Palette Acid Cabinet inversée : reprendre telles quelles les classes des formulaires admin existants (`swap-purchaser-form.tsx`, `admin-allocation-gift-form.tsx`).
- Aucun `any`. `<button type="submit">` explicite, `disabled={pending}`, hauteur comme les contrôles admin voisins, `motion-safe:` sur les transitions, `<label>` ou `aria-label` sur chaque champ.
- Aucun e-mail envoyé par ces actions.
- Mode `unique` seulement pour le prix et l'ajout. Autres modes (`category`, `nominal`) : message `UNSUPPORTED_MODE_MESSAGE` = « Ce mode de tarif n'est pas géré ici. ». Le retrait fonctionne dans tous les modes.
- Dans chaque transaction : `SELECT … FOR UPDATE` sur la ligne `purchases` **en premier**, et c'est **cette ligne verrouillée** (pas celle lue avant) qui sert au contrôle, à la mutation et à `recomputeDebtsForPurchase`.
- `DebtLockError` → `{ message: e.message }`, rien n'est écrit (mutation et recalcul dans la même transaction).
- Audit : chaque action journalise les dettes de la sortie avant et après (même forme que `swapPurchaserAction`), avec `actorUserId: session.user.id`.
- Ne modifier aucun chemin utilisateur (`editPurchaseAction`, `declarePurchaseAction`, `cedeAllocationAction`, `recomputeDebtsForPurchase`…).
- Prix : 0 accepté, plafond 10 000 €. Invités : plafond 10 par personne (celui des formulaires, `who-is-coming-actions.ts`).
- Vérification de fin de tâche : `npx vitest run src/features/sortie` vert, `npx tsc --noEmit` et `npx eslint <fichiers touchés>` sans sortie.

## Risque accepté (hors périmètre)

`cedeAllocationAction`, `giftAllocationAction` et l'édition de prix côté payeur ne verrouillent pas la ligne `purchases`. Si l'un d'eux s'exécute dans la même poignée de millisecondes qu'une correction admin sur une sortie **sans aucune dette**, deux recalculs peuvent se croiser. Défaut déjà présent entre ces chemins, fenêtre minuscule, un seul admin : non traité ici, pour ne pas toucher aux chemins utilisateur.

## Review Focus

1. **Double envoi de « Ajouter »** (double-clic, page périmée) : une seule place créée → champ caché `expectedSeatCount` comparé sous verrou ; refus « La liste des places a changé. Recharge la page. » sinon (Task 2).
2. **Remboursement `declared_paid`/`confirmed`** : refus, rien n'est écrit (Tasks 1 et 2, relecture).
3. **Prix invalide** (vide, « abc », négatif, > 10 000) : erreur, aucune écriture → tests du schéma (Task 1).
4. **Ajout puis retrait d'une même place** : le compteur d'invités revient à sa valeur de départ, pas d'invité fantôme → tests des règles (Task 2).
5. **Achat modifié entre le chargement et la transaction** (prix ou payeur changé ailleurs) : le recalcul utilise la ligne verrouillée (Tasks 1 et 2, relecture).

---

### Task 1: Modifier le prix depuis l'admin

**Files:**

- Create: `src/features/sortie/lib/admin-purchase-corrections.ts`
- Test: `src/features/sortie/lib/admin-purchase-corrections.test.ts`
- Modify: `src/features/sortie/lib/admin-audit-actions.ts` (ajouter `PURCHASE_ADMIN_PRICE_UPDATED`)
- Modify: `src/features/sortie/actions/admin-debt-actions.ts`
- Create: `src/features/sortie/components/admin/admin-purchase-price-form.tsx`
- Modify: `src/app/(sortie)/sortie/admin/dettes/[shortId]/page.tsx`

**Interfaces — Produces:**

```ts
// admin-purchase-corrections.ts
export const UNSUPPORTED_MODE_MESSAGE = "Ce mode de tarif n'est pas géré ici.";
// { shortId, priceEuros } → { shortId, priceCents }. `z.coerce.number()`, min 0,
// max 10 000, `Math.round(v * 100)`. Chaîne vide = invalide (pas 0).
export const adminPriceSchema: z.ZodType<
  { shortId: string; priceCents: number },
  z.ZodTypeDef,
  unknown
>;

// admin-debt-actions.ts
export async function adminUpdatePurchasePriceAction(
  _prev: FormActionState,
  formData: FormData
): Promise<FormActionState>;
// `revalidateForOuting` revalide en plus `/${canonical}` (page publique).
```

- [ ] **Step 1: Tests qui échouent**

```ts
const parse = (priceEuros: string) =>
  adminPriceSchema.safeParse({ shortId: "HwP5zZrR", priceEuros });
expect(parse("59")).toMatchObject({ success: true, data: { priceCents: 5900 } });
expect(parse("19.99")).toMatchObject({ success: true, data: { priceCents: 1999 } });
expect(parse("0")).toMatchObject({ success: true, data: { priceCents: 0 } });
expect(parse("10000")).toMatchObject({ success: true, data: { priceCents: 1000000 } });
for (const bad of ["", "abc", "-1", "10000.01"]) {
  expect(parse(bad).success).toBe(false);
}
```

- [ ] **Step 2:** `npx vitest run src/features/sortie/lib/admin-purchase-corrections.test.ts` → FAIL (module introuvable).
- [ ] **Step 3:** Implémenter le schéma (réutiliser `shortIdSchema` de `actions/schemas.ts`) → même commande PASS.
- [ ] **Step 4:** Action. `assertSortieAdmin` → parse → sortie par `shortId`. Transaction : achat verrouillé (`FOR UPDATE`, par `outingId`) sinon « Aucun achat enregistré sur cette sortie. » ; si `pricingMode !== "unique"` → `UNSUPPORTED_MODE_MESSAGE` ; `UPDATE uniquePriceCents` ; `recomputeDebtsForPurchase(tx, { ...lockedPurchase, uniquePriceCents: priceCents })` (passer l'objet porteur du NOUVEAU prix, piège documenté dans `editPurchaseAction`) ; audit `{ purchaseId, before: { uniquePriceCents, debts }, after: { uniquePriceCents, debts } }`. Les refus métier dans la transaction se font en renvoyant un message sans rien écrire.
- [ ] **Step 5:** `AdminPurchasePriceForm({ shortId, pricingMode, uniquePriceCents })` : `useActionState`, champ étiqueté « Prix la place (€) » `type="number" step="0.01" min="0" max="10000" inputMode="decimal"` pré-rempli en euros, bouton « Modifier le prix », erreur dessous. Mode ≠ `unique` : afficher `UNSUPPORTED_MODE_MESSAGE` à la place.
- [ ] **Step 6:** Page : nouvelle section « prix » **entre « allocations » et « dettes »** (on règle les places avant le prix), avec le formulaire et la phrase : « Aucun mail n'est envoyé par ces corrections, préviens les personnes concernées. Chaque correction recalcule les dettes, y compris un montant ajusté ou une dette supprimée à la main. »
- [ ] **Step 7:** Vérification de fin de tâche. Commit `feat(sortie): l'admin peut modifier le prix d'un achat`.

### Task 2: Ajouter et retirer une place depuis l'admin

**Files:**

- Modify: `src/features/sortie/lib/admin-purchase-corrections.ts` + son test
- Modify: `src/features/sortie/lib/admin-audit-actions.ts` (ajouter `ALLOCATION_ADMIN_ADDED`, `ALLOCATION_ADMIN_REMOVED`)
- Modify: `src/features/sortie/actions/admin-debt-actions.ts`
- Modify: `src/features/sortie/queries/admin-debt-queries.ts` (`AdminParticipantRef.isConfirmed: boolean` = `response === "yes"`)
- Create: `src/features/sortie/components/admin/admin-allocation-add-form.tsx`
- Create: `src/features/sortie/components/admin/admin-allocation-remove-form.tsx`
- Modify: `src/app/(sortie)/sortie/admin/dettes/[shortId]/page.tsx`

**Interfaces — Produces:**

```ts
// admin-purchase-corrections.ts — guests follow the seats beyond a person's first one.
export const MAX_GUESTS_PER_PERSON = 10;
type Extras = { extraAdults: number; extraChildren: number };
/** Adding an ADULT seat. `adultSeatsBefore` = adult seats the person already holds. */
export function extrasAfterAddingSeat(c: Extras & { adultSeatsBefore: number }): Extras;
/** Removing one seat. Counts are taken BEFORE the removal. */
export function extrasAfterRemovingSeat(
  c: Extras & { adultSeatsBefore: number; childSeatsBefore: number; isChild: boolean }
): Extras;

// admin-debt-actions.ts — both `(_prev, formData) => Promise<FormActionState>`
// adminAddAllocationAction: shortId, participantId (uuid), expectedSeatCount (int ≥ 0)
// adminRemoveAllocationAction: allocationId (uuid)
```

Règles :

- Ajout : `extraAdults = max(extraAdults, adultSeatsBefore)` (la 1re place est celle de la personne, chaque suivante est un invité ; un invité déjà annoncé n'est pas compté deux fois).
- Retrait adulte : si `adultSeatsBefore >= 2` **et** `adultSeatsBefore === 1 + extraAdults` (tous ses annoncés étaient servis) → `extraAdults - 1` ; sinon inchangé. Retirer l'unique place d'une personne ne change rien : elle vient toujours.
- Retrait enfant : si `childSeatsBefore === extraChildren` → `extraChildren - 1` ; sinon inchangé.

- [ ] **Step 1: Tests qui échouent**

```ts
const none = { extraAdults: 0, extraChildren: 0 };
// ajout
expect(extrasAfterAddingSeat({ ...none, adultSeatsBefore: 0 })).toEqual(none);
expect(extrasAfterAddingSeat({ ...none, adultSeatsBefore: 1 })).toEqual({
  extraAdults: 1,
  extraChildren: 0,
});
expect(extrasAfterAddingSeat({ extraAdults: 2, extraChildren: 1, adultSeatsBefore: 1 })).toEqual({
  extraAdults: 2,
  extraChildren: 1,
});
// retrait
expect(
  extrasAfterRemovingSeat({
    extraAdults: 2,
    extraChildren: 0,
    adultSeatsBefore: 3,
    childSeatsBefore: 0,
    isChild: false,
  })
).toEqual({ extraAdults: 1, extraChildren: 0 });
expect(
  extrasAfterRemovingSeat({ ...none, adultSeatsBefore: 1, childSeatsBefore: 0, isChild: false })
).toEqual(none);
expect(
  extrasAfterRemovingSeat({
    extraAdults: 2,
    extraChildren: 0,
    adultSeatsBefore: 2,
    childSeatsBefore: 0,
    isChild: false,
  })
).toEqual({ extraAdults: 2, extraChildren: 0 }); // un annoncé n'était pas servi
expect(
  extrasAfterRemovingSeat({
    extraAdults: 0,
    extraChildren: 1,
    adultSeatsBefore: 1,
    childSeatsBefore: 1,
    isChild: true,
  })
).toEqual(none);
// ajout puis retrait = retour au départ (pas d'invité fantôme)
const added = extrasAfterAddingSeat({ ...none, adultSeatsBefore: 1 });
expect(
  extrasAfterRemovingSeat({ ...added, adultSeatsBefore: 2, childSeatsBefore: 0, isChild: false })
).toEqual(none);
```

- [ ] **Step 2:** lancer le test → FAIL ; implémenter les deux règles → PASS.
- [ ] **Step 3:** `adminAddAllocationAction`. Garde admin, parse, sortie. Transaction : achat verrouillé ; mode ≠ `unique` → `UNSUPPORTED_MODE_MESSAGE` ; relire les allocations de l'achat ; si leur nombre ≠ `expectedSeatCount` → « La liste des places a changé. Recharge la page. » ; participant (même sortie, `response === "yes"`) sinon « Ce participant doit être confirmé sur cette sortie. » ; `extrasAfterAddingSeat` ; si `extraAdults > MAX_GUESTS_PER_PERSON` → « Maximum 10 invités par personne. » ; insérer l'allocation (`isChild: false`, `nominalPriceCents: null`) ; `UPDATE participants` seulement si les invités changent ; `totalPlaces` = nombre réel d'allocations ; `recomputeDebtsForPurchase(tx, lockedPurchase)` ; audit `{ purchaseId, allocationId, participantId, extrasBefore, extrasAfter, debtsBefore, debtsAfter }`.
- [ ] **Step 4:** `adminRemoveAllocationAction`. Garde admin, parse, `loadAllocationContext` sinon « Place introuvable. ». Transaction : achat verrouillé ; relire ses allocations ; s'il n'en reste qu'une → « Impossible de retirer la dernière place d'un achat. » ; `DELETE … RETURNING` par id, si rien n'est supprimé (double-clic) sortir sans rien écrire ; `extrasAfterRemovingSeat` avec les places de la personne comptées avant le retrait, `UPDATE participants` seulement si changement ; `totalPlaces` recalé ; `recomputeDebtsForPurchase` ; audit avec la ligne supprimée, les invités et les dettes avant/après.
- [ ] **Step 5:** Formulaires. `AdminAllocationRemoveForm({ allocationId, participantName })` : bouton « Retirer », `window.confirm("Retirer la place de <nom> ? Les dettes seront recalculées. Si c'était la place d'un invité, il ne sera plus compté.")`. `AdminAllocationAddForm({ shortId, seatCount, candidates })` : `<select>` **contrôlé** (état React, comme `SwapPurchaserForm`) étiqueté « Ajouter une place à », première option « Choisir… », la personne reste sélectionnée après l'envoi ; champ caché `expectedSeatCount={seatCount}` ; bouton « Ajouter » désactivé sans sélection.
- [ ] **Step 6:** Page : « Retirer » sur chaque ligne de place (à côté de « Offrir »), formulaire d'ajout sous la liste avec `candidates = participants.filter((p) => p.isConfirmed)` (remplacé par `UNSUPPORTED_MODE_MESSAGE` hors mode `unique`).
- [ ] **Step 7:** Vérification de fin de tâche, relecture des 5 points de Review Focus dans le code écrit. Commit `feat(sortie): l'admin peut ajouter et retirer des places d'un achat`.

### Clôture

- Sous-agent simplification sur la branche, appliquer ce qui tient.
- Supprimer `scripts/db/fix-boyscope-purchase.ts` (déjà exécuté, état vérifié en base le 2026-12-05 ; il reste dans l'historique git).
- PR vers `main`, à la suite de la #237.
