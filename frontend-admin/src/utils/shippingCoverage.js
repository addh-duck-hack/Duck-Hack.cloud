// Cobertura por distancia del envío (packages/core-api/lib/shipping.js):
// conversión entre StoreConfig.shipping.coverage y el formulario de
// StoreConfigPayments, y el resumen de tarifas que se muestra debajo de la
// tabla. El servidor vuelve a validar todo (orden, radio, renglones vacíos).
export const MAX_TIERS = 10;

export const emptyTier = () => ({ upToKm: "", cost: "" });

const str = (value) => (value === null || value === undefined ? "" : String(value));

export const coverageToForm = (coverage) => ({
  enabled: Boolean(coverage?.enabled),
  lat: str(coverage?.origin?.lat),
  lng: str(coverage?.origin?.lng),
  maxRadiusKm: str(coverage?.maxRadiusKm),
  tiers: (coverage?.tiers || []).map((t) => ({ upToKm: str(t.upToKm), cost: str(t.cost) })),
});

const numOrNull = (value) => (value === "" || value === null || value === undefined ? null : Number(value));

export const coverageToPayload = (form) => ({
  enabled: form.enabled,
  origin: { lat: numOrNull(form.lat), lng: numOrNull(form.lng) },
  maxRadiusKm: numOrNull(form.maxRadiusKm),
  tiers: form.tiers.map((t) => ({ upToKm: numOrNull(t.upToKm), cost: numOrNull(t.cost) })),
});

const isNum = (value) => value !== "" && value !== null && value !== undefined && Number.isFinite(Number(value));

// Tramos que verá el cliente: [{ fromKm, toKm, cost }], de la bodega al radio.
// Las tarifas válidas van de menor a mayor; de la última al radio aplica
// `cost` (el costo de envío normal) — `cost: null` si no hay. Tarifas más
// allá del radio se descartan (el servidor las rechaza al guardar).
export const describeTiers = ({ tiers, cost, maxRadiusKm }) => {
  const radius = isNum(maxRadiusKm) ? Number(maxRadiusKm) : null;
  if (!radius || radius <= 0) return [];
  const valid = tiers
    .filter((t) => isNum(t.upToKm) && isNum(t.cost) && Number(t.upToKm) > 0 && Number(t.upToKm) <= radius)
    .map((t) => ({ upToKm: Number(t.upToKm), cost: Number(t.cost) }))
    .sort((a, b) => a.upToKm - b.upToKm);
  const segments = [];
  let from = 0;
  for (const tier of valid) {
    if (tier.upToKm <= from) continue;
    segments.push({ fromKm: from, toKm: tier.upToKm, cost: tier.cost });
    from = tier.upToKm;
  }
  if (from < radius) {
    segments.push({ fromKm: from, toKm: radius, cost: isNum(cost) && Number(cost) > 0 ? Number(cost) : null });
  }
  return segments;
};
