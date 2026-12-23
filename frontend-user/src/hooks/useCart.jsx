// src/hooks/useCart.jsx
//
// Carrito de la tienda. Estado en memoria + espejo en localStorage para que
// sobreviva a recargas y navegación. El checkout (submitOrder) sí llega al
// backend real — POST /api/orders/public (packages/core-api/modules/orders.js,
// mergeado desde feature-store-mods) — precios y disponibilidad se recalculan
// server-side, este hook nunca los manda.
//
// Con sesión, además, el carrito se guarda en el servidor (GET/PUT /api/cart,
// packages/core-api/modules/cart.js) para que sobreviva entre dispositivos y
// para el correo de carrito abandonado (ver "Sincronización" más abajo).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../utils/apiClient';
import { getAuthHeader, useAuth } from './useAuth';
import { useStoreConfig } from './useStoreConfig';
import { normalizeApiProduct } from './useProducts';

const STORAGE_KEY = 'store.cart.v1';
// De quién es el carrito del navegador y si tiene cambios sin guardar en el
// servidor: { owner: userId | null, dirty: boolean }.
const SYNC_KEY = 'store.cart.sync.v1';
const SYNC_DELAY_MS = 1000;

// Envío según StoreConfig.shipping (lo configura el admin en "Ventas y
// pagos"), mismo cálculo que packages/core-api/lib/shipping.js: si la tienda
// cobra envío se cobra `cost`, salvo que el subtotal (ya con descuentos)
// llegue a `freeFrom`. Sin configuración (o mientras carga) no se cobra, igual
// que el backend. Aquí se asume entrega a domicilio; "recoger en tienda" (sin
// envío) se elige en el checkout y el backend recalcula.
// `coverage` (cobertura por distancia; null si la tienda no la usa): la tarifa
// depende de la ubicación del cliente y la da GET /api/orders/public/
// shipping-quote (useShippingQuote) — hasta tenerla, el envío a domicilio
// queda "por calcular". El recargo por pieza (shippingSurcharge × cantidad)
// se suma aunque haya envío gratis.
const shippingSettingsOf = (config) => {
  const shipping = config?.shipping || {};
  const cost = Number(shipping.cost);
  const freeFrom = Number(shipping.freeFrom);
  const coverage = shipping.coverage?.enabled
    ? { maxRadiusKm: Number(shipping.coverage.maxRadiusKm) || null, tiers: shipping.coverage.tiers || [] }
    : null;
  return {
    shippingEnabled: Boolean(shipping.enabled) && (cost > 0 || Boolean(coverage?.tiers.length)),
    shippingCost: cost > 0 ? cost : 0,
    freeShippingFrom: freeFrom > 0 ? freeFrom : null,
    coverage,
  };
};

const CartContext = createContext(null);

// `options` es un mapa { nombreDeGrupo: valorElegido } (ver useProducts.js —
// "Presentación", "Molienda", lo que sea que traiga el producto). Se ordena
// por nombre de grupo para que la misma combinación siempre arme la misma key
// sin importar en qué orden vinieron las entradas del objeto.
const optionsKey = (options) =>
  Object.entries(options || {})
    .filter(([, value]) => value)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}:${value}`)
    .join(',');

const lineKey = (id, options) => `${id}|${optionsKey(options) || '—'}`;

export const formatOptions = (options) =>
  Object.entries(options || {})
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${value}`)
    .join(' · ');

// Precio anterior de un producto, solo si de verdad es mayor al actual.
const compareAtOf = (product) => {
  const compare = Number(product?.compareAtPrice);
  return compare > Number(product?.price) ? compare : undefined;
};

// Límites de compra de un producto o de una línea de la canasta, calculados
// por el backend (GET /api/products/public): `purchaseLimit` = tope por pedido
// que configura el admin (más que eso es mayoreo, por contacto; null = sin
// tope) y `maxQty` = min(existencias, purchaseLimit). Sin datos (catálogo de
// muestra, líneas viejas) no se limita — el checkout vuelve a validar.
export const purchaseLimitOf = (item) => (Number(item?.purchaseLimit) > 0 ? Number(item.purchaseLimit) : null);
export const maxQtyOf = (item) => {
  const limit = purchaseLimitOf(item) ?? Infinity;
  const max = Number(item?.maxQty);
  return item?.maxQty != null && Number.isFinite(max) ? Math.max(0, Math.min(max, limit)) : limit;
};

// Unidades de un producto en la canasta, sumando todas sus líneas (el mismo
// producto en dos presentaciones cuenta junto, igual que en el backend).
const unitsIn = (lines, productId, exceptKey) =>
  lines
    .filter((l) => String(l.id) === String(productId) && l.key !== exceptKey)
    .reduce((sum, l) => sum + l.qty, 0);

