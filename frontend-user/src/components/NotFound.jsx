import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { NOT_FOUND_PAGE } from '../seo/pages';
import './NotFound.css';

// 404 del sitio: cualquier ruta que no exista. Va dentro de AppShell (con menú
// y footer). nginx ya responde 404 a las rutas desconocidas (sirve 404.html,
// ver nginx.conf y el plugin seoPages de vite.config.js); además la página se
// marca `noindex` y sin canonical, por si se llega aquí navegando dentro del
// sitio o desde /clientes sin testimonios.
const NotFound = () => {
  usePageMeta(NOT_FOUND_PAGE);
  const location = useLocation();

  return (
    <section className="not-found">
      <span className="eyebrow">/404</span>
      <div className="not-found-code" aria-hidden="true">404</div>
      <h1 className="section-title">Página no encontrada</h1>
      <p className="not-found-path">
        <span className="not-found-prompt">$</span> cd {location.pathname}
        <br />
        <span className="not-found-error">bash: cd: {location.pathname}: No existe el archivo o el directorio</span>
      </p>
      <p className="section-sub">
        La dirección que buscas no existe o se movió. Revisa que esté bien escrita o elige a dónde quieres ir.
      </p>
      <div className="not-found-actions">
        <Link to="/" className="btn btn-solid">
          Ir al inicio
        </Link>
        <Link to="/servicios" className="btn">
          Ver servicios
        </Link>
        <Link to="/contacto" className="btn">
          Contacto
        </Link>
      </div>
    </section>
  );
};

export default NotFound;
