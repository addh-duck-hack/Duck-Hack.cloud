// src/hooks/useProducts.js
//
// Catálogo de la tienda: GET /api/products/public. Si el fetch falla o no
// hay productos, la lista queda vacía y la tienda muestra su aviso de "no hay
// productos" — sin catálogo de muestra, para que nunca se pueda pedir algo
// que no existe.
//
// Forma normalizada de cada producto:
//   { id, name, sku, description, price, compareAtPrice, category,
//     categorySlug, image, images, meta, options, variants, priceFrom }
//
// `category` es el NOMBRE de la categoría (el backend la manda poblada como
// { _id, name, slug }, ver packages/core-api/modules/categories.js): así la
// tienda agrupa, filtra (?categoria=) y pinta las migas igual que cuando era
// texto. `categorySlug` queda para lo que necesite el identificador.
//
// `options`: grupos `{ name, values }` que el cliente elige (Presentación,
// Tamaño, Color…) — ProductDetail.jsx pinta un <select> por grupo. Son las
// opciones de las variantes del producto (packages/core-api/lib/variants.js)
// y vienen con `variants`: cada combinación vendible con su id, precio,
// imagen y existencias propias (ver variantFor).
//
// Con variantes, `price` es el menor de las variantes disponibles y
// `priceFrom` indica que hay precios distintos ("Desde $X").
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../utils/apiClient';
import { resolveStoreImageUrl } from './useStoreConfig';

// Orden de capítulos en la tienda. Vacío: las categorías salen en el orden en
// que aparecen en el catálogo. Para fijar un orden, poner aquí sus nombres;
// las que no estén se muestran al final.
export const CATEGORY_ORDER = [];

// Capítulo de los productos sin categoría.
const UNCATEGORIZED = 'Otros';

export const normalizeApiProduct = (p) => {
  // Tope de compra que calcula el backend (GET /api/products/public):
  // maxQty = min(existencias, purchaseLimit); purchaseLimit null = la tienda
  // no puso tope. Sin esos campos quedan undefined y useCart no limita.
  const purchaseLimit = Number(p.purchaseLimit) > 0 ? Number(p.purchaseLimit) : undefined;
  const maxQty = Number.isFinite(Number(p.maxQty)) && p.maxQty !== null ? Number(p.maxQty) : undefined;
  // images[] completo para la galería de ProductDetail.jsx; `image` (la
  // primera) se conserva para todo lo que solo necesita una miniatura
  // (Shop.jsx, líneas del carrito).
  const images = Array.isArray(p.images) ? p.images.map(resolveStoreImageUrl).filter(Boolean) : [];
  return {
    id: p._id || p.id,
    sku: p.sku,
    name: p.name,
    description: p.description || '',
    price: Number(p.price),
    compareAtPrice: p.compareAtPrice != null ? Number(p.compareAtPrice) : undefined,
    category: (typeof p.category === 'string' ? p.category : p.category?.name) || UNCATEGORIZED,
    categorySlug: typeof p.category === 'object' && p.category ? p.category.slug : undefined,
    image: images[0] || '',
    images,
    // Especificaciones "Nombre: valor" del admin (Product.attributes), en su
    // orden. Se descartan entradas incompletas por si llega algo a medias.
    attributes: Array.isArray(p.attributes)
      ? p.attributes
          .map((a) => ({ name: String(a?.name || '').trim(), value: String(a?.value || '').trim() }))
          .filter((a) => a.name && a.value)
      : [],
    maxQty,
    purchaseLimit,
    // Reseñas aprobadas (las calcula el backend al moderar, modules/reviews.js).
    ratingAvg: Number(p.ratingAvg) || 0,
    ratingCount: Number(p.ratingCount) || 0,
    // Recargo de envío por pieza (Product.shippingSurcharge, ver useCart).
    shippingSurcharge: Number(p.shippingSurcharge) > 0 ? Number(p.shippingSurcharge) : 0,
    meta: p.meta,
    ...normalizeVariants(p, images),
  };
};

