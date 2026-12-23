// StoreConfig. Copia fiel de backend/models/storeConfig.model.js +
// backend/routes/storeConfig.routes.js (ambos ahora eliminados) — mismo
// modelo (mismo nombre "StoreConfig" → misma colección Mongo `storeconfigs`,
// sin migración de datos), mismos 4 endpoints bajo /api/store-config.
//
// Única diferencia real: GET /public recalculaba métricas en vivo llamando
// directo a AgencyClient/Portainer — ambos deliberadamente fuera de
// core-api (herramienta interna de Duck-Hack, ver README.md). Se generaliza
// a un hook opcional `ctx.resolveLiveMetricSources` (mapa
// `{ [source]: async () => valor }`) que backend/server.js sigue
// alimentando con AgencyClient/Portainer — si una tienda futura no lo
// provee, esas métricas simplemente conservan su último valor guardado en
// vez de romper /public.
const express = require("express");
const mongoose = require("mongoose");
const {
  sanitizeDoc,
  handleMongooseError,
  asTrimmedString,
  asFiniteNumber,
  isValidObjectId,
  getOrCreateModel,
} = require("../lib/moduleHelpers");
const { ROUNDING_MODES, parseMargin } = require("../lib/pricing");
const { parseMxPhone, normalizeMxPhone, toWhatsappPhone } = require("../lib/phone");
const { PAYMENT_METHOD_TYPES, publicCheckoutOptions } = require("../lib/checkoutOptions");
const { resolveLiveMetrics } = require("../lib/liveMetrics");
const { parseLatLng } = require("../lib/geo");
const { MAX_TIERS, MAX_RADIUS_KM } = require("../lib/shipping");
const { createModuleAuthorizer } = require("../lib/permissions");

const HEX_COLOR_REGEX = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

// Rechaza URLs con un esquema peligroso (javascript:, data:, vbscript:, file:)
// que el storefront o los correos podrían ejecutar al ponerlas en un href/src.
// Permite texto sin esquema (un número de WhatsApp, un dominio sin protocolo,
// una ruta relativa "uploads/...") y http(s)/mailto/tel. Se normaliza quitando
// espacios y caracteres de control intercalados ("java\tscript:") antes de ver
// el esquema, que es como un navegador lo interpretaría.
const SAFE_URL_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const hasUnsafeUrlScheme = (value) => {
  const normalized = String(value || "").replace(/[\s\u0000-\u001f\u007f-\u009f]/g, "");
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(normalized);
  return Boolean(match) && !SAFE_URL_SCHEMES.has(match[1].toLowerCase());
};
const SLUG_REGEX = /^[a-z0-9-]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLABE_REGEX = /^\d{18}$/;
const isValidHexColor = (value) => !value || HEX_COLOR_REGEX.test(value);
const validateEmail = (email) => EMAIL_REGEX.test(asTrimmedString(email));
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// Catálogo de bancos para el dropdown de "Banco receptor" en Pagos (SPEI).
// Duplicado a propósito en frontend-admin/src/utils/mexicanBanks.js — mismo
// criterio que hostingPlans.js (no hay paquete compartido entre backend y
// frontend-admin). "Otro" es la válvula de escape para un banco no listado.
const MEXICAN_BANKS = [
  "BBVA México",
  "Banorte",
  "Santander",
  "Citibanamex",
  "HSBC México",
  "Scotiabank México",
  "Banco Azteca",
  "Inbursa",
  "BanBajío",
  "Banregio",
  "Afirme",
  "Multiva",
  "Mifel",
  "BanCoppel",
  "Actinver",
  "CIBanco",
  "Intercam Banco",
  "Consubanco",
  "Banco Ve por Más (BX+)",
  "STP",
  "Nu México",
  "Mercado Pago",
  "Klar",
  "Hey Banco",
  "Otro",
];

// --- Schema ---

const homeBlockSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, enum: ["hero", "featured_products", "banners", "rich_text"], trim: true },
    title: { type: String, trim: true, maxlength: 120 },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0, min: 0 },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const socialLinksSchema = new mongoose.Schema(
  {
    whatsapp: { type: String, trim: true, maxlength: 300 },
    instagram: { type: String, trim: true, maxlength: 300 },
    facebook: { type: String, trim: true, maxlength: 300 },
    threads: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false }
);

const legalIdentitySchema = new mongoose.Schema(
  {
    legalName: { type: String, trim: true, maxlength: 160 },
    rfc: { type: String, trim: true, maxlength: 20 },
    legalRepresentative: { type: String, trim: true, maxlength: 160 },
    legalAddress: { type: String, trim: true, maxlength: 400 },
    legalEmail: { type: String, trim: true, lowercase: true, maxlength: 160 },
    legalPhone: { type: String, trim: true, maxlength: 30 },
  },
  { _id: false }
);

// Cuenta destino para pagos por transferencia SPEI — se usa (en un cambio
// posterior) para incluir estos datos en el correo de confirmación de pedido
// (ver modules/orders.js) para que el comprador pueda pagar. NUNCA se expone
// vía GET /public (ver registerRoutes más abajo) — a diferencia de
// legalIdentity, esto es información bancaria sensible (CLABE), no contenido
// público del storefront.
const speiPaymentSchema = new mongoose.Schema(
  {
    accountHolderName: { type: String, trim: true, maxlength: 160 },
    // 18 dígitos exactos (formato de CLABE interbancaria) — no se valida el
    // dígito verificador real, solo formato (longitud + solo dígitos).
    clabe: { type: String, trim: true, maxlength: 18 },
    phone: { type: String, trim: true, maxlength: 20 },
    bank: { type: String, trim: true, enum: [...MEXICAN_BANKS, ""] },
  },
  { _id: false }
);

const HERO_MEDIA_TYPES = ["none", "image", "gif", "video_direct", "video_youtube"];

const heroSlideSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 300 },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    // Media rica del header: imagen/gif de uploads/ (mediaPath, se sube por
    // /api/media — ver modules/media.js) o video por enlace (mediaUrl) —
    // nunca los dos a la vez, mediaType decide cuál lee el frontend.
    mediaType: { type: String, enum: HERO_MEDIA_TYPES, default: "none" },
    mediaPath: { type: String, trim: true, maxlength: 300 },
    mediaUrl: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const metricSchema = new mongoose.Schema(
  {
    // "manual": value se edita a mano desde el admin. "active_clients"/
    // "active_containers": value se recalcula en cada GET /public vía
    // ctx.resolveLiveMetricSources — el value guardado en Mongo para estos
    // casos es solo un placeholder, no se le hace caso al leerlo.
    source: { type: String, enum: ["manual", "active_clients", "active_containers"], default: "manual" },
    value: { type: String, trim: true, maxlength: 20 },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    sortOrder: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const commandSchema = new mongoose.Schema(
  {
    cmd: { type: String, required: true, trim: true, maxlength: 80 },
    note: { type: String, trim: true, maxlength: 160 },
    icon: { type: String, trim: true, maxlength: 60 },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const serviceItemSchema = new mongoose.Schema(
  {
    icon: { type: String, trim: true, maxlength: 60 },
    route: { type: String, trim: true, maxlength: 120 },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500 },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

// Características de un plan: pares libres "Nombre: valor" (Sesiones: 4 ·
// Duración: 60 min · Almacenamiento: 10 GB), igual que Product.attributes —
// cada giro define los suyos. Reemplazan a los campos fijos de hosting
// (storage/emailAccounts/bandwidth/ssl, ver LEGACY_PLAN_FIELDS y
// backend/scripts/migrate-pricing-plan-features.mongo.js).
const MAX_PLAN_FEATURES = 20;
const MAX_PLAN_FEATURE_NAME = 60;
const MAX_PLAN_FEATURE_VALUE = 80;

const planFeatureSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: MAX_PLAN_FEATURE_NAME },
    value: { type: String, required: true, trim: true, maxlength: MAX_PLAN_FEATURE_VALUE },
  },
  { _id: false }
);

// Campos de hosting de antes → nombre de la característica equivalente. Un
// plan guardado antes de la migración (o un admin viejo) todavía puede
// mandarlos: se convierten a `features` al validar, en vez de perderlos.
const LEGACY_PLAN_FIELDS = [
  ["storage", "Almacenamiento"],
  ["emailAccounts", "Cuentas de correo"],
  ["bandwidth", "Ancho de banda"],
  ["ssl", "SSL"],
];

const pricingPlanSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300 },
    features: { type: [planFeatureSchema], default: [] },
    originalPrice: { type: Number, min: 0, default: null },
    price: { type: Number, min: 0, default: null },
    discountPercent: { type: Number, min: 0, max: 100, default: null },
    featured: { type: Boolean, default: false },
    extraFeaturesTitle: { type: String, trim: true, maxlength: 120 },
    extraFeatures: { type: [String], default: [] },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const faqSchema = new mongoose.Schema(
  {
    q: { type: String, required: true, trim: true, maxlength: 200 },
    a: { type: String, required: true, trim: true, maxlength: 1000 },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const teamMemberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    role: { type: String, trim: true, maxlength: 160 },
    // Sin límite propio: admite HTML básico (el storefront lo sanitiza). En la
    // práctica lo acota el límite de body de express.json() (100 KB).
    bio: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    // Solo dígitos, máximo 10 (ver validateTeamMemberItem).
    phone: { type: String, trim: true, maxlength: 10, match: [/^\d*$/, "phone solo admite números."] },
    photoUrl: { type: String, trim: true, maxlength: 300 },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const testimonialSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    rubro: { type: String, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500 },
    url: { type: String, trim: true, maxlength: 300 },
    photoUrl: { type: String, trim: true, maxlength: 300 },
    // Calificación 1–5 (estrellas); null = sin calificación.
    rating: { type: Number, min: 1, max: 5, default: null },
    sortOrder: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    // Reseña de la que salió ("Publicar como testimonio", modules/reviews.js):
    // evita publicarla dos veces. Nula en los testimonios capturados a mano.
    fromReview: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { _id: false }
);

// Horario de atención (contacto/ubicación del storefront y, después, horario
// general del módulo de Citas). Un renglón por turno: un día puede tener dos
// (p. ej. 10:00–14:00 y 16:00–20:00). `closed` marca un día de descanso.
// day: 0 = domingo … 6 = sábado. Horas "HH:MM" en 24 h, hora local de la tienda.
const businessHoursSchema = new mongoose.Schema(
  {
    day: { type: Number, required: true, min: 0, max: 6 },
    open: { type: String, trim: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    close: { type: String, trim: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    closed: { type: Boolean, default: false },
  },
  { _id: false }
);

// Días festivos / cerrado. `date` en texto "YYYY-MM-DD" (fecha local, sin
// zona horaria a propósito: es un día del calendario, no un instante).
const holidaySchema = new mongoose.Schema(
  {
    date: { type: String, required: true, trim: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    label: { type: String, trim: true, maxlength: 80 },
  },
  { _id: false }
);

// Ubicación del negocio (componente "contact-location": mapa, dirección y
// "Cómo llegar"). Distinta de pickupPoints, que son puntos de entrega.
const locationSchema = new mongoose.Schema(
  {
    address: { type: String, trim: true, maxlength: 400 },
    lat: { type: Number, min: -90, max: 90, default: null },
    lng: { type: Number, min: -180, max: 180, default: null },
    // Enlace de Google Maps para "Cómo llegar"; si falta, el storefront puede
    // armarlo con lat/lng o la dirección.
    mapsUrl: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

// Botón flotante de WhatsApp y botones "Agendar"/"Preguntar" con mensaje
// prellenado. `phone` con lada de país, solo dígitos (52 + 10 dígitos en
// México). En `itemMessage`, {item} se reemplaza por el servicio o producto.
const whatsappButtonSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    phone: { type: String, trim: true, maxlength: 15, match: [/^\d*$/, "whatsappButton.phone solo admite números."] },
    defaultMessage: { type: String, trim: true, maxlength: 300, default: "Hola, tengo una pregunta." },
    itemMessage: { type: String, trim: true, maxlength: 300, default: "Hola, me interesa: {item}" },
  },
  { _id: false }
);

const storeThemeSchema = new mongoose.Schema(
  {
    primaryColor: { type: String, trim: true, validate: { validator: isValidHexColor, message: "primaryColor debe ser un color HEX válido." } },
    secondaryColor: { type: String, trim: true, validate: { validator: isValidHexColor, message: "secondaryColor debe ser un color HEX válido." } },
    accentColor: { type: String, trim: true, validate: { validator: isValidHexColor, message: "accentColor debe ser un color HEX válido." } },
    fontFamilyHeading: { type: String, trim: true, maxlength: 80 },
    fontFamilyBody: { type: String, trim: true, maxlength: 80 },
  },
  { _id: false }
);

// Cobertura por distancia (lib/shipping.js): entrega solo dentro de
// `maxRadiusKm` alrededor de `origin` (la bodega) y cobra por tramos de
// distancia. Apagada por default. `origin` es privado: no sale en /public.
const shippingTierSchema = new mongoose.Schema(
  {
    upToKm: { type: Number, required: true, min: 0.1, max: MAX_RADIUS_KM },
    cost: { type: Number, required: true, min: 0, max: 1000000 },
  },
  { _id: false }
);

const shippingCoverageSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    origin: {
      lat: { type: Number, min: -90, max: 90, default: null },
      lng: { type: Number, min: -180, max: 180, default: null },
    },
    maxRadiusKm: { type: Number, min: 0.1, max: MAX_RADIUS_KM, default: null },
    tiers: { type: [shippingTierSchema], default: [] },
  },
  { _id: false }
);

// Envío del storefront (ver lib/shipping.js): si los productos cobran envío,
// cuánto, desde qué subtotal es gratis (null = nunca) y, opcional, la
// cobertura por distancia.
const shippingSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    cost: { type: Number, min: 0, max: 1000000, default: null },
    freeFrom: { type: Number, min: 0, max: 1000000, default: null },
    coverage: { type: shippingCoverageSchema, default: () => ({}) },
  },
  { _id: false }
);

// Precios (lib/pricing.js): % de ganancia sobre costo por default (cuando ni
// el producto ni su categoría traen uno) y cómo se redondea el precio
// sugerido. Interno: no sale en /public.
const pricingSchema = new mongoose.Schema(
  {
    defaultMargin: { type: Number, min: 0, max: 1000, default: null },
    rounding: { type: String, enum: ROUNDING_MODES, default: "none" },
  },
  { _id: false }
);

// Avisos por correo del pedido después de creado (modules/orders.js,
// lib/emailTemplates.js#orderStatusEmailTemplate). Todos encendidos por
// default; la confirmación al hacer el pedido y el aviso de pedido nuevo a la
// tienda no dependen de esto (siempre se mandan, como antes).
const ORDER_NOTIFICATION_KEYS = [
  "confirmed", "proofRejected", "shipped", "delivered", "readyForPickup", "pickedUp", "cancelled", "proofUploaded",
];
const orderNotificationsSchema = new mongoose.Schema(
  Object.fromEntries(ORDER_NOTIFICATION_KEYS.map((key) => [key, { type: Boolean, default: true }])),
  { _id: false }
);

// Puntos de venta donde el cliente puede recoger su pedido (checkout, paso
// "Entrega"). lat/lng son opcionales, para pintarlos en un mapa más adelante.
// Con _id: el pedido referencia el punto elegido por id (y guarda una copia,
// ver lib/checkoutOptions.js#resolveCheckout).
const pickupPointSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  address: { type: String, trim: true, maxlength: 400 },
  schedule: { type: String, trim: true, maxlength: 200 },
  instructions: { type: String, trim: true, maxlength: 500 },
  lat: { type: Number, min: -90, max: 90, default: null },
  lng: { type: Number, min: -180, max: 180, default: null },
  sortOrder: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
});

// Métodos de pago del checkout (paso "Pago"). `type` decide cómo se cobra
// (ver lib/checkoutOptions.js): "spei" manda por correo los datos de `spei`
// (titular, banco, CLABE, celular; si no tiene CLABE, los de speiPayment),
// "manual" solo las instrucciones. forShipping / forPickup: con qué forma de
// entrega se ofrece. `spei` nunca sale en GET /public.
const paymentMethodSchema = new mongoose.Schema({
  type: { type: String, enum: PAYMENT_METHOD_TYPES, default: "manual" },
  spei: { type: speiPaymentSchema },
  label: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, trim: true, maxlength: 200 },
  instructions: { type: String, trim: true, maxlength: 1000 },
  forShipping: { type: Boolean, default: true },
  forPickup: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
});

