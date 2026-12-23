// Coordenadas: validación de lat/lng y distancia en línea recta (haversine).
// Lo usan la cobertura de envío (lib/shipping.js), la dirección del pedido
// (modules/orders.js) y la libreta de direcciones (modules/auth.js).
const { asFiniteNumber } = require("./moduleHelpers");

const EARTH_RADIUS_KM = 6371;

const isBlank = (value) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");

// Un par lat/lng opcional: los dos vacíos = sin ubicación ({ value: null });
// uno sin el otro o fuera de rango = { error }. Se redondea a 6 decimales
// (~10 cm), más que suficiente para una entrega.
const parseLatLng = (lat, lng, label = "La ubicación") => {
  if (isBlank(lat) && isBlank(lng)) return { value: null };
  const numeric = (v) => (!isBlank(v) && (typeof v === "number" || typeof v === "string") ? asFiniteNumber(v) : null);
  const latNum = numeric(lat);
  const lngNum = numeric(lng);
  if (latNum === null || lngNum === null) {
    return { error: `${label} necesita latitud y longitud numéricas.` };
  }
  if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) {
    return { error: `${label} tiene una latitud o longitud fuera de rango.` };
  }
  const round6 = (n) => Math.round(n * 1e6) / 1e6;
  return { value: { lat: round6(latNum), lng: round6(lngNum) } };
};

const hasPoint = (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng);

// Distancia en km entre dos puntos { lat, lng } sobre la superficie de la
// Tierra (en línea recta, no por calles).
const haversineKm = (a, b) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

module.exports = { parseLatLng, hasPoint, haversineKm };
