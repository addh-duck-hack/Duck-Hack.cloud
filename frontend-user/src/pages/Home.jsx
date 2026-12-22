// src/pages/Home.jsx — ruta /: hero, banners de promociones, métricas, cómo
// funciona, productos aleatorios y testimonios.
import React from 'react';
import { usePageMeta } from '../hooks/usePageMeta';
import Hero from '../components/Hero';
import PromoBanners from '../components/PromoBanners';
import MetricsTimeline from '../components/MetricsTimeline';
import HowItWorks from '../components/HowItWorks';
import FeaturedProducts from '../components/FeaturedProducts';
import Testimonials from '../components/Testimonials';

const Home = () => {
  usePageMeta();
  return (
    <>
      <Hero />
      <PromoBanners placement="home" />
      <MetricsTimeline />
      <HowItWorks />
      <FeaturedProducts />
      <Testimonials />
    </>
  );
};

export default Home;
