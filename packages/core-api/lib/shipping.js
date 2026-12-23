// Costo de envío de un pedido del storefront, según StoreConfig.shipping (lo
// configura el admin en la pestaña "Ventas y pagos"):
//   - enabled: false → los productos no cobran envío.
//   - enabled: true  → se cobra `cost`, salvo que el subtotal de productos
//     (ya con descuentos) llegue a `freeFrom`; sin `freeFrom` nunca es gratis.
//   - coverage (opcional, apagado por default): entrega solo dentro de
//     `maxRadiusKm` alrededor de `origin` (la bodega), medido en línea recta.
//     Con cobertura el pedido a domicilio necesita la ubicación del cliente
//     (lat/lng de la dirección) y las tarifas por distancia (`tiers`, de menor
//     a mayor `upToKm`) reemplazan a `cost`: se cobra la primera tarifa que
//     alcance la distancia; más lejos que la última (pero dentro del radio),
//     `cost`.
//   - Recargo por pieza (Product.shippingSurcharge × cantidad): se suma al
//     envío a domicilio cuando la tienda cobra envío, aunque el pedido llegue
//     a `freeFrom` o traiga un cupón de envío gratis (es justo para los
//     productos que no dejan utilidad con el envío normal).
// Recoger en punto de venta (deliveryMethod "pickup") nunca paga envío ni
// necesita ubicación. Sin StoreConfig (config null) no se cobra envío. Lo usa
// POST /api/orders/public; el storefront lee lo mismo de
// GET /api/store-config/public (sin el origen, que es privado) y pide la
// distancia a GET /api/orders/public/shipping-quote.
const { hasPoint, haversineKm } = require("./geo");

const MAX_TIERS = 10;
const MAX_RADIUS_KM = 500;

const roundMoney = (n) => Math.round(n * 100) / 100;
const roundKm = (n) => Math.round(n * 10) / 10;

const coverageOf = (shipping) => {
  const coverage = shipping?.coverage;
  if (!coverage?.enabled || !hasPoint(coverage.origin) || !(Number(coverage.maxRadiusKm) > 0)) return null;
  const tiers = (coverage.tiers || [])
    .map((t) => ({ upToKm: Number(t.upToKm), cost: Number(t.cost) }))
    .filter((t) => t.upToKm > 0 && t.cost >= 0)
    .sort((a, b) => a.upToKm - b.upToKm);
  return {
    origin: { lat: coverage.origin.lat, lng: coverage.origin.lng },
    maxRadiusKm: Number(coverage.maxRadiusKm),
    tiers,
  };
};

const shippingSettingsOf = (config) => {
  const shipping = config?.shipping || {};
  const cost = Number(shipping.cost);
  const freeFrom = Number(shipping.freeFrom);
  const coverage = coverageOf(shipping);
  return {
    enabled: Boolean(shipping.enabled) && (cost > 0 || Boolean(coverage?.tiers.length)),
    cost: cost > 0 ? cost : 0,
    freeFrom: freeFrom > 0 ? freeFrom : null,
    coverage,
  };
};

// Distancia y tarifa base de una entrega a domicilio. Sin cobertura no hay
// distancia y la tarifa es `cost`. Con cobertura: { error } si falta la
// ubicación o queda fuera del radio.
const quoteDelivery = (settings, point) => {
  const { coverage } = settings;
  if (!coverage) return { distanceKm: null, baseCost: settings.cost };
  if (!hasPoint(point)) {
    return {
      error: {
        status: 400,
        code: "LOCATION_REQUIRED",
        message: "Marca tu ubicación en el mapa para saber si llegamos a tu dirección.",
      },
    };
  }
  const distanceKm = roundKm(haversineKm(coverage.origin, point));
  if (distanceKm > coverage.maxRadiusKm) {
    return {
      distanceKm,
      error: {
        status: 400,
        code: "OUT_OF_COVERAGE",
        message: `Tu dirección está a ${distanceKm} km y entregamos hasta ${coverage.maxRadiusKm} km. Cambia la dirección o elige recoger tu pedido.`,
      },
    };
  }
  const tier = coverage.tiers.find((t) => distanceKm <= t.upToKm);
  return { distanceKm, baseCost: tier ? tier.cost : settings.cost };
};

// `options.baseCost`: la tarifa de quoteDelivery (default `cost`).
// `options.surcharge`: suma de los recargos por pieza del pedido.
// `options.freeShipping`: cupón de envío gratis (quita la tarifa, no el recargo).
const computeShippingCost = (settings, subtotal, deliveryMethod, options = {}) => {
  if (deliveryMethod === "pickup" || !settings.enabled) return 0;
  const base = options.baseCost ?? settings.cost;
  const waived = Boolean(options.freeShipping) || Boolean(settings.freeFrom && subtotal >= settings.freeFrom);
  const surcharge = Number(options.surcharge) > 0 ? Number(options.surcharge) : 0;
  return roundMoney((waived ? 0 : base) + surcharge);
};

module.exports = { shippingSettingsOf, quoteDelivery, computeShippingCost, MAX_TIERS, MAX_RADIUS_KM };
