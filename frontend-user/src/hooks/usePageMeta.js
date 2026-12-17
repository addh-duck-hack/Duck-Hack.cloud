// src/hooks/usePageMeta.js
import { useEffect } from 'react';
import { canonicalUrl, fullTitle, robotsContent } from '../seo/pages';

// Busca (o crea) una etiqueta del <head> por selector.
const ensureTag = (selector, tagName, attrs) => {
  let tag = document.head.querySelector(selector);
  if (!tag) {
    tag = document.createElement(tagName);
    Object.entries(attrs).forEach(([k, v]) => tag.setAttribute(k, v));
    document.head.appendChild(tag);
  }
  return tag;
};

const setMeta = (attr, key, content) =>
  ensureTag(`meta[${attr}="${key}"]`, 'meta', { [attr]: key }).setAttribute('content', content);

/**
 * Pone en el <head> los metadatos de la página actual: title, description,
 * robots, canonical, Open Graph y Twitter. `page` es una entrada de
 * seo/pages.js (PAGES.x o NOT_FOUND_PAGE) — los mismos valores que el build
 * escribe en el HTML de cada ruta, así que al navegar dentro del sitio el
 * <head> queda igual que si se hubiera abierto esa URL directo.
 * `null` no toca nada (p. ej. mientras otra página decide qué pintar).
 */
export const usePageMeta = (page) => {
  useEffect(() => {
    if (!page) return;
    const title = fullTitle(page);
    const canonical = canonicalUrl(page);

    document.title = title;
    setMeta('name', 'description', page.description);
    setMeta('name', 'robots', robotsContent(page));
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', page.description);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', page.description);

    // Sin URL propia (404) no hay canonical: si no, Google lo tomaría como la
    // versión oficial de una URL que no existe.
    const link = document.head.querySelector('link[rel="canonical"]');
    if (canonical) {
      ensureTag('link[rel="canonical"]', 'link', { rel: 'canonical' }).setAttribute('href', canonical);
      setMeta('property', 'og:url', canonical);
    } else if (link) {
      link.remove();
    }
  }, [page]);
};