const storeConfigSchema = new mongoose.Schema(
  {
    // Garantiza configuración única por instancia (single-tenant por despliegue).
    singletonKey: { type: String, default: "default", immutable: true, unique: true, index: true },
    storeName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    storeSlug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 80,
      match: [/^[a-z0-9-]+$/, "storeSlug solo permite minúsculas, números y guiones."],
    },
    contactEmail: { type: String, trim: true, lowercase: true, maxlength: 160 },
    contactPhone: { type: String, trim: true, maxlength: 30 },
    logoUrl: { type: String, trim: true, maxlength: 300 },
    theme: { type: storeThemeSchema, default: () => ({}) },
    homeBlocks: { type: [homeBlockSchema], default: [] },
    socialLinks: { type: socialLinksSchema, default: () => ({}) },
    legalIdentity: { type: legalIdentitySchema, default: () => ({}) },
    speiPayment: { type: speiPaymentSchema, default: () => ({}) },
    // Tope de piezas de un mismo producto por pedido en el storefront (ver
    // lib/purchaseLimits.js). null o 0 = sin tope (solo limita el inventario).
    maxUnitsPerProduct: { type: Number, min: 0, max: 9999, default: null },
    shipping: { type: shippingSchema, default: () => ({}) },
    pricing: { type: pricingSchema, default: () => ({}) },
    orderNotifications: { type: orderNotificationsSchema, default: () => ({}) },
    // Correo a la tienda cuando un producto llega a su mínimo o se agota
    // (modules/inventory.js#notifyStockAlerts).
    lowStockAlerts: { type: Boolean, default: true },
    // El cliente sube su comprobante de pago desde el sitio: el correo de
    // confirmación (y el de comprobante rechazado) llevan el botón a
    // FRONTEND_URL/pedido/<id>?token=… (ver modules/orders.js). Apagado por
    // default: solo se enciende cuando el storefront de la tienda ya tiene esa
    // página — si no, el cliente recibiría un enlace roto. Sí sale en /public,
    // para que el storefront sepa si mostrar "Subir comprobante".
    customerProofUpload: { type: Boolean, default: false },
    homeDeliveryEnabled: { type: Boolean, default: true },
    pickupPoints: { type: [pickupPointSchema], default: [] },
    paymentMethods: { type: [paymentMethodSchema], default: [] },
    heroSlides: { type: [heroSlideSchema], default: [] },
    metrics: { type: [metricSchema], default: [] },
    commands: { type: [commandSchema], default: [] },
    services: { type: [serviceItemSchema], default: [] },
    pricingPlans: { type: [pricingPlanSchema], default: [] },
    commonPlanChecks: { type: [String], default: [] },
    faqs: { type: [faqSchema], default: [] },
    teamMembers: { type: [teamMemberSchema], default: [] },
    testimonials: { type: [testimonialSchema], default: [] },
    businessHours: { type: [businessHoursSchema], default: [] },
    holidays: { type: [holidaySchema], default: [] },
    location: { type: locationSchema, default: () => ({}) },
    whatsappButton: { type: whatsappButtonSchema, default: () => ({}) },
    // Textos de las páginas legales del storefront (Configurar tienda →
    // Identidad legal). Admiten HTML básico, igual que la bio del equipo.
    // Vacío = el storefront usa su texto por defecto (aviso legal y de
    // privacidad, armados con legalIdentity) o, en devoluciones, no muestra
    // la página. Ver LEGAL_TEXT_FIELDS.
    privacyNotice: { type: String, trim: true, maxlength: 50000, default: "" },
    legalNotice: { type: String, trim: true, maxlength: 50000, default: "" },
    returnsPolicy: { type: String, trim: true, maxlength: 50000, default: "" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);
storeConfigSchema.index({ storeSlug: 1 }, { unique: true });

// --- Validación (portada de backend/middleware/validationMiddleware.js) ---

const validateStoreConfigArrayField = (payload, fieldName, itemValidator) => {
  if (payload[fieldName] === undefined) return null;
  if (!Array.isArray(payload[fieldName])) return `${fieldName} debe ser un arreglo.`;
  for (const [index, item] of payload[fieldName].entries()) {
    const error = itemValidator(item, index, fieldName);
    if (error) return error;
  }
  return null;
};

const validateStringListItem = (item, index, fieldName) => {
  if (typeof item !== "string") return `${fieldName}[${index}] debe ser texto.`;
  if (item.trim().length > 300) return `${fieldName}[${index}] excede 300 caracteres.`;
  return null;
};

const validateHeroSlideItem = (item, index) => {
  if (!isPlainObject(item)) return `heroSlides[${index}] debe ser un objeto.`;
  const title = asTrimmedString(item.title);
  if (!title || title.length > 160) return `heroSlides[${index}].title es requerido (máx. 160 caracteres).`;
  item.title = title;
  if (item.description !== undefined) {
    const description = asTrimmedString(item.description);
    if (description.length > 300) return `heroSlides[${index}].description excede 300 caracteres.`;
    item.description = description;
  }
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `heroSlides[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `heroSlides[${index}].isActive debe ser boolean.`;

  const mediaType = item.mediaType !== undefined ? asTrimmedString(item.mediaType) || "none" : "none";
  if (!HERO_MEDIA_TYPES.includes(mediaType)) return `heroSlides[${index}].mediaType no es válido.`;
  item.mediaType = mediaType;

  if (item.mediaPath !== undefined) {
    const mediaPath = asTrimmedString(item.mediaPath);
    if (mediaPath.length > 300) return `heroSlides[${index}].mediaPath excede 300 caracteres.`;
    item.mediaPath = mediaPath;
  }
  if (item.mediaUrl !== undefined) {
    const mediaUrl = asTrimmedString(item.mediaUrl);
    if (mediaUrl.length > 500) return `heroSlides[${index}].mediaUrl excede 500 caracteres.`;
    if (mediaUrl) {
      try {
        new URL(mediaUrl);
      } catch (error) {
        return `heroSlides[${index}].mediaUrl no es una URL válida.`;
      }
    }
    item.mediaUrl = mediaUrl;
  }
  if ((mediaType === "video_direct" || mediaType === "video_youtube") && !item.mediaUrl) {
    return `heroSlides[${index}].mediaUrl es requerido cuando mediaType es de video.`;
  }
  return null;
};

const METRIC_SOURCES = new Set(["manual", "active_clients", "active_containers"]);

const validateMetricItem = (item, index) => {
  if (!isPlainObject(item)) return `metrics[${index}] debe ser un objeto.`;

  const source = item.source !== undefined ? asTrimmedString(item.source) : "manual";
  if (!METRIC_SOURCES.has(source)) return `metrics[${index}].source no es válido.`;
  item.source = source;

  const value = asTrimmedString(item.value);
  if (value.length > 20) return `metrics[${index}].value excede 20 caracteres.`;
  if (source === "manual" && !value) return `metrics[${index}].value es requerido cuando source es "manual".`;
  item.value = value;

  const label = asTrimmedString(item.label);
  if (!label || label.length > 80) return `metrics[${index}].label es requerido (máx. 80 caracteres).`;
  item.label = label;
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `metrics[${index}].sortOrder debe ser entero >= 0.`;
  }
  return null;
};

const validateCommandItem = (item, index) => {
  if (!isPlainObject(item)) return `commands[${index}] debe ser un objeto.`;
  const cmd = asTrimmedString(item.cmd);
  if (!cmd || cmd.length > 80) return `commands[${index}].cmd es requerido (máx. 80 caracteres).`;
  item.cmd = cmd;
  if (item.note !== undefined) {
    const note = asTrimmedString(item.note);
    if (note.length > 160) return `commands[${index}].note excede 160 caracteres.`;
    item.note = note;
  }
  if (item.icon !== undefined) {
    const icon = asTrimmedString(item.icon);
    if (icon.length > 60) return `commands[${index}].icon excede 60 caracteres.`;
    item.icon = icon;
  }
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `commands[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `commands[${index}].isActive debe ser boolean.`;
  return null;
};

const validateServiceItem = (item, index) => {
  if (!isPlainObject(item)) return `services[${index}] debe ser un objeto.`;
  const title = asTrimmedString(item.title);
  if (!title || title.length > 100) return `services[${index}].title es requerido (máx. 100 caracteres).`;
  item.title = title;
  if (item.icon !== undefined) {
    const icon = asTrimmedString(item.icon);
    if (icon.length > 60) return `services[${index}].icon excede 60 caracteres.`;
    item.icon = icon;
  }
  if (item.route !== undefined) {
    const route = asTrimmedString(item.route);
    if (route.length > 120) return `services[${index}].route excede 120 caracteres.`;
    item.route = route;
  }
  if (item.description !== undefined) {
    const description = asTrimmedString(item.description);
    if (description.length > 500) return `services[${index}].description excede 500 caracteres.`;
    item.description = description;
  }
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `services[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `services[${index}].isActive debe ser boolean.`;
  return null;
};

const validatePricingPlanItem = (item, index) => {
  if (!isPlainObject(item)) return `pricingPlans[${index}] debe ser un objeto.`;
  const name = asTrimmedString(item.name);
  if (!name || name.length > 60) return `pricingPlans[${index}].name es requerido (máx. 60 caracteres).`;
  item.name = name;
  for (const field of ["description", "extraFeaturesTitle"]) {
    if (item[field] !== undefined) {
      const value = asTrimmedString(item[field]);
      const max = field === "description" ? 300 : 120;
      if (value.length > max) return `pricingPlans[${index}].${field} excede ${max} caracteres.`;
      item[field] = value;
    }
  }
  if (item.features !== undefined && !Array.isArray(item.features)) return `pricingPlans[${index}].features debe ser un arreglo.`;
  // Campos de hosting de antes: se agregan como características (sin repetir
  // un nombre que ya venga en `features`) y se quitan del plan.
  const legacy = LEGACY_PLAN_FIELDS.filter(([field]) => item[field] !== undefined);
  if (legacy.length) {
    const rawFeatures = Array.isArray(item.features) ? item.features : [];
    const names = new Set(rawFeatures.map((f) => asTrimmedString(f?.name).toLowerCase()));
    for (const [field, label] of legacy) {
      const value = asTrimmedString(item[field]);
      if (value && !names.has(label.toLowerCase())) rawFeatures.push({ name: label, value });
      delete item[field];
    }
    item.features = rawFeatures;
  }
  if (item.features !== undefined) {
    const features = [];
    for (const [i, feature] of item.features.entries()) {
      const name = asTrimmedString(feature?.name);
      const value = asTrimmedString(feature?.value);
      if (!name && !value) continue; // fila vacía: se descarta sin error
      if (!name || !value) return `pricingPlans[${index}].features[${i}] necesita nombre y valor.`;
      if (name.length > MAX_PLAN_FEATURE_NAME) return `pricingPlans[${index}].features[${i}].name excede ${MAX_PLAN_FEATURE_NAME} caracteres.`;
      if (value.length > MAX_PLAN_FEATURE_VALUE) return `pricingPlans[${index}].features[${i}].value excede ${MAX_PLAN_FEATURE_VALUE} caracteres.`;
      features.push({ name, value });
    }
    if (features.length > MAX_PLAN_FEATURES) return `pricingPlans[${index}] admite hasta ${MAX_PLAN_FEATURES} características.`;
    item.features = features;
  }
  for (const field of ["originalPrice", "price"]) {
    if (item[field] !== undefined && item[field] !== null) {
      const num = asFiniteNumber(item[field]);
      if (num === null || num < 0) return `pricingPlans[${index}].${field} debe ser un número >= 0.`;
      item[field] = num;
    }
  }
  if (item.discountPercent !== undefined && item.discountPercent !== null) {
    const num = asFiniteNumber(item.discountPercent);
    if (num === null || num < 0 || num > 100) return `pricingPlans[${index}].discountPercent debe ser un número entre 0 y 100.`;
    item.discountPercent = num;
  }
  if (item.featured !== undefined && typeof item.featured !== "boolean") return `pricingPlans[${index}].featured debe ser boolean.`;
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `pricingPlans[${index}].isActive debe ser boolean.`;
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `pricingPlans[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.extraFeatures !== undefined) {
    if (!Array.isArray(item.extraFeatures)) return `pricingPlans[${index}].extraFeatures debe ser un arreglo.`;
    for (const [i, feature] of item.extraFeatures.entries()) {
      if (typeof feature !== "string" || feature.trim().length > 200) {
        return `pricingPlans[${index}].extraFeatures[${i}] debe ser texto (máx. 200 caracteres).`;
      }
      item.extraFeatures[i] = feature.trim();
    }
  }
  return null;
};

const validateFaqItem = (item, index) => {
  if (!isPlainObject(item)) return `faqs[${index}] debe ser un objeto.`;
  const q = asTrimmedString(item.q);
  if (!q || q.length > 200) return `faqs[${index}].q es requerido (máx. 200 caracteres).`;
  item.q = q;
  const a = asTrimmedString(item.a);
  if (!a || a.length > 1000) return `faqs[${index}].a es requerido (máx. 1000 caracteres).`;
  item.a = a;
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `faqs[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `faqs[${index}].isActive debe ser boolean.`;
  return null;
};

const validateTeamMemberItem = (item, index) => {
  if (!isPlainObject(item)) return `teamMembers[${index}] debe ser un objeto.`;
  const name = asTrimmedString(item.name);
  if (!name || name.length > 100) return `teamMembers[${index}].name es requerido (máx. 100 caracteres).`;
  item.name = name;
  if (item.role !== undefined) {
    const role = asTrimmedString(item.role);
    if (role.length > 160) return `teamMembers[${index}].role excede 160 caracteres.`;
    item.role = role;
  }
  if (item.bio !== undefined) {
    item.bio = asTrimmedString(item.bio);
  }
  if (item.email !== undefined) {
    const email = asTrimmedString(item.email).toLowerCase();
    if (email && !validateEmail(email)) return `teamMembers[${index}].email no es válido.`;
    item.email = email;
  }
  if (item.phone !== undefined) {
    // 10 dígitos (lib/phone.js): se aceptan espacios, guiones y "+52".
    const phone = parseMxPhone(item.phone, { label: `El teléfono de ${asTrimmedString(item.name) || `teamMembers[${index}]`}` });
    if (phone.error) return phone.error;
    item.phone = phone.value;
  }
  if (item.photoUrl !== undefined) {
    const photoUrl = asTrimmedString(item.photoUrl);
    if (photoUrl.length > 300) return `teamMembers[${index}].photoUrl excede 300 caracteres.`;
    item.photoUrl = photoUrl;
  }
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `teamMembers[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `teamMembers[${index}].isActive debe ser boolean.`;
  return null;
};

// Texto opcional recortado con tope; devuelve el mensaje de error o null.
const trimOptional = (item, field, max, path) => {
  if (item[field] === undefined || item[field] === null) return null;
  const value = asTrimmedString(item[field]);
  if (value.length > max) return `${path}.${field} excede ${max} caracteres.`;
  item[field] = value;
  return null;
};

// _id de un elemento existente (se conserva para que los pedidos lo sigan
// encontrando); uno nuevo llega sin _id y Mongoose le asigna uno.
const checkItemId = (item, path) => {
  if (item._id === undefined || item._id === null || item._id === "") {
    delete item._id;
    return null;
  }
  return isValidObjectId(item._id) ? null : `${path}._id no es válido.`;
};

const validateSortAndActive = (item, path) => {
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `${path}.sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `${path}.isActive debe ser boolean.`;
  return null;
};

// Datos de una cuenta SPEI (StoreConfig.speiPayment y paymentMethods[].spei):
// devuelve el mensaje de error o null.
const validateSpeiData = (spei, path) => {
  if (!isPlainObject(spei)) return `${path} debe ser un objeto.`;
  const { accountHolderName, clabe, phone, bank } = spei;
  if (accountHolderName !== undefined && asTrimmedString(accountHolderName).length > 160) {
    return `${path}.accountHolderName excede 160 caracteres.`;
  }
  if (clabe !== undefined && asTrimmedString(clabe) && !CLABE_REGEX.test(asTrimmedString(clabe))) {
    return `${path}.clabe debe tener exactamente 18 dígitos numéricos.`;
  }
  if (phone !== undefined) {
    const parsed = parseMxPhone(phone, { label: "El celular de la cuenta SPEI" });
    if (parsed.error) return parsed.error;
  }
  if (bank !== undefined && asTrimmedString(bank) && !MEXICAN_BANKS.includes(asTrimmedString(bank))) {
    return `${path}.bank no es un banco válido.`;
  }
  return null;
};

const pickSpeiData = (spei) => ({
  accountHolderName: asTrimmedString(spei.accountHolderName),
  clabe: asTrimmedString(spei.clabe),
  phone: normalizeMxPhone(spei.phone),
  bank: asTrimmedString(spei.bank),
});

const validatePickupPointItem = (item, index) => {
  const path = `pickupPoints[${index}]`;
  if (!isPlainObject(item)) return `${path} debe ser un objeto.`;
  const idError = checkItemId(item, path);
  if (idError) return idError;
  const name = asTrimmedString(item.name);
  if (!name || name.length > 120) return `${path}.name es requerido (máx. 120 caracteres).`;
  item.name = name;
  const textError =
    trimOptional(item, "address", 400, path) ||
    trimOptional(item, "schedule", 200, path) ||
    trimOptional(item, "instructions", 500, path);
  if (textError) return textError;
  for (const [field, limit] of [["lat", 90], ["lng", 180]]) {
    if (item[field] === undefined || item[field] === null || item[field] === "") {
      item[field] = null;
      continue;
    }
    const num = asFiniteNumber(item[field]);
    if (num === null || num < -limit || num > limit) return `${path}.${field} debe ser un número entre -${limit} y ${limit}.`;
    item[field] = num;
  }
  return validateSortAndActive(item, path);
};

const validatePaymentMethodItem = (item, index) => {
  const path = `paymentMethods[${index}]`;
  if (!isPlainObject(item)) return `${path} debe ser un objeto.`;
  const idError = checkItemId(item, path);
  if (idError) return idError;
  const label = asTrimmedString(item.label);
  if (!label || label.length > 80) return `${path}.label es requerido (máx. 80 caracteres).`;
  item.label = label;
  const type = item.type === undefined ? "manual" : asTrimmedString(item.type);
  if (!PAYMENT_METHOD_TYPES.includes(type)) return `${path}.type debe ser uno de: ${PAYMENT_METHOD_TYPES.join(", ")}.`;
  item.type = type;
  const textError = trimOptional(item, "description", 200, path) || trimOptional(item, "instructions", 1000, path);
  if (textError) return textError;
  for (const field of ["forShipping", "forPickup"]) {
    if (item[field] !== undefined && typeof item[field] !== "boolean") return `${path}.${field} debe ser boolean.`;
  }
  if (item.forShipping === false && item.forPickup === false) {
    return `${path} debe aplicar al menos a envío a domicilio o a recoger en punto de venta.`;
  }
  // Datos de la cuenta: solo aplican a SPEI; en otro tipo se descartan.
  if (type !== "spei" || item.spei === undefined || item.spei === null) {
    delete item.spei;
  } else {
    const speiError = validateSpeiData(item.spei, `${path}.spei`);
    if (speiError) return speiError;
    item.spei = pickSpeiData(item.spei);
  }
  return validateSortAndActive(item, path);
};

const validateTestimonialItem = (item, index) => {
  if (!isPlainObject(item)) return `testimonials[${index}] debe ser un objeto.`;
  const name = asTrimmedString(item.name);
  if (!name || name.length > 120) return `testimonials[${index}].name es requerido (máx. 120 caracteres).`;
  item.name = name;
  if (item.rubro !== undefined) {
    const rubro = asTrimmedString(item.rubro);
    if (rubro.length > 120) return `testimonials[${index}].rubro excede 120 caracteres.`;
    item.rubro = rubro;
  }
  if (item.description !== undefined) {
    const description = asTrimmedString(item.description);
    if (description.length > 500) return `testimonials[${index}].description excede 500 caracteres.`;
    item.description = description;
  }
  if (item.url !== undefined) {
    const url = asTrimmedString(item.url);
    if (url.length > 300) return `testimonials[${index}].url excede 300 caracteres.`;
    item.url = url;
  }
  if (item.photoUrl !== undefined) {
    const photoUrl = asTrimmedString(item.photoUrl);
    if (photoUrl.length > 300) return `testimonials[${index}].photoUrl excede 300 caracteres.`;
    item.photoUrl = photoUrl;
  }
  if (item.rating !== undefined) {
    if (item.rating === null || item.rating === "") {
      item.rating = null;
    } else {
      const rating = Number(item.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return `testimonials[${index}].rating debe ser un entero de 1 a 5.`;
      item.rating = rating;
    }
  }
  if (item.sortOrder !== undefined && (!Number.isInteger(item.sortOrder) || item.sortOrder < 0)) {
    return `testimonials[${index}].sortOrder debe ser entero >= 0.`;
  }
  if (item.isActive !== undefined && typeof item.isActive !== "boolean") return `testimonials[${index}].isActive debe ser boolean.`;
  return null;
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_BUSINESS_HOURS = 14;
const MAX_HOLIDAYS = 60;

const validateBusinessHoursItem = (item, index) => {
  if (!isPlainObject(item)) return `businessHours[${index}] debe ser un objeto.`;
  const day = Number(item.day);
  if (!Number.isInteger(day) || day < 0 || day > 6) return `businessHours[${index}].day debe ser 0 (domingo) a 6 (sábado).`;
  item.day = day;
  item.closed = Boolean(item.closed);
  if (item.closed) {
    delete item.open;
    delete item.close;
    return null;
  }
  const open = asTrimmedString(item.open);
  const close = asTrimmedString(item.close);
  if (!TIME_PATTERN.test(open) || !TIME_PATTERN.test(close)) return `businessHours[${index}] necesita apertura y cierre en formato HH:MM (24 h).`;
  if (open >= close) return `businessHours[${index}]: la hora de cierre debe ser después de la de apertura.`;
  item.open = open;
  item.close = close;
  return null;
};

const validateHolidayItem = (item, index) => {
  if (!isPlainObject(item)) return `holidays[${index}] debe ser un objeto.`;
  const date = asTrimmedString(item.date);
  // Ida y vuelta: Date.parse acepta "2026-02-30" (lo recorre al 2 de marzo).
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return `holidays[${index}].date debe ser una fecha AAAA-MM-DD.`;
  }
  item.date = date;
  const label = asTrimmedString(item.label);
  if (label.length > 80) return `holidays[${index}].label excede 80 caracteres.`;
  item.label = label;
  return null;
};

// Textos legales en HTML básico (ver el esquema). Mismo límite para los tres:
// un aviso de privacidad completo pasa con facilidad de 20,000 caracteres.
const LEGAL_TEXT_FIELDS = ["privacyNotice", "legalNotice", "returnsPolicy"];
const LEGAL_TEXT_MAX = 50000;

// Valida y normaliza location / whatsappButton / textos legales. Devuelve un
// mensaje de error o null.
const validateContactExtras = (payload) => {
  if (payload.businessHours !== undefined) {
    if (!Array.isArray(payload.businessHours)) return "businessHours debe ser un arreglo.";
    if (payload.businessHours.length > MAX_BUSINESS_HOURS) return `businessHours admite máximo ${MAX_BUSINESS_HOURS} turnos.`;
    // Turnos del mismo día que se enciman.
    const byDay = new Map();
    for (const item of payload.businessHours) {
      if (!isPlainObject(item) || item.closed || !TIME_PATTERN.test(String(item.open)) || !TIME_PATTERN.test(String(item.close))) continue;
      const list = byDay.get(Number(item.day)) || [];
      if (list.some((r) => item.open < r.close && r.open < item.close)) return "Hay turnos del mismo día que se enciman.";
      list.push(item);
      byDay.set(Number(item.day), list);
    }
  }
  if (payload.holidays !== undefined) {
    if (!Array.isArray(payload.holidays)) return "holidays debe ser un arreglo.";
    if (payload.holidays.length > MAX_HOLIDAYS) return `holidays admite máximo ${MAX_HOLIDAYS} fechas.`;
  }
  if (payload.location !== undefined) {
    const value = payload.location;
    if (!isPlainObject(value)) return "location debe ser un objeto.";
    const address = asTrimmedString(value.address);
    if (address.length > 400) return "location.address excede 400 caracteres.";
    const coord = (raw, min, max, label) => {
      if (raw === undefined || raw === null || raw === "") return { value: null };
      const num = Number(raw);
      return Number.isFinite(num) && num >= min && num <= max ? { value: num } : { error: `location.${label} fuera de rango.` };
    };
    const lat = coord(value.lat, -90, 90, "lat");
    if (lat.error) return lat.error;
    const lng = coord(value.lng, -180, 180, "lng");
    if (lng.error) return lng.error;
    const mapsUrl = asTrimmedString(value.mapsUrl);
    if (mapsUrl && !/^https?:\/\/\S+$/i.test(mapsUrl)) return "location.mapsUrl debe ser una URL http(s).";
    if (mapsUrl.length > 500) return "location.mapsUrl excede 500 caracteres.";
    payload.location = { address, lat: lat.value, lng: lng.value, mapsUrl };
  }
  if (payload.whatsappButton !== undefined) {
    const value = payload.whatsappButton;
    if (!isPlainObject(value)) return "whatsappButton debe ser un objeto.";
    // Se captura a 10 dígitos de México y se guarda con el país ("52…"), que
    // es lo que usan los enlaces wa.me del storefront (lib/phone.js).
    const enabled = Boolean(value.enabled);
    const whatsapp = toWhatsappPhone(value.phone);
    if (whatsapp.error) return whatsapp.error;
    const phone = whatsapp.value;
    if (enabled && !phone) return "Para encender el botón de WhatsApp escribe el número (10 dígitos).";
    const defaultMessage = asTrimmedString(value.defaultMessage);
    const itemMessage = asTrimmedString(value.itemMessage);
    if (defaultMessage.length > 300 || itemMessage.length > 300) return "Los mensajes de WhatsApp admiten máximo 300 caracteres.";
    payload.whatsappButton = {
      enabled,
      phone,
      defaultMessage: defaultMessage || "Hola, tengo una pregunta.",
      itemMessage: itemMessage || "Hola, me interesa: {item}",
    };
  }
  for (const field of LEGAL_TEXT_FIELDS) {
    if (payload[field] === undefined) continue;
    if (typeof payload[field] !== "string") return `${field} debe ser texto.`;
    payload[field] = payload[field].trim();
    if (payload[field].length > LEGAL_TEXT_MAX) return `${field} excede ${LEGAL_TEXT_MAX.toLocaleString("es-MX")} caracteres.`;
  }
  return null;
};

// shipping.coverage del payload → { value } normalizado o { error }. Apagada
// se guarda tal cual (sin exigir nada) para no perder lo capturado; activa
// exige el origen y el radio. Tarifas: de menor a mayor distancia, sin
// repetir, dentro del radio.
const parseShippingCoverage = (raw) => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { error: "shipping.coverage debe ser un objeto." };
  }
  const enabled = Boolean(raw.enabled);
  const origin = parseLatLng(raw.origin?.lat, raw.origin?.lng, "La ubicación de la bodega");
  if (origin.error) return { error: origin.error };

  let maxRadiusKm = null;
  if (!(raw.maxRadiusKm === undefined || raw.maxRadiusKm === null || raw.maxRadiusKm === "")) {
    maxRadiusKm = asFiniteNumber(raw.maxRadiusKm);
    if (maxRadiusKm === null || maxRadiusKm < 0.1 || maxRadiusKm > MAX_RADIUS_KM) {
      return { error: `El radio de entrega debe ser de 0.1 a ${MAX_RADIUS_KM} km.` };
    }
    maxRadiusKm = Math.round(maxRadiusKm * 10) / 10;
  }

  if (raw.tiers !== undefined && !Array.isArray(raw.tiers)) {
    return { error: "shipping.coverage.tiers debe ser una lista." };
  }
  // Renglones vacíos (los dos campos en blanco) se ignoran: el admin deja uno
  // de sobra al ir agregando.
  const blank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
  const rows = (raw.tiers || []).filter((t) => t && !(blank(t.upToKm) && blank(t.cost)));
  if (rows.length > MAX_TIERS) return { error: `Se admiten hasta ${MAX_TIERS} tarifas por distancia.` };
  const tiers = [];
  for (const [index, row] of rows.entries()) {
    const upToKm = asFiniteNumber(row.upToKm);
    const cost = asFiniteNumber(row.cost);
    if (blank(row.upToKm) || upToKm === null || upToKm < 0.1 || upToKm > MAX_RADIUS_KM) {
      return { error: `La tarifa ${index + 1} necesita una distancia de 0.1 a ${MAX_RADIUS_KM} km.` };
    }
    if (blank(row.cost) || cost === null || cost < 0 || cost > 1000000) {
      return { error: `La tarifa ${index + 1} necesita un costo entre 0 y 1,000,000.` };
    }
    tiers.push({ upToKm: Math.round(upToKm * 10) / 10, cost: Math.round(cost * 100) / 100 });
  }
  tiers.sort((a, b) => a.upToKm - b.upToKm);
  for (let i = 1; i < tiers.length; i += 1) {
    if (tiers[i].upToKm === tiers[i - 1].upToKm) {
      return { error: `Hay dos tarifas para la misma distancia (${tiers[i].upToKm} km).` };
    }
  }

  if (enabled) {
    if (!origin.value) return { error: "Marca la ubicación de la bodega para activar la cobertura por distancia." };
    if (maxRadiusKm === null) return { error: "Captura el radio máximo de entrega para activar la cobertura por distancia." };
    const beyond = tiers.find((t) => t.upToKm > maxRadiusKm);
    if (beyond) {
      return { error: `La tarifa hasta ${beyond.upToKm} km pasa del radio máximo de entrega (${maxRadiusKm} km).` };
    }
  }

  return {
    value: {
      enabled,
      origin: origin.value || { lat: null, lng: null },
      maxRadiusKm,
      tiers,
    },
  };
};

const validateStoreConfigPayload = (sendError) => (req, res, next) => {
  const payload = req.body || {};

  if (payload.storeName !== undefined) {
    const storeName = asTrimmedString(payload.storeName);
    if (!storeName || storeName.length < 2 || storeName.length > 120) {
      return sendError(res, 400, "VALIDATION_ERROR", "storeName debe tener entre 2 y 120 caracteres.");
    }
    req.body.storeName = storeName;
  }

  if (payload.storeSlug !== undefined) {
    const storeSlug = asTrimmedString(payload.storeSlug).toLowerCase();
    if (!storeSlug || storeSlug.length < 2 || storeSlug.length > 80 || !SLUG_REGEX.test(storeSlug)) {
      return sendError(res, 400, "VALIDATION_ERROR", "storeSlug solo permite minúsculas, números y guiones (2-80 chars).");
    }
    req.body.storeSlug = storeSlug;
  }

  if (payload.contactEmail !== undefined) {
    const contactEmail = asTrimmedString(payload.contactEmail).toLowerCase();
    if (contactEmail && !validateEmail(contactEmail)) {
      return sendError(res, 400, "VALIDATION_ERROR", "contactEmail no es válido.");
    }
    req.body.contactEmail = contactEmail;
  }

  if (payload.contactPhone !== undefined) {
    const contactPhone = parseMxPhone(payload.contactPhone, { label: "El teléfono de contacto" });
    if (contactPhone.error) return sendError(res, 400, "VALIDATION_ERROR", contactPhone.error);
    req.body.contactPhone = contactPhone.value;
  }

  if (payload.logoUrl !== undefined) {
    const logoUrl = asTrimmedString(payload.logoUrl);
    if (logoUrl.length > 300) return sendError(res, 400, "VALIDATION_ERROR", "logoUrl excede 300 caracteres.");
    if (hasUnsafeUrlScheme(logoUrl)) return sendError(res, 400, "VALIDATION_ERROR", "logoUrl debe ser una URL http(s) o una ruta de imagen.");
    req.body.logoUrl = logoUrl;
  }

  if (payload.isActive !== undefined && typeof payload.isActive !== "boolean") {
    return sendError(res, 400, "VALIDATION_ERROR", "isActive debe ser boolean.");
  }

  if (payload.theme !== undefined) {
    if (typeof payload.theme !== "object" || payload.theme === null || Array.isArray(payload.theme)) {
      return sendError(res, 400, "VALIDATION_ERROR", "theme debe ser un objeto.");
    }
    const { primaryColor, secondaryColor, accentColor, fontFamilyHeading, fontFamilyBody } = payload.theme;
    for (const colorField of [primaryColor, secondaryColor, accentColor]) {
      if (colorField !== undefined) {
        const value = asTrimmedString(colorField);
        if (value && !HEX_COLOR_REGEX.test(value)) {
          return sendError(res, 400, "VALIDATION_ERROR", "Los colores del theme deben ser hex válidos.");
        }
      }
    }
    if (fontFamilyHeading !== undefined && asTrimmedString(fontFamilyHeading).length > 80) {
      return sendError(res, 400, "VALIDATION_ERROR", "fontFamilyHeading excede 80 caracteres.");
    }
    if (fontFamilyBody !== undefined && asTrimmedString(fontFamilyBody).length > 80) {
      return sendError(res, 400, "VALIDATION_ERROR", "fontFamilyBody excede 80 caracteres.");
    }
  }

  if (payload.homeBlocks !== undefined) {
    if (!Array.isArray(payload.homeBlocks)) return sendError(res, 400, "VALIDATION_ERROR", "homeBlocks debe ser un arreglo.");
    const allowedBlockTypes = new Set(["hero", "featured_products", "banners", "rich_text"]);
    for (const [index, block] of payload.homeBlocks.entries()) {
      if (!block || typeof block !== "object" || Array.isArray(block)) {
        return sendError(res, 400, "VALIDATION_ERROR", `homeBlocks[${index}] debe ser un objeto.`);
      }
      const type = asTrimmedString(block.type);
      if (!allowedBlockTypes.has(type)) return sendError(res, 400, "VALIDATION_ERROR", `homeBlocks[${index}].type no es válido.`);
      if (block.title !== undefined && asTrimmedString(block.title).length > 120) {
        return sendError(res, 400, "VALIDATION_ERROR", `homeBlocks[${index}].title excede 120 caracteres.`);
      }
      if (block.sortOrder !== undefined && (!Number.isInteger(block.sortOrder) || block.sortOrder < 0)) {
        return sendError(res, 400, "VALIDATION_ERROR", `homeBlocks[${index}].sortOrder debe ser entero >= 0.`);
      }
    }
  }

  if (payload.socialLinks !== undefined) {
    if (typeof payload.socialLinks !== "object" || payload.socialLinks === null || Array.isArray(payload.socialLinks)) {
      return sendError(res, 400, "VALIDATION_ERROR", "socialLinks debe ser un objeto.");
    }
    for (const key of ["whatsapp", "instagram", "facebook", "threads"]) {
      const value = payload.socialLinks[key];
      if (value !== undefined && asTrimmedString(value).length > 300) {
        return sendError(res, 400, "VALIDATION_ERROR", `socialLinks.${key} excede 300 caracteres.`);
      }
      if (value !== undefined && hasUnsafeUrlScheme(value)) {
        return sendError(res, 400, "VALIDATION_ERROR", `socialLinks.${key} tiene un enlace no permitido.`);
      }
    }
  }

  if (payload.legalIdentity !== undefined) {
    if (typeof payload.legalIdentity !== "object" || payload.legalIdentity === null || Array.isArray(payload.legalIdentity)) {
      return sendError(res, 400, "VALIDATION_ERROR", "legalIdentity debe ser un objeto.");
    }
    const { legalName, rfc, legalRepresentative, legalAddress, legalEmail, legalPhone } = payload.legalIdentity;
    if (legalName !== undefined && asTrimmedString(legalName).length > 160) {
      return sendError(res, 400, "VALIDATION_ERROR", "legalIdentity.legalName excede 160 caracteres.");
    }
    if (rfc !== undefined && asTrimmedString(rfc).length > 20) {
      return sendError(res, 400, "VALIDATION_ERROR", "legalIdentity.rfc excede 20 caracteres.");
    }
    if (legalRepresentative !== undefined && asTrimmedString(legalRepresentative).length > 160) {
      return sendError(res, 400, "VALIDATION_ERROR", "legalIdentity.legalRepresentative excede 160 caracteres.");
    }
    if (legalAddress !== undefined && asTrimmedString(legalAddress).length > 400) {
      return sendError(res, 400, "VALIDATION_ERROR", "legalIdentity.legalAddress excede 400 caracteres.");
    }
    if (legalEmail !== undefined && asTrimmedString(legalEmail) && !validateEmail(legalEmail)) {
      return sendError(res, 400, "VALIDATION_ERROR", "legalIdentity.legalEmail no es válido.");
    }
    if (legalPhone !== undefined) {
      const parsed = parseMxPhone(legalPhone, { label: "El teléfono de contacto legal" });
      if (parsed.error) return sendError(res, 400, "VALIDATION_ERROR", parsed.error);
      payload.legalIdentity.legalPhone = parsed.value;
    }
  }

  if (payload.maxUnitsPerProduct !== undefined) {
    const raw = payload.maxUnitsPerProduct;
    if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
      req.body.maxUnitsPerProduct = null;
    } else {
      const max = asFiniteNumber(raw);
      if (max === null || !Number.isInteger(max) || max < 0 || max > 9999) {
        return sendError(res, 400, "VALIDATION_ERROR", "maxUnitsPerProduct debe ser un entero entre 0 y 9999 (0 o vacío = sin límite).");
      }
      req.body.maxUnitsPerProduct = max;
    }
  }

  if (payload.shipping !== undefined) {
    const shipping = payload.shipping;
    if (typeof shipping !== "object" || shipping === null || Array.isArray(shipping)) {
      return sendError(res, 400, "VALIDATION_ERROR", "shipping debe ser un objeto.");
    }
    // Montos opcionales: null o "" = sin valor; si no, número de 0 a 1,000,000.
    const amount = (value, label) => {
      if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) return { value: null };
      const num = asFiniteNumber(value);
      if (num === null || num < 0 || num > 1000000) {
        return { error: `shipping.${label} debe ser un monto entre 0 y 1,000,000.` };
      }
      return { value: Math.round(num * 100) / 100 };
    };
    const cost = amount(shipping.cost, "cost");
    if (cost.error) return sendError(res, 400, "VALIDATION_ERROR", cost.error);
    const freeFrom = amount(shipping.freeFrom, "freeFrom");
    if (freeFrom.error) return sendError(res, 400, "VALIDATION_ERROR", freeFrom.error);
    const enabled = Boolean(shipping.enabled);

    // Cobertura: opcional en el payload. Si no viene, se conserva la guardada
    // (el PUT la escribe por ruta, ver más abajo).
    let coverage;
    if (shipping.coverage !== undefined) {
      const parsed = parseShippingCoverage(shipping.coverage);
      if (parsed.error) return sendError(res, 400, "VALIDATION_ERROR", parsed.error);
      coverage = parsed.value;
    }

    // Con costo, hace falta una tarifa: `cost`, o tarifas por distancia que
    // alcancen todo el radio de entrega.
    const tiersCoverRadius =
      coverage?.enabled && coverage.tiers.length > 0 && coverage.tiers[coverage.tiers.length - 1].upToKm >= coverage.maxRadiusKm;
    if (enabled && !(cost.value > 0) && !tiersCoverRadius) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        coverage?.enabled
          ? "Captura el costo de envío, o tarifas por distancia que lleguen hasta el radio máximo."
          : "shipping.cost es requerido (mayor a 0) cuando los productos cobran envío."
      );
    }
    req.body.shipping = { enabled, cost: cost.value, freeFrom: freeFrom.value, ...(coverage ? { coverage } : {}) };
  }

  if (payload.pricing !== undefined) {
    const pricing = payload.pricing;
    if (typeof pricing !== "object" || pricing === null || Array.isArray(pricing)) {
      return sendError(res, 400, "VALIDATION_ERROR", "pricing debe ser un objeto.");
    }
    const margin = parseMargin(pricing.defaultMargin ?? null, "pricing.defaultMargin");
    if (margin.error) return sendError(res, 400, "VALIDATION_ERROR", margin.error);
    const rounding = pricing.rounding === undefined || pricing.rounding === "" ? "none" : String(pricing.rounding);
    if (!ROUNDING_MODES.includes(rounding)) {
      return sendError(res, 400, "VALIDATION_ERROR", `pricing.rounding debe ser uno de: ${ROUNDING_MODES.join(", ")}.`);
    }
    req.body.pricing = { defaultMargin: margin.value, rounding };
  }

  // Cuenta SPEI de antes de que SPEI fuera un método de pago: se sigue
  // aceptando y es el respaldo de los métodos SPEI sin CLABE propia.
  if (payload.speiPayment !== undefined) {
    const speiError = validateSpeiData(payload.speiPayment, "speiPayment");
    if (speiError) return sendError(res, 400, "VALIDATION_ERROR", speiError);
  }

  const arrayFieldError =
    validateStoreConfigArrayField(payload, "heroSlides", validateHeroSlideItem) ||
    validateStoreConfigArrayField(payload, "metrics", validateMetricItem) ||
    validateStoreConfigArrayField(payload, "commands", validateCommandItem) ||
    validateStoreConfigArrayField(payload, "services", validateServiceItem) ||
    validateStoreConfigArrayField(payload, "pricingPlans", validatePricingPlanItem) ||
    validateStoreConfigArrayField(payload, "commonPlanChecks", validateStringListItem) ||
    validateStoreConfigArrayField(payload, "faqs", validateFaqItem) ||
    validateStoreConfigArrayField(payload, "teamMembers", validateTeamMemberItem) ||
    validateStoreConfigArrayField(payload, "testimonials", validateTestimonialItem) ||
    validateStoreConfigArrayField(payload, "businessHours", validateBusinessHoursItem) ||
    validateStoreConfigArrayField(payload, "holidays", validateHolidayItem) ||
    validateContactExtras(payload) ||
    validateStoreConfigArrayField(payload, "pickupPoints", validatePickupPointItem) ||
    validateStoreConfigArrayField(payload, "paymentMethods", validatePaymentMethodItem);
  if (arrayFieldError) {
    return sendError(res, 400, "VALIDATION_ERROR", arrayFieldError);
  }

  if (payload.homeDeliveryEnabled !== undefined && typeof payload.homeDeliveryEnabled !== "boolean") {
    return sendError(res, 400, "VALIDATION_ERROR", "homeDeliveryEnabled debe ser boolean.");
  }

  if (payload.lowStockAlerts !== undefined && typeof payload.lowStockAlerts !== "boolean") {
    return sendError(res, 400, "VALIDATION_ERROR", "lowStockAlerts debe ser boolean.");
  }
  if (payload.customerProofUpload !== undefined && typeof payload.customerProofUpload !== "boolean") {
    return sendError(res, 400, "VALIDATION_ERROR", "customerProofUpload debe ser boolean.");
  }

  if (payload.orderNotifications !== undefined) {
    const value = payload.orderNotifications;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return sendError(res, 400, "VALIDATION_ERROR", "orderNotifications debe ser un objeto.");
    }
    // Las claves que no vengan quedan encendidas (default del esquema).
    req.body.orderNotifications = Object.fromEntries(
      ORDER_NOTIFICATION_KEYS.map((key) => [key, value[key] === undefined ? true : Boolean(value[key])])
    );
  }

  return next();
};

function registerRoutes(app, ctx) {
  const { mongooseConnection, verifyToken, sendError, resolveLiveMetricSources } = ctx;
  const StoreConfig = getOrCreateModel(mongooseConnection, "StoreConfig", storeConfigSchema);

  const router = express.Router();
  // Permisos por tienda (lib/permissions.js).
  const canManage = createModuleAuthorizer({ mongooseConnection, sendError }).authorizeModule("storeConfig");

  router.get("/public", async (req, res) => {
    try {
      const config = await StoreConfig.findOne({ singletonKey: "default", isActive: true }).lean();
      if (!config) {
        return sendError(res, 404, "STORE_CONFIG_NOT_FOUND", "Configuración de tienda no encontrada.");
      }
      config.metrics = await resolveLiveMetrics(config.metrics, resolveLiveMetricSources);
      // Datos bancarios (CLABE) — nunca se exponen en el endpoint público, a
      // diferencia de legalIdentity. Se envían al comprador por correo desde
      // el servidor (ver modules/orders.js), no vía este endpoint.
      delete config.speiPayment;
      // Configuración interna de correos, no le sirve al storefront.
      delete config.orderNotifications;
      delete config.lowStockAlerts;
      delete config.pricing;
      // La ubicación de la bodega es privada: el storefront pregunta la
      // distancia a GET /api/orders/public/shipping-quote. De la cobertura
      // solo sale lo que el cliente necesita ver (radio y tarifas), y solo si
      // está activa.
      if (config.shipping) {
        const coverage = config.shipping.coverage;
        delete config.shipping.coverage;
        if (coverage?.enabled) {
          config.shipping.coverage = { enabled: true, maxRadiusKm: coverage.maxRadiusKm, tiers: coverage.tiers || [] };
        }
      }
      // Entrega y pago: solo lo activo (y los métodos por default si la
      // tienda no ha configurado ninguno), con la forma que usa el checkout.
      Object.assign(config, publicCheckoutOptions(config));
      return res.status(200).json(sanitizeDoc(config));
    } catch (error) {
      return sendError(res, 500, "INTERNAL_SERVER_ERROR", "Error al consultar configuración de tienda.");
    }
  });

  router.get("/", verifyToken, canManage, async (req, res) => {
    try {
      const config = await StoreConfig.findOne({ singletonKey: "default" }).lean();
      if (!config) {
        return sendError(res, 404, "STORE_CONFIG_NOT_FOUND", "Configuración de tienda no encontrada.");
      }
      return res.status(200).json(sanitizeDoc(config));
    } catch (error) {
      return sendError(res, 500, "INTERNAL_SERVER_ERROR", "Error al consultar configuración de tienda.");
    }
  });

  router.put("/", verifyToken, canManage, validateStoreConfigPayload(sendError), async (req, res) => {
    try {
      const allowedFields = [
        "storeName", "storeSlug", "contactEmail", "contactPhone", "logoUrl", "theme", "homeBlocks",
        "isActive", "socialLinks", "legalIdentity", "speiPayment", "maxUnitsPerProduct", "shipping", "pricing", "orderNotifications", "lowStockAlerts", "customerProofUpload", "homeDeliveryEnabled", "pickupPoints",
        "paymentMethods", "heroSlides", "metrics", "commands", "services",
        "pricingPlans", "commonPlanChecks", "faqs", "teamMembers", "testimonials",
        "businessHours", "holidays", "location", "whatsappButton", ...LEGAL_TEXT_FIELDS,
      ];

      const updateData = {};
      for (const key of allowedFields) {
        if (req.body[key] !== undefined) updateData[key] = req.body[key];
      }
      // `shipping` se escribe campo por campo: un payload sin `coverage` (un
      // admin anterior a la cobertura) no borra la que ya estaba guardada.
      if (updateData.shipping) {
        for (const [field, value] of Object.entries(updateData.shipping)) updateData[`shipping.${field}`] = value;
        delete updateData.shipping;
      }

      if (Object.keys(updateData).length === 0) {
        return sendError(res, 400, "NO_UPDATE_FIELDS", "No se enviaron datos para actualizar.");
      }

      const updated = await StoreConfig.findOneAndUpdate(
        { singletonKey: "default" },
        { $set: updateData, $setOnInsert: { singletonKey: "default" } },
        { upsert: true, returnDocument: "after", runValidators: true }
      );

      return res.status(200).json({
        message: "Configuración de tienda actualizada correctamente.",
        storeConfig: sanitizeDoc(updated),
      });
    } catch (error) {
      if (error?.code === 11000) {
        return sendError(res, 409, "STORE_CONFIG_DUPLICATE", "Conflicto de unicidad en configuración de tienda.");
      }
      return handleMongooseError(sendError, res, error, "Error al actualizar configuración de tienda.");
    }
  });

  app.use("/api/store-config", router);
}

module.exports = {
  name: "storeConfig",
  registerRoutes,
  models: { StoreConfig: storeConfigSchema },
};
