# Sortie — corriger un achat depuis l'admin — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Depuis `/admin/dettes/[shortId]`, l'admin peut modifier le prix d'un achat, y ajouter une place et en retirer une ; les dettes sont re-dérivées et tout est journalisé.

**Architecture:** Trois Server Actions dans `admin-debt-actions.ts`, calquées sur `applyAdminAllocationGift` (garde `assertSortieAdmin`, transaction, `recomputeDebtsForPurchase`, audit, revalidation). Les décisions (qui peut recevoir une place, effet sur les invités, dernière place, validation des prix) vivent dans un module pur testé. Trois petits formulaires client sur la page existante.

**Tech Stack:** Next.js 16 Server Actions, React 19 `useActionState`, Drizzle (transactions, `.for("update")`), Zod, Vitest. Uniquement des API déjà utilisées dans ces fichiers.

**Spec:** `docs/superpowers/specs/2026-12-05-sortie-admin-purchase-corrections-design.md`

## Global Constraints

- Sortie = FR-only, strings en dur, pas de `useTranslations`. Code, noms et commentaires de code neuf en anglais.
- Palette Acid Cabinet inversée : reprendre telles quelles les classes des formulaires admin existants (`swap-purchaser-form.tsx`, `admin-allocation-gift-form.tsx`), ne pas inventer de couleurs.
- Aucun `any`. `<button type="submit">` explicite, cible tactile ≥ `h-9` comme les contrôles admin voisins, `motion-safe:` sur les transitions, `<label>` ou `aria-label` sur chaque champ.
- Aucun e-mail envoyé par ces actions.
- Tout recalcul de dettes passe par `recomputeDebtsForPurchase` ; `DebtLockError` → renvoyer `{ message: e.message }`.
- Ne pas modifier `editPurchaseAction`, `declarePurchaseAction`, `cedeAllocationAction` ni aucun chemin utilisateur.
- Prix : 0 accepté, plafond 10 000 € (`10_000_00` centimes). Places : plafond `MAX_PLACES_PER_OUTING` (100, exporté par `lib/already-bought/participant-plan.ts`).
- Mode `nominal` : prix et ajout refusés avec le message « Mode prix par place : la correction passe par le payeur. » ; retrait autorisé.
- Vérification de fin de tâche : `npx vitest run src/features/sortie` vert, `npx tsc --noEmit` et `npx eslint <fichiers touchés>` sans sortie.

## Review Focus

