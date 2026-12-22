import { describe, expect, it } from "vitest";
import { computeLandedCosts, markupPercent } from "./pricing";

// Mismos casos que valida el backend (packages/core-api/lib/pricing.js): si
// alguno falla, el cálculo en vivo del admin ya no coincide con el servidor.
describe("computeLandedCosts", () => {
  it("50 piezas de $100 con $750 de gastos → $115 por pieza", () => {
    const r = computeLandedCosts([{ product: "a", quantity: 50, unitCost: 100 }], [{ amount: 600 }, { amount: 75 }, { amount: 75 }]);
    expect(r.items[0].landedUnitCost).toBe(115);
    expect(r.total).toBe(5750);
  });

  it("reparte por valor y los insumos no absorben", () => {
    const r = computeLandedCosts(
      [
        { product: "a", quantity: 50, unitCost: 100 },
        { product: "b", quantity: 1, unitCost: 1000 },
        { product: "", quantity: 10, unitCost: 3 },
      ],
      [{ amount: 750 }]
    );
    expect(r.items.map((i) => i.landedUnitCost)).toEqual([112.5, 1125, null]);
    expect(r.items[2].expenseShare).toBe(0);
    expect(r.total).toBe(6780);
  });

  it("la suma de los gastos asignados cuadra al centavo", () => {
    const r = computeLandedCosts(
      [1, 2, 3].map((n) => ({ product: String(n), quantity: 3, unitCost: 1 })),
      [{ amount: 100 }]
    );
    expect(r.items.map((i) => i.expenseShare)).toEqual([33.33, 33.33, 33.34]);
  });
});

describe("markupPercent", () => {
  it("ganancia sobre costo", () => {
    expect(markupPercent(120, 115)).toBe(4.3);
    expect(markupPercent(120, null)).toBeNull();
    expect(markupPercent("", 100)).toBeNull();
  });
});