// Igual, pero solo de una variante (cada variante tiene su propio inventario).
const unitsInVariant = (lines, productId, variantId, exceptKey) =>
  lines
    .filter((l) => String(l.id) === String(productId) && String(l.variantId) === String(variantId) && l.key !== exceptKey)
    .reduce((sum, l) => sum + l.qty, 0);

// Cuánto más cabe de un producto, variante o línea. Mismas reglas que el
// backend (packages/core-api/modules/orders.js#checkPublicQuantities): el tope
// por pedido (`purchaseLimit`) suma todas las líneas del producto, y las
// existencias (`maxQty`) cuentan por variante si la hay — si no, por producto.
// `item.variantId` lo traen las líneas y el "vendible" de la ficha
// (useProductDetail).
const capsOf = (lines, item, exceptKey) => {
  const purchaseLimit = purchaseLimitOf(item);
  const productUnits = unitsIn(lines, item.id, exceptKey);
  const ownUnits = item.variantId ? unitsInVariant(lines, item.id, item.variantId, exceptKey) : productUnits;
  const max = maxQtyOf(item);
  const room = Math.min(max - ownUnits, (purchaseLimit ?? Infinity) - productUnits);
  return { max, purchaseLimit, units: ownUnits, room: Math.max(0, room) };
};

// Ahorro de una línea de la canasta (precio anterior − actual) × cantidad.
export const lineSavingOf = (line) =>
  line?.compareAtPrice > line?.price ? (line.compareAtPrice - line.price) * line.qty : 0;

// Renglón de la canasta para un producto (normalizado, ver
// useProducts.js#normalizeApiProduct), con su variante si la hay.
const buildLine = (product, qty, options = {}, variant = null) => {
  const sellable = variant
    ? { ...product, price: variant.price, compareAtPrice: variant.compareAtPrice, maxQty: variant.maxQty, image: variant.image || product.image }
    : product;
  return {
    key: lineKey(product.id, options),
    id: product.id,
    ...(variant ? { variantId: variant.id } : {}),
    name: product.name,
    meta: product.meta || '',
    category: product.category,
    image: sellable.image || '',
    price: Number(sellable.price),
    compareAtPrice: compareAtOf(sellable),
    maxQty: sellable.maxQty,
    purchaseLimit: sellable.purchaseLimit,
    shippingSurcharge: Number(product.shippingSurcharge) > 0 ? Number(product.shippingSurcharge) : 0,
    options,
    qty,
  };
};

// ---- Sincronización con el servidor (solo con sesión) ----
// Solo se guardan productos reales (id de Mongo): las líneas del catálogo de
// muestra y las de opciones sin variante se quedan en el navegador.
const isSyncable = (line) => /^[a-f0-9]{24}$/i.test(String(line.id)) && (line.variantId || !optionsKey(line.options));
const toPayloadItems = (lines) =>
  lines.filter(isSyncable).map((l) => ({ product: l.id, variant: l.variantId || null, quantity: l.qty }));

// Renglones del servidor → líneas de la canasta (el servidor ya trae el
// producto como el catálogo público).
const linesFromServer = (items) =>
  (items || [])
    .map((item) => {
      const product = normalizeApiProduct(item.product);
      if (!item.variant) return buildLine(product, item.quantity, {});
      const variant = product.variants.find((v) => String(v.id) === String(item.variant));
      if (!variant) return null;
      const options = Object.fromEntries((product.options || []).map((o, i) => [o.name, variant.optionValues[i]]));
      return buildLine(product, item.quantity, options, variant);
    })
    .filter(Boolean);

// Une el carrito del navegador con el guardado: mismas líneas suman
// cantidades sin pasar de los topes (capsOf).
const mergeLines = (serverLines, localLines) => {
  let merged = [...serverLines];
  for (const local of localLines) {
    const existing = merged.find((l) => l.key === local.key);
    const room = capsOf(merged, existing || local).room;
    const add = Math.min(local.qty, room);
    if (existing) merged = merged.map((l) => (l.key === local.key ? { ...l, qty: l.qty + add } : l));
    else if (add > 0) merged = [...merged, { ...local, qty: add }];
  }
  return merged;
};

const readSync = () => {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY)) || { owner: null, dirty: false };
  } catch {
    return { owner: null, dirty: false };
  }
};
const writeSync = (value) => {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify(value));
  } catch {
    // sin persistencia: la sincronización sigue en memoria
  }
};