1. Double-clic sur « Ajouter » : une seule place doit être créée par clic réel → verrou `FOR UPDATE` sur la ligne `purchases` en tête de transaction (Task 3, vérifié en relecture).
2. Correction alors qu'un remboursement est `declared_paid`/`confirmed` : refus, rien n'est écrit (mutation et recalcul dans la même transaction, l'exception annule tout) → Tasks 2 et 3.
3. Retrait d'une place **offerte** : la dette `gifted` dérivée doit disparaître avec elle, sans « dé-offrir » les autres → garanti par le recalcul ; test `computeDebtRows` ajouté en Task 1.
4. Prix saisi invalide (vide, négatif, > 10 000, « abc ») : message d'erreur, aucune écriture → tests du schéma en Task 1.
5. Ajout d'une place à quelqu'un qui n'est pas `yes` ou qui est d'une autre sortie : refus → tests `mayReceiveSeat` en Task 1.

---

### Task 1: Règles pures et schémas

**Files:**

- Create: `src/features/sortie/lib/admin-purchase-corrections.ts`
- Test: `src/features/sortie/lib/admin-purchase-corrections.test.ts`
- Test (ajout d'un cas) : `src/features/sortie/lib/compute-debt-rows.test.ts`

**Interfaces — Produces:**

```ts
export const NOMINAL_MODE_MESSAGE = "Mode prix par place : la correction passe par le payeur.";

export function mayReceiveSeat(c: {
  outingId: string;
  participantOutingId: string | null; // null = participant introuvable
  response: string | null;
}): boolean; // même sortie ET response === "yes"

export function extrasAfterAddingSeat(c: {
  extraAdults: number;
  extraChildren: number;
  adultSeats: number; // places adultes détenues AVANT l'ajout
  childSeats: number; // places enfants détenues AVANT l'ajout
  isChild: boolean;
}): { extraAdults: number; extraChildren: number };

export function mayRemoveSeat(totalSeats: number): boolean; // totalSeats > 1

// FormData → centimes. Champs en euros, `z.coerce.number()`, min 0, max 10 000,
// arrondi `Math.round(v * 100)`. Une chaîne vide est invalide (pas 0).
export const adminPriceSchema: z.ZodDiscriminatedUnion<"pricingMode", [...]>;
// { shortId, pricingMode: "unique", uniquePriceEuros } → uniquePriceCents
// { shortId, pricingMode: "category", adultPriceEuros, childPriceEuros } → adultPriceCents, childPriceCents
```

Règle de `extrasAfterAddingSeat` : après l'ajout, `1 + extraAdults` ≥ places adultes et `extraChildren` ≥ places enfants ; on n'augmente que le strict nécessaire et on ne diminue jamais.

- [ ] **Step 1: Tests qui échouent** — dans `admin-purchase-corrections.test.ts` :

```ts
// mayReceiveSeat
expect(mayReceiveSeat({ outingId: "o1", participantOutingId: "o1", response: "yes" })).toBe(true);
expect(mayReceiveSeat({ outingId: "o1", participantOutingId: "o2", response: "yes" })).toBe(false);
expect(mayReceiveSeat({ outingId: "o1", participantOutingId: null, response: "yes" })).toBe(false);
expect(mayReceiveSeat({ outingId: "o1", participantOutingId: "o1", response: "no" })).toBe(false);

// extrasAfterAddingSeat
const none = { extraAdults: 0, extraChildren: 0 };
// première place d'un participant : c'est la sienne
expect(extrasAfterAddingSeat({ ...none, adultSeats: 0, childSeats: 0, isChild: false })).toEqual(
  none
);
// deuxième place adulte : un invité de plus
expect(extrasAfterAddingSeat({ ...none, adultSeats: 1, childSeats: 0, isChild: false })).toEqual({
  extraAdults: 1,
  extraChildren: 0,
});
// invité déjà annoncé mais pas encore servi : rien ne bouge
expect(
  extrasAfterAddingSeat({
    extraAdults: 2,
    extraChildren: 0,
    adultSeats: 1,
    childSeats: 0,
    isChild: false,
  })
).toEqual({ extraAdults: 2, extraChildren: 0 });
// place enfant
expect(extrasAfterAddingSeat({ ...none, adultSeats: 1, childSeats: 0, isChild: true })).toEqual({
  extraAdults: 0,
  extraChildren: 1,
});
expect(
  extrasAfterAddingSeat({
    extraAdults: 0,
    extraChildren: 2,
    adultSeats: 1,
    childSeats: 1,
    isChild: true,
  })
).toEqual({ extraAdults: 0, extraChildren: 2 });

// mayRemoveSeat
expect(mayRemoveSeat(2)).toBe(true);
expect(mayRemoveSeat(1)).toBe(false);

// adminPriceSchema
const ok = adminPriceSchema.safeParse({
  shortId: "HwP5zZrR",
  pricingMode: "unique",
  uniquePriceEuros: "59",
});
expect(ok.success && ok.data).toMatchObject({ pricingMode: "unique", uniquePriceCents: 5900 });
expect(
  adminPriceSchema.safeParse({ shortId: "HwP5zZrR", pricingMode: "unique", uniquePriceEuros: "0" })
    .success
).toBe(true);
expect(
  adminPriceSchema.safeParse({
    shortId: "HwP5zZrR",
    pricingMode: "unique",
    uniquePriceEuros: "19.99",
  })
).toMatchObject({ success: true, data: { uniquePriceCents: 1999 } });
for (const bad of ["", "abc", "-1", "10000.01"]) {
  expect(
    adminPriceSchema.safeParse({
      shortId: "HwP5zZrR",
      pricingMode: "unique",
      uniquePriceEuros: bad,
    }).success
  ).toBe(false);
}
const cat = adminPriceSchema.safeParse({
  shortId: "HwP5zZrR",
  pricingMode: "category",
  adultPriceEuros: "45",
  childPriceEuros: "20",
});
expect(cat.success && cat.data).toMatchObject({ adultPriceCents: 4500, childPriceCents: 2000 });
expect(adminPriceSchema.safeParse({ shortId: "HwP5zZrR", pricingMode: "nominal" }).success).toBe(
  false
);
```

Dans `compute-debt-rows.test.ts`, ajouter : deux places offertes à deux débiteurs, on retire l'une des deux allocations de l'entrée → il reste exactement une dette `gifted` à 0 €, pour l'autre débiteur.

- [ ] **Step 2:** `npx vitest run src/features/sortie/lib/admin-purchase-corrections.test.ts` → FAIL (module introuvable).
- [ ] **Step 3:** Implémenter le module (réutiliser `shortIdSchema` de `actions/schemas.ts`).
- [ ] **Step 4:** Même commande + `compute-debt-rows.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(sortie): règles des corrections d'achat admin`.

### Task 2: Modifier le prix depuis l'admin

**Files:**

- Modify: `src/features/sortie/lib/admin-audit-actions.ts` (ajouter `PURCHASE_ADMIN_PRICE_UPDATED`)
- Modify: `src/features/sortie/actions/admin-debt-actions.ts`
- Create: `src/features/sortie/components/admin/admin-purchase-price-form.tsx`
- Modify: `src/app/(sortie)/sortie/admin/dettes/[shortId]/page.tsx`

**Interfaces:**

- Consumes: `adminPriceSchema`, `NOMINAL_MODE_MESSAGE` (Task 1).
- Produces: `adminUpdatePurchasePriceAction(_prev: FormActionState, formData: FormData): Promise<FormActionState>` ; `revalidateForOuting` revalide aussi `/${canonical}` (page publique).

- [ ] **Step 1:** Action. Ordre : `assertSortieAdmin` → parse (`formDataToObject`) → sortie par `shortId` → achat ; si `purchase.pricingMode === "nominal"` → `NOMINAL_MODE_MESSAGE` ; si le mode du formulaire ≠ mode de l'achat → « Le mode de tarif a changé. Recharge la page. ». Transaction : `SELECT … FOR UPDATE` sur la ligne `purchases`, `UPDATE` des colonnes de prix du mode, `recomputeDebtsForPurchase(tx, { ...purchase, <nouveaux prix> })` (piège documenté dans `editPurchaseAction` : passer l'objet porteur des NOUVEAUX prix), audit `{ purchaseId, before, after }` avec `actorUserId: session.user.id`. `DebtLockError` → `{ message: e.message }`. Puis `revalidateForOuting`.
- [ ] **Step 2:** Formulaire client `AdminPurchasePriceForm({ shortId, pricingMode, uniquePriceCents, adultPriceCents, childPriceCents })` : `useActionState`, champs `type="number" step="0.01" min="0" inputMode="decimal"` pré-remplis en euros, `pricingMode` en champ caché, bouton « Modifier le prix », message d'erreur sous le formulaire. Mode `nominal` : afficher la phrase `NOMINAL_MODE_MESSAGE` à la place du formulaire.
- [ ] **Step 3:** Page : rendre le formulaire dans la section « payeur », sous `SwapPurchaserForm`.
- [ ] **Step 4:** Vérification de fin de tâche (Global Constraints).
- [ ] **Step 5:** Commit `feat(sortie): l'admin peut modifier le prix d'un achat`.

### Task 3: Ajouter et retirer une place depuis l'admin

**Files:**

- Modify: `src/features/sortie/lib/admin-audit-actions.ts` (ajouter `ALLOCATION_ADMIN_ADDED`, `ALLOCATION_ADMIN_REMOVED`)
- Modify: `src/features/sortie/actions/admin-debt-actions.ts`
- Modify: `src/features/sortie/queries/admin-debt-queries.ts` (`AdminParticipantRef.canReceiveSeat: boolean` via `mayReceiveSeat`)
- Create: `src/features/sortie/components/admin/admin-allocation-add-form.tsx`
- Create: `src/features/sortie/components/admin/admin-allocation-remove-form.tsx`
- Modify: `src/app/(sortie)/sortie/admin/dettes/[shortId]/page.tsx`

**Interfaces:**

- Consumes: `mayReceiveSeat`, `extrasAfterAddingSeat`, `mayRemoveSeat`, `NOMINAL_MODE_MESSAGE` (Task 1) ; `revalidateForOuting` élargi (Task 2) ; `loadAllocationContext` (existant).
- Produces: `adminAddAllocationAction` (champs `shortId`, `participantId` uuid, `isChild` case à cocher) et `adminRemoveAllocationAction` (champ `allocationId` uuid), même signature `(_prev, formData) => Promise<FormActionState>`.

- [ ] **Step 1:** `adminAddAllocationAction`. Hors transaction : garde admin, parse, sortie, achat, refus `nominal`, participant chargé (`outingId`, `response`, `extraAdults`, `extraChildren`) et `mayReceiveSeat` sinon « Ce participant doit être confirmé sur cette sortie. ». Transaction : verrou `FOR UPDATE` sur `purchases` ; relire les allocations de l'achat ; si leur nombre ≥ `MAX_PLACES_PER_OUTING` → annuler avec « Plafond de places atteint. » ; insérer l'allocation (`nominalPriceCents: null`) ; `extrasAfterAddingSeat` avec les places du participant comptées avant l'ajout, `UPDATE participants` seulement si les invités changent ; `totalPlaces` = nombre réel d'allocations ; `recomputeDebtsForPurchase(tx, purchase)` ; audit `{ purchaseId, allocationId, participantId, isChild, extrasBefore, extrasAfter }`.
- [ ] **Step 2:** `adminRemoveAllocationAction`. `loadAllocationContext(allocationId)` sinon « Place introuvable. ». Transaction : verrou `FOR UPDATE` sur `purchases` ; relire le nombre d'allocations, `mayRemoveSeat` sinon annuler avec « Impossible de retirer la dernière place d'un achat. » ; `DELETE` par id ; si aucune ligne supprimée (double-clic) → sortir sans rien écrire ; `totalPlaces` recalé ; `recomputeDebtsForPurchase` ; audit `{ purchaseId, allocationId, participantId, isChild, nominalPriceCents, giftedAt }`. Les invités du participant ne sont pas modifiés.
- [ ] **Step 3:** Formulaires. `AdminAllocationRemoveForm({ allocationId, participantName })` : bouton « Retirer » (icône `X` de lucide + texte), `window.confirm("Retirer la place de <nom> ? Les dettes seront recalculées.")` comme `SwapPurchaserForm`. `AdminAllocationAddForm({ shortId, candidates: { participantId, name }[] })` : `<select>` étiqueté « Ajouter une place à », case « enfant », bouton « Ajouter » ; si `candidates` est vide : « Aucun participant confirmé. ».
- [ ] **Step 4:** Page : « Retirer » sur chaque ligne de place (à côté de « Offrir »), formulaire d'ajout sous la liste (masqué en mode `nominal`, remplacé par `NOMINAL_MODE_MESSAGE`), candidats = `participants.filter((p) => p.canReceiveSeat)`.
- [ ] **Step 5:** Vérification de fin de tâche, puis relecture ciblée des points 1 à 3 de Review Focus dans le code écrit.
- [ ] **Step 6:** Commit `feat(sortie): l'admin peut ajouter et retirer des places d'un achat`.

### Clôture

- Sous-agent simplification sur la branche (code mort, abstractions prématurées, gestion d'erreur défensive inutile), appliquer ce qui tient.
- PR vers `main`, à la suite de la #237. Supprimer `scripts/db/fix-boyscope-purchase.ts` dans cette PR : le script est déjà exécuté et l'admin couvre désormais le besoin.
