import { describe, expect, it } from "vitest";
import { mayBecomePurchaser } from "./swap-purchaser-rules";

describe("mayBecomePurchaser", () => {
  const base = {
    outingId: "outing-1",
    participantOutingId: "outing-1",
    response: "yes" as string | null,
    hasAllocation: false,
  };

  it("accepte un confirmé sans place sur l'achat (il a payé pour les autres)", () => {
    expect(mayBecomePurchaser(base)).toBe(true);
  });

  it("accepte une personne servie par l'achat même si elle n'est plus « oui »", () => {
    expect(mayBecomePurchaser({ ...base, response: "no", hasAllocation: true })).toBe(true);
  });

  it("refuse un participant d'une autre sortie, même confirmé et servi", () => {
    expect(
      mayBecomePurchaser({ ...base, participantOutingId: "outing-2", hasAllocation: true })
    ).toBe(false);
  });

  it("refuse un participant introuvable", () => {
    expect(mayBecomePurchaser({ ...base, participantOutingId: null })).toBe(false);
  });

  it("refuse un non-confirmé sans place", () => {
    expect(mayBecomePurchaser({ ...base, response: "no" })).toBe(false);
    expect(mayBecomePurchaser({ ...base, response: null })).toBe(false);
  });
});
