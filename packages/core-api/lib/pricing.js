// Costo real y precio sugerido (Fase 2 de Costkito, ver Obsidian).
//
// Una compra a proveedor puede traer gastos del viaje (`tripExpenses`:
// gasolina, casetas…). Esos gastos se reparten POR VALOR entre los renglones
// con producto (los insumos sin producto no absorben gastos): cada renglón
// carga la parte proporcional a su subtotal. Así el costo real por pieza es
//   costoReal = costoUnitario + (gastos del renglón / cantidad)
// Ej.: 50 piezas × $100 + $750 de gastos → $115 por pieza.
//
// Precio sugerido = costoReal × (1 + ganancia%), redondeado HACIA ARRIBA
// según `rounding`. La ganancia (markup) siempre es sobre el costo, no sobre
// el precio: 15% sobre $115 = $132.25. El % sale en cascada:
//   Product.targetMargin → Category.targetMargin → StoreConfig.pricing.defaultMargin
//
// Funciones puras, sin Mongo: el admin replica exactamente lo mismo en
// frontend-admin/src/utils/pricing.js para mostrar el cálculo en vivo — si
// cambias una fórmula aquí, cámbiala allá.

const ROUNDING_MODES = ["none", "1", "5", "10", "0.90"];

// Campos internos de costo del producto (modules/products.js): solo los ve el
// staff. lib/purchaseLimits.js#filterInStock los quita de todo lo público
// (catálogo, carrito, favoritos, home de la app).
const PRIVATE_PRODUCT_FIELDS = ["cost", "previousCost", "costUpdatedAt", "targetMargin", "referencePrices"];
const stripPrivateProductFields = (product) => {
  const out = { ...product };
  for (const key of PRIVATE_PRODUCT_FIELDS) delete out[key];
  return out;
};
const MAX_MARGIN = 1000; // %

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const cents = (n) => Math.round(Number(n || 0) * 100);

// items: [{ product, quantity, unitCost, subtotal }]; expenses: [{ amount }].
// Devuelve una copia de items con `expenseShare` (gastos asignados al
// renglón, en pesos) y `landedUnitCost` (costo real por pieza), más los
// totales. El reparto se hace en centavos y el último renglón con producto
// absorbe la diferencia de redondeo, así la suma de `expenseShare` es
// exactamente el total de gastos. Sin renglones con producto (o con subtotal
// 0) nadie absorbe: los gastos solo suman al total de la compra.
const computeLandedCosts = (items = [], expenses = []) => {
  const expensesCents = (expenses || []).reduce((s, e) => s + cents(e?.amount), 0);
  const itemsSubtotal = round2((items || []).reduce((s, i) => s + Number(i?.subtotal || 0), 0));
  const absorbing = (items || []).map((item, index) => ({ item, index })).filter(({ item }) => item?.product && Number(item.subtotal) > 0);
  const absorbingCents = absorbing.reduce((s, { item }) => s + cents(item.subtotal), 0);

  const shares = new Map();
  if (expensesCents > 0 && absorbingCents > 0) {
    let assigned = 0;
    absorbing.forEach(({ item, index }, position) => {
      const isLast = position === absorbing.length - 1;
      const share = isLast ? expensesCents - assigned : Math.round((expensesCents * cents(item.subtotal)) / absorbingCents);
      assigned += share;
      shares.set(index, share);
    });
  }

  const out = (items || []).map((item, index) => {
    const shareCents = shares.get(index) || 0;
    const quantity = Number(item?.quantity) || 0;
    const unitCost = Number(item?.unitCost) || 0;
    const landedUnitCost = item?.product && quantity > 0 ? round2(unitCost + shareCents / 100 / quantity) : null;
    return { ...item, expenseShare: round2(shareCents / 100), landedUnitCost };
  });
  const expensesTotal = round2(expensesCents / 100);
  return { items: out, itemsSubtotal, expensesTotal, total: round2(itemsSubtotal + expensesTotal) };
};

// Redondea un precio hacia arriba. `0.90` = el siguiente precio terminado en
// .90 (119.20 → 119.90; 119.95 → 120.90). Sin modo válido = a centavos.
const roundUpPrice = (value, rounding = "none") => {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) return 0;
  const c = Math.round(v * 100 * 1000) / 1000; // evita 119.6000000001
  switch (String(rounding)) {
    case "1":
    case "5":
    case "10": {
      const step = Number(rounding) * 100;
      return Math.ceil(c / step) * step / 100;
    }
    case "0.90": {
      const base = Math.floor(c / 100) * 100 + 90;
      return (base >= c ? base : base + 100) / 100;
    }
    default:
      return Math.ceil(c) / 100;
  }
};

// Primer % definido (no null/undefined) de la cascada; null si ninguno.
const resolveTargetMargin = (...candidates) => {
  for (const value of candidates) {
    if (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
};

// Precio sugerido o null si falta el costo o el %.
const suggestPrice = (cost, marginPercent, rounding = "none") => {
  if (!(Number(cost) > 0) || marginPercent === null || marginPercent === undefined) return null;
  return roundUpPrice(Number(cost) * (1 + Number(marginPercent) / 100), rounding);
};

// Ganancia sobre costo en % (1 decimal) o null si falta el costo.
const markupPercent = (price, cost) => {
  if (!(Number(cost) > 0) || !Number.isFinite(Number(price))) return null;
  return Math.round(((Number(price) - Number(cost)) / Number(cost)) * 1000) / 10;
};

// % de ganancia del payload: null/"" = sin valor; número de 0 a MAX_MARGIN.
const parseMargin = (value, label = "El % de ganancia") => {
  if (value === undefined) return { skip: true };
  if (value === null || (typeof value === "string" && value.trim() === "")) return { value: null };
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > MAX_MARGIN) return { error: `${label} debe ser un número entre 0 y ${MAX_MARGIN}.` };
  return { value: Math.round(num * 100) / 100 };
};

module.exports = { ROUNDING_MODES, PRIVATE_PRODUCT_FIELDS, stripPrivateProductFields, MAX_MARGIN, computeLandedCosts, roundUpPrice, resolveTargetMargin, suggestPrice, markupPercent, parseMargin };
