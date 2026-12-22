// Espejo de packages/core-api/lib/pricing.js para mostrar el cálculo en vivo
// (el backend recalcula y manda siempre). Si cambias una fórmula allá,
// cámbiala aquí.

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const cents = (n) => Math.round(Number(n || 0) * 100);

// Reparte los gastos del viaje POR VALOR entre los renglones con producto.
// items: [{ product, quantity, unitCost }]; expenses: [{ amount }].
export const computeLandedCosts = (items = [], expenses = []) => {
  const rows = items.map((i) => ({ ...i, subtotal: round2(Number(i.quantity || 0) * Number(i.unitCost || 0)) }));
  const expensesCents = expenses.reduce((s, e) => s + cents(e?.amount), 0);
  const absorbing = rows.map((item, index) => ({ item, index })).filter(({ item }) => item.product && item.subtotal > 0);
  const absorbingCents = absorbing.reduce((s, { item }) => s + cents(item.subtotal), 0);
  const shares = new Map();
  if (expensesCents > 0 && absorbingCents > 0) {
    let assigned = 0;
    absorbing.forEach(({ item, index }, position) => {
      const share = position === absorbing.length - 1 ? expensesCents - assigned : Math.round((expensesCents * cents(item.subtotal)) / absorbingCents);
      assigned += share;
      shares.set(index, share);
    });
  }
  const out = rows.map((item, index) => {
    const shareCents = shares.get(index) || 0;
    const quantity = Number(item.quantity) || 0;
    return {
      ...item,
      expenseShare: round2(shareCents / 100),
      landedUnitCost: item.product && quantity > 0 ? round2(Number(item.unitCost || 0) + shareCents / 100 / quantity) : null,
    };
  });
  const itemsSubtotal = round2(rows.reduce((s, i) => s + i.subtotal, 0));
  const expensesTotal = round2(expensesCents / 100);
  return { items: out, itemsSubtotal, expensesTotal, total: round2(itemsSubtotal + expensesTotal) };
};

// Ganancia sobre costo en % (1 decimal) o null.
export const markupPercent = (price, cost) => {
  if (!(Number(cost) > 0) || price === "" || price === null || price === undefined || !Number.isFinite(Number(price))) return null;
  return Math.round(((Number(price) - Number(cost)) / Number(cost)) * 1000) / 10;
};

// Debajo de esto se avisa (regla "utilidad mayor al 10%" del proceso de alta).
export const LOW_MARKUP = 10;

export const formatPercent = (value) => (value === null || value === undefined ? "—" : `${value.toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`);

export const ROUNDING_LABELS = {
  none: "Sin redondeo (centavos)",
  1: "Al peso siguiente ($119.60 → $120)",
  5: "A múltiplos de $5 ($116 → $120)",
  10: "A múltiplos de $10 ($121 → $130)",
  "0.90": "Terminación .90 ($119.20 → $119.90)",
};

export const MARGIN_SOURCE_LABELS = { product: "del producto", category: "de la categoría", store: "general" };
