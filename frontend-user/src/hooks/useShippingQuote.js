// src/hooks/useShippingQuote.js
//
// Cotización del envío a domicilio con la cobertura por distancia de la
// tienda (packages/core-api/lib/shipping.js): GET /api/orders/public/
// shipping-quote?lat=&lng= dice si llegamos al pin del cliente, a cuántos km
// queda y la tarifa base (antes de "gratis desde" y del recargo por pieza,
// que useCart ya sabe sumar). La ubicación de la bodega nunca llega aquí.
//
// `point` = { lat, lng } o null; `active` = la tienda usa cobertura. Se espera
// un momento tras el último cambio (el cliente arrastra el pin) y se descarta
// la respuesta de un pin viejo.
//
// status: 'idle' (sin pin o sin cobertura) | 'loading' | 'ok' | 'out' (fuera
// del radio, con `message`) | 'error' (no se pudo consultar).
import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiClient';

const DEBOUNCE_MS = 400;
const IDLE = { status: 'idle', distanceKm: null, cost: null, message: '' };

export const useShippingQuote = (point, active) => {
  const [quote, setQuote] = useState(IDLE);
  const lat = point?.lat;
  const lng = point?.lng;

  useEffect(() => {
    if (!active || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setQuote(IDLE);
      return undefined;
    }
    let cancelled = false;
    setQuote((prev) => ({ ...prev, status: 'loading' }));
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch(`/api/orders/public/shipping-quote?lat=${lat}&lng=${lng}`);
        if (cancelled) return;
        if (!data?.coverage) {
          // La tienda apagó la cobertura mientras tanto: aplica el envío normal.
          setQuote({ status: 'ok', distanceKm: null, cost: undefined, message: '' });
        } else if (data.inCoverage) {
          setQuote({ status: 'ok', distanceKm: data.distanceKm, cost: Number(data.cost) || 0, message: '' });
        } else {
          setQuote({ status: 'out', distanceKm: data.distanceKm, cost: null, message: data.message || '' });
        }
      } catch (err) {
        if (!cancelled) setQuote({ status: 'error', distanceKm: null, cost: null, message: err.message || '' });
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, lat, lng]);

  return quote;
};
