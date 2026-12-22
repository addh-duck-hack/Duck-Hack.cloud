// src/hooks/usePageMeta.js
import { useEffect } from 'react';
import { useStoreConfig } from './useStoreConfig';

// Sin marca fija: el nombre sale de StoreConfig.storeName (Configurar tienda).
// Mientras carga, el título queda solo con el de la página.
const FALLBACK_TITLE = 'Tienda en línea';
const DEFAULT_DESCRIPTION =
  'Productos de club de precios —despensa, limpieza, mascotas y más— sin membresía y con entrega a domicilio el mismo día. Paga por transferencia o al recibir.';

const getMetaDescriptionTag = () => {
  let tag = document.querySelector('meta[name="description"]');
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('name', 'description');
    document.head.appendChild(tag);
  }
  return tag;
};

/**
 * Actualiza document.title y la meta description para la ruta actual — cada
 * página llama a este hook con su propio título/descripción (SEO por página).
 * Sin argumentos, usa el nombre de la tienda y la descripción por defecto (home).
 */
export const usePageMeta = (title, description = DEFAULT_DESCRIPTION) => {
  const { config } = useStoreConfig();
  const siteName = (config?.storeName || '').trim();

  useEffect(() => {
    if (title) document.title = siteName ? `${title} — ${siteName}` : title;
    else document.title = siteName || FALLBACK_TITLE;
    getMetaDescriptionTag().setAttribute('content', description);
  }, [title, description, siteName]);
};