const readStored = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const CartProvider = ({ children }) => {
  const [lines, setLines] = useState(readStored);
  const { config } = useStoreConfig();
  const { shippingEnabled, shippingCost, freeShippingFrom, coverage } = useMemo(() => shippingSettingsOf(config), [config]);
  // Panel lateral de la canasta (CartDrawer): estado de UI compartido para que
  // la barra, las tarjetas y la ficha lo abran.
  const [isCartOpen, setIsCartOpen] = useState(false);
  const openCart = useCallback(() => setIsCartOpen(true), []);
  const closeCart = useCallback(() => setIsCartOpen(false), []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // Modo privado / almacenamiento lleno — el carrito sigue en memoria.
    }
  }, [lines]);

  // Nunca deja pasar del tope (capsOf): lo que no cabe simplemente no se
  // agrega. Con `variant` (producto con variantes, ver useProducts.js#variantFor)
  // la línea lleva el precio, la imagen y las existencias de esa variante.
  const addItem = useCallback((product, qty = 1, options = {}, variant = null) => {
    const key = lineKey(product.id, options);
    const sellable = variant
      ? {
          ...product,
          variantId: variant.id,
          price: variant.price,
          compareAtPrice: variant.compareAtPrice,
          maxQty: variant.maxQty,
          image: variant.image || product.image,
        }
      : product;
    // (buildLine arma la línea nueva con estos mismos datos.)
    setLines((prev) => {
      const toAdd = Math.min(qty, capsOf(prev, sellable).room);
      if (toAdd <= 0) return prev;
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        // Se refrescan el precio anterior y los topes por si la línea venía
        // de antes de guardarlos (o cambiaron el descuento o el inventario).
        return prev.map((l) =>
          l.key === key
            ? {
                ...l,
                qty: l.qty + toAdd,
                price: Number(sellable.price),
                compareAtPrice: compareAtOf(sellable),
                maxQty: sellable.maxQty,
                purchaseLimit: sellable.purchaseLimit,
              }
            : l
        );
      }
      return [...prev, buildLine(product, toAdd, options, variant)];
    });
  }, []);

  const setQty = useCallback((key, qty) => {
    setLines((prev) =>
      prev
        .map((l) =>
          l.key === key
            ? { ...l, qty: Math.max(0, Math.min(qty, capsOf(prev, l, l.key).room)) }
            : l
        )
        .filter((l) => l.qty > 0)
    );
  }, []);

  // Cuánto más se puede agregar de un producto (o línea) y por qué se topa:
  // `reason` es 'stock' si lo limita el inventario y 'wholesale' si llegó al
  // tope por pedido (la UI ofrece contacto como cliente mayorista). Sin tope
  // ni existencias conocidas, `max`/`remaining` son Infinity.
  const limitOf = useCallback(
    (item) => {
      const { max, purchaseLimit, units, room } = capsOf(lines, item);
      return {
        max,
        purchaseLimit,
        units,
        remaining: room,
        reason: purchaseLimit && max >= purchaseLimit ? 'wholesale' : 'stock',
      };
    },
    [lines]
  );

  const removeItem = useCallback((key) => {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }, []);

  // Lo guardado en el servidor que hoy no se puede comprar (agotado,
  // inactivo): no se muestra, pero se reenvía en cada guardado para no
  // perderlo (reaparece si vuelve a haber existencias). Vaciar la canasta (p.
  // ej. al terminar un pedido) lo descarta.
  const serverUnavailableRef = useRef([]);

  const clear = useCallback(() => {
    serverUnavailableRef.current = [];
    setLines([]);
  }, []);

  // ---- Sincronización con el servidor ----
  // Al iniciar sesión (o al cargar la página ya con sesión) se lee el carrito
  // guardado:
  //   - si el del navegador era de nadie (o de otra cuenta): se unen
  //     (cantidades sumadas respetando topes) y se guarda;
  //   - si ya era de esta cuenta: manda el servidor (pudo cambiar en otro
  //     dispositivo), salvo que hubiera cambios locales sin guardar.
  // Después, cada cambio se guarda a los SYNC_DELAY_MS del último. Al cerrar
  // sesión se vacía la canasta del navegador (sigue guardada en la cuenta).
  const { isAuthenticated, user, sessionExpired } = useAuth();
  const userId = isAuthenticated ? String(user?._id || '') : '';
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const syncReadyRef = useRef(false);

  const pushToServer = useCallback(async (currentLines) => {
    const items = [...toPayloadItems(currentLines), ...serverUnavailableRef.current.map((u) => ({ ...u, quantity: u.quantity || 1 }))];
    const data = await apiFetch('/api/cart', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ items }),
    });
    writeSync({ owner: userId, dirty: false });
    return data;
  }, [userId]);

  useEffect(() => {
    syncReadyRef.current = false;
    const sync = readSync();
    if (!userId) {
      // Se cerró la sesión con una canasta de cuenta: se limpia el navegador.
      // Si la sesión VENCIÓ (no la cerró el cliente), la canasta se queda: al
      // volver a entrar con la misma cuenta se guarda tal cual (sin duplicar).
      if (sync.owner && !sessionExpired) {
        serverUnavailableRef.current = [];
        setLines([]);
        writeSync({ owner: null, dirty: false });
      }
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch('/api/cart', { headers: getAuthHeader() });
        if (cancelled) return;
        const serverLines = linesFromServer(data.items);
        // Cantidades de lo no disponible: las del carrito guardado no vienen en
        // `unavailable`, así que se conserva 1 (solo importa no perderlo).
        serverUnavailableRef.current = (data.unavailable || []).map((u) => ({ product: u.product, variant: u.variant, quantity: 1 }));
        const local = linesRef.current;
        const localOnly = local.filter((l) => !isSyncable(l));
        if (sync.owner === userId && !sync.dirty) {
          setLines([...serverLines, ...localOnly]);
          writeSync({ owner: userId, dirty: false });
        } else {
          const base = sync.owner === userId ? [] : serverLines;
          const merged = mergeLines(base, local.filter(isSyncable));
          setLines([...merged, ...localOnly]);
          await pushToServer(merged);
        }
        if (!cancelled) syncReadyRef.current = true;
      } catch {
        // Sin conexión o sesión vencida: la canasta sigue en el navegador y se
        // intenta de nuevo en la siguiente carga.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      // Sesión vencida con canasta de cuenta: lo que cambie mientras tanto se
      // guarda al volver a iniciar sesión.
      const sync = readSync();
      if (sync.owner && sessionExpired) writeSync({ ...sync, dirty: true });
      return undefined;
    }
    if (!syncReadyRef.current) return undefined;
    writeSync({ owner: userId, dirty: true });
    const timer = setTimeout(() => {
      pushToServer(linesRef.current).catch(() => {
        // queda "dirty": se reintenta en la siguiente carga
      });
    }, SYNC_DELAY_MS);
    return () => clearTimeout(timer);
  }, [lines, userId, pushToServer, sessionExpired]);

  // Cantidad y ajuste de la línea SIN opciones de un producto — para el
  // selector +/− de las tarjetas de la tienda (ProductCard). Un producto con
  // opciones se agrega desde su ficha, con su propia línea por combinación.
  const qtyOf = useCallback(
    (productId) => lines.find((l) => l.key === lineKey(productId, {}))?.qty || 0,
    [lines]
  );

  const setProductQty = useCallback(
    (product, qty) => {
      const key = lineKey(product.id, {});
      if (lines.some((l) => l.key === key)) setQty(key, qty);
      else if (qty > 0) addItem(product, qty, {});
    },
    [lines, setQty, addItem]
  );

  // Envía el pedido real al storefront público. `items` es uno por renglón
  // del carrito (no se agrupan por producto): dos líneas del mismo producto con
  // distinta presentación/opción llegan como dos entradas con el mismo
  // `product` — el backend las factura por separado, que es justo lo que son.
  // Las líneas de un producto con variantes mandan su `variant` (el backend
  // toma de ahí precio y existencias, y guarda la variante en el pedido). Las
  // opciones sin variante (catálogo de muestra) no tienen campo en
  // Order.items, así que van resumidas en `notes` para que la tienda sepa qué
  // preparar de cada línea.
  // `deliveryMethod` ("shipping" | "pickup"), `pickupPointId` y
  // `paymentMethod` (id de StoreConfig.paymentMethods) los elige el checkout
  // (useCheckout.js); el backend los valida contra la configuración de la
  // tienda y recalcula envío y total.
  const submitOrder = useCallback(
    async ({
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      deliveryMethod,
      pickupPointId,
      paymentMethod,
      notes,
      couponCode,
    }) => {
      const linesWithOptions = lines.filter((l) => !l.variantId && optionsKey(l.options));
      const optionsNote = linesWithOptions.length
        ? `Detalle por producto — ${linesWithOptions
            .map((l) => `${l.name} ×${l.qty}: ${formatOptions(l.options)}`)
            .join('; ')}.`
        : '';

      const payload = {
        customerName,
        customerEmail,
        deliveryMethod,
        paymentMethod,
        items: lines.map((l) => ({ product: l.id, ...(l.variantId ? { variant: l.variantId } : {}), quantity: l.qty })),
      };
      if (customerPhone) payload.customerPhone = customerPhone;
      if (deliveryMethod === 'pickup' && pickupPointId) payload.pickupPointId = pickupPointId;
      // El backend vuelve a validar el cupón y calcula el descuento él mismo.
      if (couponCode) payload.couponCode = couponCode;
      // La dirección solo va con envío a domicilio.
      if (deliveryMethod !== 'pickup' && shippingAddress) payload.shippingAddress = shippingAddress;
      // Notas del cliente + el detalle de opciones por producto (Order.items
      // no tiene campo para las opciones, ver arriba).
      const allNotes = [String(notes || '').trim(), optionsNote].filter(Boolean).join('\n\n');
      if (allNotes) payload.notes = allNotes.slice(0, 1000);

      // Bearer opcional: si hay sesión, el backend vincula el pedido a la
      // cuenta (packages/core-api/modules/orders.js#attachOptionalCustomer);
      // sin token, con uno vencido/inválido, o si el usuario nunca inició
      // sesión (p.ej. solo se registró, que no deja token porque falta
      // verificar el correo), el pedido se crea igual como invitado, sin
      // error.
      const data = await apiFetch('/api/orders/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
        body: JSON.stringify(payload),
      });
      // `accessToken`: el orderAccessToken del pedido, para que la confirmación
      // lleve a la página del pedido (/pedido/:id) aunque sea invitado.
      return { ...data.order, accessToken: data.orderAccessToken };
    },
    [lines]
  );

  const value = useMemo(() => {
    const count = lines.reduce((sum, l) => sum + l.qty, 0);
    const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    // Ahorro por descuentos (precio anterior − actual) y el subtotal a precio
    // regular, para mostrarlos en la canasta y el checkout.
    const savings = lines.reduce((sum, l) => sum + lineSavingOf(l), 0);
    // Envío asumiendo entrega a domicilio; recoger en punto de venta es 0
    // (ver shippingFor).
    // Con cupón, `itemsTotal` es el subtotal ya menos el descuento: la meta de
    // envío gratis se mide contra él, igual que en el backend
    // (packages/core-api/modules/orders.js#POST /public).
    // Recargo de envío por pieza de las líneas (líneas guardadas antes de que
    // existiera el campo cuentan 0; el backend recalcula de todos modos).
    const surcharge = Math.round(lines.reduce((sum, l) => sum + (Number(l.shippingSurcharge) || 0) * l.qty, 0) * 100) / 100;
    // `baseCost`: la tarifa de la cotización por distancia (default `cost`).
    // `freeShipping` (cupón) y `freeFrom` quitan la tarifa, no el recargo.
    const shippingOf = (itemsTotal, { freeShipping = false, baseCost = shippingCost } = {}) => {
      if (!shippingEnabled || itemsTotal <= 0) return 0;
      const waived = freeShipping || Boolean(freeShippingFrom && itemsTotal >= freeShippingFrom);
      return (waived ? 0 : baseCost) + surcharge;
    };
    // Con cobertura, sin ubicación no se sabe la tarifa: null = por calcular.
    const shipping = coverage && shippingEnabled ? null : shippingOf(subtotal);
    return {
      lines,
      count,
      subtotal,
      shipping,
      total: subtotal + (shipping || 0),
      shippingFor: (deliveryMethod, { itemsTotal = subtotal, freeShipping = false, baseCost } = {}) =>
        deliveryMethod === 'pickup' ? 0 : shippingOf(itemsTotal, { freeShipping, ...(baseCost !== undefined ? { baseCost } : {}) }),
      surcharge,
      coverage,
      savings,
      regularSubtotal: subtotal + savings,
      // Config de envío: `freeShippingFrom` es null si nunca es gratis; la meta
      // "te faltan $X" solo tiene sentido con shippingEnabled && freeShippingFrom.
      shippingEnabled,
      shippingCost,
      freeShippingFrom,
      addItem,
      setQty,
      removeItem,
      clear,
      qtyOf,
      setProductQty,
      limitOf,
      submitOrder,
      isCartOpen,
      openCart,
      closeCart,
    };
  }, [lines, shippingEnabled, shippingCost, freeShippingFrom, coverage, addItem, setQty, removeItem, clear, qtyOf, setProductQty, limitOf, submitOrder, isCartOpen, openCart, closeCart]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart debe usarse dentro de <CartProvider>');
  return ctx;
};

export const formatMxn = (n) => `$${Number(n || 0).toLocaleString('es-MX')}`;
export const formatMxnLong = (n) => `${formatMxn(n)} MXN`;
