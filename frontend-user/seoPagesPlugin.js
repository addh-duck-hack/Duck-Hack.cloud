// seoPagesPlugin.js — plugin de Vite (solo en `vite build`).
//
// El storefront es una SPA: sin esto, toda URL recibía el mismo index.html con
// el título, la descripción y el canonical de la home, y Google veía
// /servicios, /precios, … como copias de "/" (canonical → "/"). Después del
// build este plugin:
//   1. escribe un HTML por página de src/seo/pages.js (build/servicios.html,
//      build/users/verify.html, …): el mismo index.html con su <title>,
//      description, robots, canonical, og:* y twitter:* ya puestos;
//   2. escribe build/404.html (noindex, sin canonical), que nginx sirve con
//      estado 404 a cualquier URL desconocida;
//   3. genera build/sitemap.xml con las páginas indexables.
// nginx.conf sirve /servicios → servicios.html (try_files $uri.html).
import fs from 'node:fs';
import path from 'node:path';
import {
  PAGES,
  NOT_FOUND_PAGE,
  SITE_URL,
  canonicalUrl,
  fullTitle,
  robotsContent,
} from './src/seo/pages.js';

const escapeAttr = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Reemplaza el content="…" de una etiqueta <meta> existente (puede ocupar
// varias líneas). Falla el build si la etiqueta no está en index.html: mejor
// enterarse aquí que publicar páginas con metadatos de la home.
const replaceMeta = (html, attr, key, value) => {
  const re = new RegExp(`(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`);
  if (!re.test(html)) throw new Error(`[seoPages] index.html no tiene <meta ${attr}="${key}" content="...">`);
  // Función de reemplazo (no string): el texto trae "$1,500" y en un string
  // de reemplazo "$1" se interpretaría como el grupo capturado.
  return html.replace(re, (_, open, close) => `${open}${escapeAttr(value)}${close}`);
};

const renderPage = (template, page) => {
  const title = fullTitle(page);
  const canonical = canonicalUrl(page);
  let html = template;
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeAttr(title)}</title>`);
  html = replaceMeta(html, 'name', 'description', page.description);
  html = replaceMeta(html, 'name', 'robots', robotsContent(page));
  html = replaceMeta(html, 'property', 'og:title', title);
  html = replaceMeta(html, 'property', 'og:description', page.description);
  html = replaceMeta(html, 'name', 'twitter:title', title);
  html = replaceMeta(html, 'name', 'twitter:description', page.description);
  if (canonical) {
    html = html.replace(/(<link rel="canonical" href=")[^"]*(")/, (_, open, close) => `${open}${canonical}${close}`);
    html = replaceMeta(html, 'property', 'og:url', canonical);
  } else {
    html = html.replace(/\s*<link rel="canonical" href="[^"]*"\s*\/?>/, '');
  }
  return html;
};

const buildSitemap = (pages) => {
  const urls = pages
    .map((page) => `  <url>\n    <loc>${canonicalUrl(page)}</loc>\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
};

export default function seoPagesPlugin() {
  let outDir;
  return {
    name: 'seo-pages',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const indexPath = path.join(outDir, 'index.html');
      const template = fs.readFileSync(indexPath, 'utf8');
      if (!template.includes('<link rel="canonical"')) {
        throw new Error('[seoPages] index.html no tiene <link rel="canonical">');
      }

      for (const page of Object.values(PAGES)) {
        const file = page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`;
        const target = path.join(outDir, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, renderPage(template, page));
      }
      fs.writeFileSync(path.join(outDir, '404.html'), renderPage(template, NOT_FOUND_PAGE));

      const indexable = Object.values(PAGES).filter((page) => !page.noindex);
      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), buildSitemap(indexable));

      console.log(
        `[seoPages] ${Object.keys(PAGES).length} páginas + 404.html; sitemap.xml con ${indexable.length} URLs de ${SITE_URL}`
      );
    },
  };
}