// Variantes del backend (GET /api/products/public: solo las activas, las
// agotadas con inStock false). Sin variantes, `options` queda vacío.
const normalizeVariants = (p, productImages) => {
  const variants = Array.isArray(p.variants)
    ? p.variants.map((v) => ({
        id: v._id,
        sku: v.sku,
        optionValues: Array.isArray(v.optionValues) ? v.optionValues : [],
        label: v.label || '',
        price: Number(v.price),
        compareAtPrice: v.compareAtPrice != null ? Number(v.compareAtPrice) : undefined,
        image: v.image ? resolveStoreImageUrl(v.image) : productImages[0] || '',
        inStock: Boolean(v.inStock),
        maxQty: Number.isFinite(Number(v.maxQty)) ? Number(v.maxQty) : 0,
      }))
    : [];
  if (variants.length === 0) return { options: [], variants: [] };

  const options = (p.options || [])
    .filter((o) => o?.name && Array.isArray(o.values) && o.values.length)
    .map((o) => ({ name: o.name, values: o.values }));
  const min = Number(p.priceRange?.min);
  const max = Number(p.priceRange?.max);
  return {
    options,
    variants,
    ...(Number.isFinite(min) ? { price: min, compareAtPrice: undefined, priceFrom: Number.isFinite(max) && max > min } : {}),
  };
};

// Variante que corresponde a lo elegido ({ nombreDeGrupo: valor }), o null si
// el producto no tiene variantes o la combinación no existe.
export const variantFor = (product, selectedOptions) => {
  if (!product?.variants?.length) return null;
  const values = (product.options || []).map((o) => selectedOptions?.[o.name]);
  return product.variants.find((v) => v.optionValues.every((value, i) => value === values[i])) || null;
};

export const groupByCategory = (products) => {
  const seen = new Set(products.map((p) => p.category));
  const order = [...CATEGORY_ORDER.filter((c) => seen.has(c)), ...[...seen].filter((c) => !CATEGORY_ORDER.includes(c))];
  return order.map((category) => ({ category, items: products.filter((p) => p.category === category) }));
};

export const useProducts = () => {
  const [state, setState] = useState({ products: [], isLoading: true });

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/products/public')
      .then((data) => {
        if (cancelled) return;
        const items = (data?.items || data || []).map(normalizeApiProduct).filter((p) => p.name && p.price >= 0);
        setState({ products: items, isLoading: false });
      })
      .catch(() => {
        if (!cancelled) setState({ products: [], isLoading: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
};

// Toma `count` elementos al azar sin repetir (Fisher–Yates parcial).
export const pickRandom = (list, count) => {
  const pool = [...list];
  const picked = [];
  while (pool.length > 0 && picked.length < count) {
    const index = Math.floor(Math.random() * pool.length);
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked;
};

// Selección al azar del catálogo (bloques "También te puede interesar" y
// destacados de Inicio). `excludeId` saca el producto que se está viendo. Se
// vuelve a sortear solo si cambia el catálogo o el excluido, no en cada
// render, para que las tarjetas no "salten" solas.
export const useRandomProducts = (count = 4, excludeId = null) => {
  const { products, isLoading } = useProducts();
  const picks = useMemo(
    () => pickRandom(products.filter((p) => String(p.id) !== String(excludeId)), count),
    [products, count, excludeId]
  );
  return { products: picks, isLoading };
};

// Relacionados de un producto: primero de su misma categoría (sin él mismo) y,
// si no alcanzan, se completa al azar con otros. Recibe el catálogo ya cargado
// (no vuelve a pedirlo) y sortea una vez por producto/catálogo para que no
// "salten" al re-renderizar.
export const useRelatedProducts = (products, product, count = 4) => {
  const related = useMemo(() => {
    if (!product) return [];
    const others = products.filter((p) => String(p.id) !== String(product.id));
    const sameCategory = pickRandom(others.filter((p) => p.category === product.category), count);
    if (sameCategory.length >= count) return sameCategory;
    const pickedIds = new Set(sameCategory.map((p) => String(p.id)));
    const filler = pickRandom(others.filter((p) => !pickedIds.has(String(p.id))), count - sameCategory.length);
    return [...sameCategory, ...filler];
  }, [products, product, count]);
  return related;
};

export const useProduct = (id) => {
  const { products, isLoading } = useProducts();
  const product = useMemo(() => products.find((p) => String(p.id) === String(id)) || null, [products, id]);
  return { product, products, isLoading };
};
