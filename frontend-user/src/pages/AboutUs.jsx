// src/pages/AboutUs.jsx — ruta /nosotros: qué es el servicio, lo que hacemos
// (StoreConfig.services) y el equipo (StoreConfig.teamMembers). Las dos
// secciones del admin se ocultan solas si no hay nada capturado. Sin nombre de
// tienda ni marca en el texto: eso sale del admin.
import React from 'react';
import { usePageMeta } from '../hooks/usePageMeta';
import PageIntro from '../components/PageIntro';
import ServicesGrid from '../components/ServicesGrid';
import TeamSection from '../components/TeamSection';

const INTRO_PARAGRAPHS = [
  'Nacimos para acercar los productos de club de precios a quienes no tienen uno cerca. Hacemos el viaje por ti: compramos, revisamos cada pieza y te la llevamos a casa, sin que necesites membresía.',
  'Manejamos los productos que más se usan en casa —despensa, limpieza, cuidado personal, mascotas y más— en las mismas presentaciones que ya conoces. Cuando algo se agota, lo surtimos en el siguiente viaje.',
  'Haces tu pedido en línea, pagas por transferencia o en efectivo al recibir, y te lo entregamos el mismo día. Si buscas algo que no ves en la tienda, escríbenos y lo buscamos por ti.',
];

const AboutUs = () => {
  usePageMeta(
    'Nosotros',
    'Compramos por ti en el club de precios y te lo llevamos a casa el mismo día, sin membresía. Paga por transferencia o al recibir.'
  );
  return (
    <>
      <PageIntro
        id="about-intro"
        title="Tus compras de club de precios, sin salir de casa"
        highlight="Nosotros hacemos el viaje por ti"
        paragraphs={INTRO_PARAGRAPHS}
        cta={{ to: '/tienda', label: 'Visita nuestra tienda' }}
      />
      <ServicesGrid />
      <TeamSection />
    </>
  );
};

export default AboutUs;
