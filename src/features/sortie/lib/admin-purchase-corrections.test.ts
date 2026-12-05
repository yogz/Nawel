import { describe, expect, it } from "vitest";
import { adminPriceSchema } from "./admin-purchase-corrections";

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
