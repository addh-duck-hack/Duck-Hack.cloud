// src/components/checkout/DeliveryLocation.jsx — "¿Dónde entregamos?" en el
// paso Tus datos, solo si la tienda entrega por cobertura por distancia
// (co.coverage). El cliente marca su ubicación en el mapa o usa la del
// navegador; useShippingQuote dice si llegamos y cuánto cuesta. Fuera de la
// zona se ofrece recoger (si hay puntos de venta). La ubicación de la
// bodega nunca se muestra.
import React, { Suspense, lazy, useState } from 'react';
import { formatMxn } from '../../hooks/useCart';
import { outOfCoverageMessage } from '../../hooks/useCheckout';
import { useStoreConfig } from '../../hooks/useStoreConfig';

const LocationMap = lazy(() => import('../LocationMap'));

const km = (n) => `${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 1 })} km`;

const DeliveryLocation = ({ co }) => {
  const { config } = useStoreConfig();
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState('');
  const { coverage, pin, quote } = co;

  if (!coverage) return null;

  // Vista inicial sin pin: la ubicación pública de la tienda (Contacto), si la hay.
  const storeLocation = config?.location;
  const center =
    Number.isFinite(storeLocation?.lat) && Number.isFinite(storeLocation?.lng) ? { lat: storeLocation.lat, lng: storeLocation.lng } : null;

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setLocateError('Tu navegador no puede darnos tu ubicación; márcala en el mapa.');
      return;
    }
    setLocating(true);
    setLocateError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        co.setPin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setLocateError('No pudimos obtener tu ubicación (¿diste permiso?). Márcala en el mapa.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="co-subpanel co-location">
      <h4>¿Dónde entregamos?</h4>
      <p className="co-muted">
        Toca el mapa o arrastra el pin hasta tu puerta para saber si llegamos y cuánto cuesta el envío
        {coverage.maxRadiusKm ? ` (entregamos hasta ${km(coverage.maxRadiusKm)})` : ''}.
      </p>
      <button type="button" className="co-btn" onClick={useMyLocation} disabled={locating}>
        <i className="fa-solid fa-location-crosshairs" aria-hidden="true" /> {locating ? 'Buscando…' : 'Usar mi ubicación'}
      </button>
      {locateError ? (
        <p className="co-error" role="alert">
          <span>{locateError}</span>
        </p>
      ) : null}

      <Suspense fallback={<p className="co-muted">Cargando mapa…</p>}>
        <LocationMap pin={pin} center={center} onChange={co.setPin} />
      </Suspense>

      <div aria-live="polite">
        {!pin ? <p className="co-muted co-location-status">Aún no marcas tu ubicación.</p> : null}
        {pin && quote.status === 'loading' ? <p className="co-muted co-location-status">Revisando si llegamos…</p> : null}
        {pin && quote.status === 'ok' ? (
          <p className="co-success co-location-status">
            <i className="fa-solid fa-circle-check" aria-hidden="true" />
            <span>
              ¡Sí llegamos!
              {Number.isFinite(quote.distanceKm) ? ` Estás a ${km(quote.distanceKm)}.` : ''}
              {co.homeShipping !== null ? ` Envío: ${co.homeShipping === 0 ? 'gratis' : formatMxn(co.homeShipping)}.` : ''}
            </span>
          </p>
        ) : null}
        {pin && quote.status === 'out' ? (
          <div className="co-error co-location-status" role="alert">
            <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
            <span>
              {outOfCoverageMessage(quote, coverage, co.hasPickup)}
              {co.hasPickup ? (
                <>
                  {' '}
                  <button type="button" className="co-link" onClick={() => co.goToStep(1)}>
                    Recoger en un punto de venta
                  </button>
                </>
              ) : null}
            </span>
          </div>
        ) : null}
        {pin && quote.status === 'error' ? (
          <p className="co-error co-location-status" role="alert">
            <span>No pudimos revisar tu ubicación. Intenta de nuevo en un momento.</span>
          </p>
        ) : null}
      </div>
    </div>
  );
};

export default DeliveryLocation;
