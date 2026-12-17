// src/seo/pages.js
//
// Fuente única de los metadatos SEO de cada página pública. La usan:
//   - hooks/usePageMeta.js, que en el navegador actualiza <title>, description,
//     canonical, Open Graph y robots al navegar;
//   - el plugin `seoPages` de vite.config.js, que en el build escribe un HTML
//     por ruta (build/servicios.html, …) con esas mismas etiquetas ya puestas
//     —para que Google, WhatsApp, Facebook, etc. las lean sin ejecutar JS— y
//     genera build/sitemap.xml.
// JS plano (sin JSX ni imports del navegador) porque también lo importa Node.
//
// Al agregar una página pública: agrégala aquí, llama a usePageMeta(PAGES.x)
// en su componente y el sitemap y su HTML se generan solos en el build.

export const SITE_URL = 'https://duck-hack.cloud';
export const SITE_NAME = 'Duck-Hack';

const DEFAULT_DESCRIPTION =
  'Hosting, desarrollo web, apps nativas y servicios en la nube a la medida de tu negocio. Sitios web desde $1,500 MXN y hosting desde $250 MXN/mes, con soporte técnico en español.';

/**
 * path: ruta del BrowserRouter (sin barra final).
 * title: sin el sufijo " — Duck-Hack" (se agrega en fullTitle); null = título de la home.
 * noindex: páginas que no deben aparecer en Google (quedan fuera del sitemap).
 */
export const PAGES = {
  inicio: {
    path: '/',
    title: null,
    description: DEFAULT_DESCRIPTION,
  },
  servicios: {
    path: '/servicios',
    title: 'Servicios de Diseño, Desarrollo y Hosting',
    description:
      'Diseño web, desarrollo web, apps nativas, imagen corporativa, hosting y servicios en la nube. Seis servicios, un mismo equipo.',
  },
  precios: {
    path: '/precios',
    title: 'Precios de Sitios Web y Hosting',
    description:
      'Sitio para tu negocio desde $1,500 MXN, sitio de noticias en WordPress desde $3,000 MXN y hosting desde $250 MXN al mes. Soporte técnico en español.',
  },
  nosotros: {
    path: '/nosotros',
    title: 'Quiénes Somos',
    description:
      'Conoce al equipo de Duck-Hack: más de 5 años de experiencia en desarrollo web y hosting para negocios en México.',
  },
  clientes: {
    path: '/clientes',
    title: 'Clientes',
    description: 'Negocios que ya confían su presencia en línea al hosting y desarrollo web de Duck-Hack.',
  },
  contacto: {
    path: '/contacto',
    title: 'Contacto',
    description:
      'Contáctanos por WhatsApp o correo electrónico. Respondemos en español, directo desde nuestro equipo.',
  },
  avisoLegal: {
    path: '/legal-notice',
    title: 'Aviso Legal',
    description: 'Identificación de la empresa, condiciones de uso y demás términos legales de Duck-Hack.',
  },
  privacidad: {
    path: '/privacy-policy',
    title: 'Aviso de Privacidad',
    description: 'Cómo Duck-Hack recaba, usa y protege los datos personales de clientes, proveedores y usuarios.',
  },
  login: {
    path: '/login',
    title: 'Iniciar sesión',
    description: 'Accede a tu cuenta de Duck-Hack.',
    noindex: true,
  },
  registro: {
    path: '/register',
    title: 'Crear cuenta',
    description: 'Crea tu cuenta de Duck-Hack.',
    noindex: true,
  },
  verificar: {
    path: '/users/verify',
    title: 'Verificar cuenta',
    description: 'Verificación de tu cuenta de Duck-Hack.',
    noindex: true,
  },
};

// Página 404: no tiene ruta propia (es cualquier URL desconocida), nunca se indexa.
export const NOT_FOUND_PAGE = {
  path: null,
  title: 'Página no encontrada',
  description: 'La página que buscas no existe o se movió.',
  noindex: true,
};

export const fullTitle = (page) =>
  page.title ? `${page.title} — ${SITE_NAME}` : `${SITE_NAME} — Hosting, Desarrollo Web y Apps a la Medida`;

// Las páginas noindex no declaran canonical (señales contradictorias para Google).
export const canonicalUrl = (page) => (page.path && !page.noindex ? `${SITE_URL}${page.path}` : null);

export const robotsContent = (page) => (page.noindex ? 'noindex, follow' : 'index, follow');
