// src/App.js
import React from 'react';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import Inicio from './components/Inicio';
import AboutUs from './components/AboutUs';
import OurServices from './components/OurServices';
import Services from './components/Services';
import Customers from './components/Customers';
import ContactUs from './components/ContactUs';
import LegalNotice from './components/LegalNotice';
import PrivacyNotice from './components/PrivacyNotice';
import VerifyUser from './components/VerifyUser';
import LoginUser from './components/LoginUser';
import RegisterUser from './components/RegisterUser';
import NotFound from './components/NotFound';
import { StoreConfigProvider } from './hooks/useStoreConfig';
import './App.css';

// Sin pantalla de carga: antes un temporizador fijo de 1.4 s tapaba todo el
// sitio con el logo, retrasando el contenido (y el LCP que mide Google) sin
// esperar nada real. Cada página maneja su propia carga del store-config.
const App = () => {
  return (
    <StoreConfigProvider>
      <Router>
        <div className="App">
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<Inicio />} />
              <Route path="/nosotros" element={<AboutUs />} />
              <Route path="/servicios" element={<OurServices />} />
              <Route path="/precios" element={<Services />} />
              <Route path="/clientes" element={<Customers />} />
              <Route path="/contacto" element={<ContactUs />} />
              <Route path="/legal-notice" element={<LegalNotice />} />
              <Route path="/privacy-policy" element={<PrivacyNotice />} />
              {/* Cualquier otra ruta: 404 con el menú y el footer del sitio. */}
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route path="/users/verify" element={<VerifyUser />} />
            <Route path="/login" element={<LoginUser />} />
            <Route path="/register" element={<RegisterUser />} />
          </Routes>
        </div>
      </Router>
    </StoreConfigProvider>
  );
};

export default App;
