# Sortie — corriger un achat depuis l'admin

Date : 2026-12-05 · Statut : conception validée par l'owner en chat (« oui ») · Périmètre : app
Sortie uniquement, page admin `/admin/dettes/[shortId]`. Conception courte (petit changement).

## 1. Intention

Le 2026-12-05, l'achat de la sortie BOYSCOPE (`HwP5zZrR`) a dû être corrigé par trois opérations
manuelles en script : changer le payeur, ajouter des places, changer le prix. La sortie avait été
créée par l'owner pour le compte d'un ami, l'achat déclaré à 0 € pour 2 places, puis deux
participants ajoutés après coup. Or après la déclaration d'achat :

- « Qui vient ? » est figé (`planParticipants` refuse si `hasPurchase`) : personne ne peut ajouter
  ou retirer une place ;
- seul le payeur peut modifier le prix (`editPurchaseAction`), pas l'admin ;
- l'admin ne pouvait basculer le payeur que vers quelqu'un ayant déjà une place (levé par la
  PR #237, règle `mayBecomePurchaser`).

L'owner veut pouvoir faire ces corrections **lui-même depuis l'admin**, sans script.

## 2. Objectifs

Sur la page admin des dettes d'une sortie, en plus de la bascule du payeur (PR #237) :

1. **Modifier le prix** de l'achat (modes `unique` et `category`).
2. **Ajouter une place** à un participant confirmé de la sortie (adulte ou enfant).
3. **Retirer une place**.

Après chaque correction, les dettes sont re-dérivées par `recomputeDebtsForPurchase` (source de
vérité unique, gère les places offertes) et une ligne est écrite au journal d'audit.

## 3. Non-objectifs

- Créer une sortie « pour le compte d'un ami » ou déclarer dès l'achat qu'un autre a payé.
- Mode `nominal` (prix par place) pour le prix et l'ajout : la page l'indique, la correction passe
  par le payeur (`/achat/modifier`). Le retrait fonctionne dans tous les modes.
- Changer le mode de tarif. Ajouter ou retirer un participant (existe déjà : `/admin/assign`).
- Refactorer `editPurchaseAction` (chemin payeur) : on ne le touche pas.

## 4. Anti-objectifs

- **Effacer un paiement** : toute correction est refusée si une dette de la sortie est
  `declared_paid` ou `confirmed` (`DebtLockError`, verrou `FOR UPDATE` existant).
- **Écrire aux participants à l'insu de l'owner** : une correction admin n'envoie aucun e-mail.
- **Dé-offrir silencieusement** une place : tout recalcul passe par `recomputeDebtsForPurchase`.

## 5. Approches

- **A — compléter la page admin existante (retenue).** Trois actions serveur dans
  `admin-debt-actions.ts`, calquées sur `applyAdminAllocationGift` (garde admin + 2FA, transaction,
  recalcul, audit, revalidation), et trois petits formulaires sur la page. Réutilise tout
  l'existant, ne touche à aucun chemin utilisateur.
- **B — « remettre l'achat à zéro »** pour que l'organisateur le redéclare dans l'app. Écarté :
  destructif, dépend d'une action de l'organisateur, et renvoie les e-mails d'achat.
- **C — rouvrir « Qui vient ? » après l'achat** pour l'organisateur. Écarté : change un chemin
  utilisateur sensible (qui doit quoi à qui) pour un besoin d'admin.

## 6. Conception

**Règles pures** (`src/features/sortie/lib/admin-purchase-corrections.ts`, testées) :

- `mayReceiveSeat` : le bénéficiaire appartient à la sortie et a répondu `yes`.
- `extrasAfterAddingSeat` : le nombre de personnes annoncé par un participant
  (`1 + extraAdults + extraChildren`) ne doit jamais être inférieur à ses places. Si l'ajout fait
  dépasser, on augmente `extraAdults` (ou `extraChildren` pour une place enfant) d'autant. Ainsi la
  page publique compte bien les invités. Le **retrait** ne touche pas aux invités : retirer une
  place de l'achat ne veut pas dire que la personne ne vient plus (elle a pu prendre sa place
  elle-même).
- `mayRemoveSeat` : on ne retire pas la dernière place d'un achat.

**Actions** (`admin-debt-actions.ts`, toutes derrière `assertSortieAdmin`) :

- `adminUpdatePurchasePriceAction` — prix en euros (0 accepté, plafond identique à l'achat :
  10 000 €), refuse le mode `nominal`.
- `adminAddAllocationAction` — participant + adulte/enfant ; refuse le mode `nominal` ; plafond
  `MAX_PLACES_PER_OUTING` (100).
- `adminRemoveAllocationAction` — par identifiant de place.

Dans chaque transaction : verrou sur la ligne d'achat (`FOR UPDATE`, évite le double-clic),
mutation, `totalPlaces` recalé sur le nombre réel de places, `recomputeDebtsForPurchase`, audit
(`PURCHASE_ADMIN_PRICE_UPDATED`, `ALLOCATION_ADMIN_ADDED`, `ALLOCATION_ADMIN_REMOVED`, ajoutés à
`ADMIN_AUDIT` pour apparaître dans l'historique de la page). Puis revalidation de la page admin,
de la page dettes et de la page publique de la sortie.

**Page** (`/admin/dettes/[shortId]`) :

```
PAYEUR   Julien                         [Choisir un payeur ▾] [Basculer]
         6 places · mode unique · 59,00 €/place
         Prix la place [ 59,00 ] €      [Modifier le prix]
ALLOCATIONS (6)
  Nicolas                               [Offrir] [Retirer]
  Julien                                [Retirer]
  …
  Ajouter une place à [participant ▾]  ☐ enfant   [Ajouter]
DETTES   (recalculées après chaque correction)
```

La liste des places reste à plat (une ligne par place), comme aujourd'hui.

## 7. Laissé au constructeur

Libellés exacts, découpage des composants de formulaire, forme des tests.
