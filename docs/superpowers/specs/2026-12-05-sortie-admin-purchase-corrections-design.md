# Sortie — corriger un achat depuis l'admin

Date : 2026-12-05 · Statut : conception validée par l'owner en chat (« oui »), ajustée après revue sécurité et avocat du diable · Périmètre : app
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

1. **Modifier le prix** de l'achat.
2. **Ajouter une place** à un participant confirmé de la sortie.
3. **Retirer une place**.

Après chaque correction, les dettes sont re-dérivées par `recomputeDebtsForPurchase` (source de
vérité unique, gère les places offertes) et une ligne est écrite au journal d'audit, avec les
dettes avant et après.

## 3. Non-objectifs

- Créer une sortie « pour le compte d'un ami » ou déclarer dès l'achat qu'un autre a payé.
- Modes de tarif `category` (adulte/enfant) et `nominal` (prix par place) pour le prix et l'ajout :
  la page l'indique. Seul le mode `unique`, le cas courant, est géré. Le retrait fonctionne dans
  tous les modes. Un cas `category` à corriger resterait un script ; on étendra si ça arrive.
- Changer le mode de tarif. Ajouter ou retirer un participant (existe déjà : `/admin/assign`).
- Toucher aux chemins utilisateur (`editPurchaseAction`, cession, offre, `recomputeDebtsForPurchase`).
- Prévenir les participants par e-mail (une phrase sur la page rappelle de le faire soi-même).

## 4. Anti-objectifs

- **Effacer un paiement** : toute correction est refusée si une dette de la sortie est
  `declared_paid` ou `confirmed` (`DebtLockError`, verrou `FOR UPDATE` existant).
- **Écrire aux participants à l'insu de l'owner** : une correction admin n'envoie aucun e-mail.
- **Dé-offrir silencieusement** une place : tout recalcul passe par `recomputeDebtsForPurchase`.
- **Doubler une dette par un double envoi** : l'ajout porte le nombre de places vu par la page ; le
  serveur refuse s'il a changé.
- **Laisser un invité fantôme** au compteur public après un ajout suivi d'un retrait.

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

**Module pur testé** (`src/features/sortie/lib/admin-purchase-corrections.ts`) :

- `adminPriceSchema` : prix en euros → centimes, 0 accepté, plafond 10 000 € (attrape « 5900 »
  saisi pour « 59 »), vide ou non numérique refusé.
- `extrasAfterAddingSeat` / `extrasAfterRemovingSeat` : **les invités suivent les places au-delà de
  la première.** La 1re place d'une personne est la sienne ; chaque place suivante ajoute un invité
  (sans recompter un invité déjà annoncé). Retirer une place en plus retire un invité, seulement si
  tous ses annoncés étaient servis. Retirer l'unique place d'une personne ne change rien : elle
  vient toujours (elle a pu prendre sa place elle-même). Plafond : 10 invités par personne, comme
  les formulaires.

**Actions** (`admin-debt-actions.ts`, toutes derrière `assertSortieAdmin` : rôle, 2FA, step-up) :
`adminUpdatePurchasePriceAction`, `adminAddAllocationAction`, `adminRemoveAllocationAction`.

Dans chaque transaction : verrou `FOR UPDATE` sur la ligne d'achat en premier, et c'est cette
ligne verrouillée qui sert à tout (un prix ou un payeur changé ailleurs entre-temps est pris en
compte) ; mutation ; `totalPlaces` recalé sur le nombre réel de places ;
`recomputeDebtsForPurchase` ; audit (`PURCHASE_ADMIN_PRICE_UPDATED`, `ALLOCATION_ADMIN_ADDED`,
`ALLOCATION_ADMIN_REMOVED`, ajoutés à `ADMIN_AUDIT` pour apparaître dans l'historique de la page).
Puis revalidation de la page admin, de la page dettes et de la page publique.

Pas de refus sur une sortie annulée : les dettes y restent actives et les actions admin voisines
ne filtrent pas non plus.

**Risque accepté** : la cession, l'offre et l'édition de prix côté payeur ne verrouillent pas la
ligne d'achat. Croisées à quelques millisecondes près avec une correction admin sur une sortie sans
aucune dette, deux recalculs pourraient se chevaucher. Défaut déjà présent entre ces chemins,
fenêtre minuscule, un seul admin : non traité ici.

**Page** (`/admin/dettes/[shortId]`), places avant le prix pour ne pas recréer les dettes à chaque
ajout :

```
PAYEUR   Julien                         [Choisir un payeur ▾] [Basculer]
         6 places · mode unique · 59,00 €/place
ALLOCATIONS (6)
  Nicolas                               [Offrir] [Retirer]
  Julien                                [Retirer]
  …
  Ajouter une place à [Choisir… ▾]     [Ajouter]
PRIX     Prix la place (€) [ 59,00 ]    [Modifier le prix]
         Aucun mail n'est envoyé par ces corrections, préviens les personnes concernées.
         Chaque correction recalcule les dettes, y compris un montant ajusté ou une dette
         supprimée à la main.
DETTES   …
```

La liste des places reste à plat (une ligne par place). Le menu d'ajout garde la personne
sélectionnée après l'envoi (trois places de suite pour la même personne = trois clics).

## 7. Laissé au constructeur

Libellés exacts hors ceux fixés par le plan, découpage interne des composants.
