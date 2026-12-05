import { describe, expect, it } from "vitest";
import {
  adminPriceSchema,
  extrasAfterAddingSeat,
  extrasAfterRemovingSeat,
} from "./admin-purchase-corrections";

const none = { extraAdults: 0, extraChildren: 0 };

describe("extrasAfterAddingSeat", () => {
  it("la première place d'une personne est la sienne, pas un invité", () => {
    expect(extrasAfterAddingSeat({ ...none, adultSeatsBefore: 0 })).toEqual(none);
  });

  it("chaque place suivante ajoute un invité", () => {
    expect(extrasAfterAddingSeat({ ...none, adultSeatsBefore: 1 })).toEqual({
      extraAdults: 1,
      extraChildren: 0,
    });
  });

  it("ne recompte pas un invité déjà annoncé", () => {
    expect(
      extrasAfterAddingSeat({ extraAdults: 2, extraChildren: 1, adultSeatsBefore: 1 })
    ).toEqual({ extraAdults: 2, extraChildren: 1 });
  });
});

describe("extrasAfterRemovingSeat", () => {
  it("retirer une place en plus retire un invité", () => {
    expect(
      extrasAfterRemovingSeat({
        extraAdults: 2,
        extraChildren: 0,
        adultSeatsBefore: 3,
        childSeatsBefore: 0,
        isChild: false,
      })
    ).toEqual({ extraAdults: 1, extraChildren: 0 });
  });

  it("retirer l'unique place d'une personne ne change rien, elle vient toujours", () => {
    expect(
      extrasAfterRemovingSeat({ ...none, adultSeatsBefore: 1, childSeatsBefore: 0, isChild: false })
    ).toEqual(none);
  });

  it("ne retire pas d'invité si un annoncé n'était pas servi", () => {
    expect(
      extrasAfterRemovingSeat({
        extraAdults: 2,
        extraChildren: 0,
        adultSeatsBefore: 2,
        childSeatsBefore: 0,
        isChild: false,
      })
    ).toEqual({ extraAdults: 2, extraChildren: 0 });
  });

  it("retirer une place enfant retire un enfant", () => {
    expect(
      extrasAfterRemovingSeat({
        extraAdults: 0,
        extraChildren: 1,
        adultSeatsBefore: 1,
        childSeatsBefore: 1,
        isChild: true,
      })
    ).toEqual(none);
  });

  it("revient au départ même si la personne avait déjà une place en plus sans invité (cession)", () => {
    // B received A's seat by cession: 2 seats, 0 guest announced.
    const added = extrasAfterAddingSeat({ ...none, adultSeatsBefore: 2 });
    expect(added).toEqual({ extraAdults: 1, extraChildren: 0 });
    expect(
      extrasAfterRemovingSeat({
        ...added,
        adultSeatsBefore: 3,
        childSeatsBefore: 0,
        isChild: false,
      })
    ).toEqual(none);
  });

  it("un ajout suivi d'un retrait revient au départ (pas d'invité fantôme)", () => {
    const added = extrasAfterAddingSeat({ ...none, adultSeatsBefore: 1 });
    expect(
      extrasAfterRemovingSeat({
        ...added,
        adultSeatsBefore: 2,
        childSeatsBefore: 0,
        isChild: false,
      })
    ).toEqual(none);
  });
});

describe("adminPriceSchema", () => {
  const parse = (priceEuros: string) =>
    adminPriceSchema.safeParse({ shortId: "HwP5zZrR", priceEuros });

  it("convertit des euros en centimes", () => {
    expect(parse("59")).toMatchObject({ success: true, data: { priceCents: 5900 } });
    expect(parse("19.99")).toMatchObject({ success: true, data: { priceCents: 1999 } });
  });

  it("accepte 0 (places gratuites) et le plafond de 10 000 €", () => {
    expect(parse("0")).toMatchObject({ success: true, data: { priceCents: 0 } });
    expect(parse("10000")).toMatchObject({ success: true, data: { priceCents: 1000000 } });
  });

  it("refuse un prix vide, non numérique, négatif ou au-delà du plafond", () => {
    for (const bad of ["", "abc", "-1", "10000.01"]) {
      expect(parse(bad).success).toBe(false);
    }
  });
});
