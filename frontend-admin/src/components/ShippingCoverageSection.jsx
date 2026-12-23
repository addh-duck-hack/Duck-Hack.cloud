// Cobertura por distancia del envío a domicilio (StoreConfigPayments):
// ubicación de la bodega en el mapa, radio máximo de entrega y tarifas por
// distancia. Ver packages/core-api/lib/shipping.js. `value` es el formulario
// de utils/shippingCoverage.js#coverageToForm; `shippingEnabled` / `cost`
// vienen del bloque de envío de arriba (sin costo de envío las tarifas no
// aplican); `storeLocation` es StoreConfig.location (pestaña Contacto), para
// copiarla con un clic.
import React, { Suspense, lazy, useState } from "react";
import { MAX_TIERS, describeTiers, emptyTier } from "../utils/shippingCoverage";

const CoverageMap = lazy(() => import("./CoverageMap"));

const formatMxn = (value) => Number(value || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
const km = (value) => `${Number(value).toLocaleString("es-MX", { maximumFractionDigits: 1 })} km`;
const round6 = (n) => String(Math.round(n * 1e6) / 1e6);

const ShippingCoverageSection = ({ value, onChange, shippingEnabled, cost, storeLocation }) => {
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");
  const set = (patch) => onChange({ ...value, ...patch });
  const setPoint = ({ lat, lng }) => set({ lat: round6(lat), lng: round6(lng) });

  const updateTier = (index, patch) => set({ tiers: value.tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)) });
  const removeTier = (index) => set({ tiers: value.tiers.filter((_, i) => i !== index) });

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setLocateError("Este navegador no puede dar tu ubicación; marca la bodega en el mapa.");
      return;
    }
    setLocating(true);
    setLocateError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setLocateError("No se pudo obtener tu ubicación (¿diste permiso?). Marca la bodega en el mapa.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const hasStoreLocation = Number.isFinite(storeLocation?.lat) && Number.isFinite(storeLocation?.lng);
  const segments = shippingEnabled ? describeTiers({ tiers: value.tiers, cost, maxRadiusKm: value.maxRadiusKm }) : [];
  const missing = value.enabled && (value.lat === "" || value.lng === "" ? "Marca la bodega en el mapa." : value.maxRadiusKm === "" ? "Captura el radio máximo de entrega." : "");

  return (
    <div style={{ marginTop: "1.25rem" }}>
      <h5 style={{ marginBottom: "0.5rem" }}>Cobertura por distancia</h5>
      <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <input type="checkbox" checked={value.enabled} onChange={(e) => set({ enabled: e.target.checked })} style={{ width: "auto" }} />
        Entregar solo dentro de un radio desde la bodega
      </label>

      {value.enabled ? (
        <>
          <p style={{ marginTop: "0.5rem", fontSize: "0.9rem" }}>
            El cliente marca su ubicación en el mapa del checkout; si queda fuera del radio no puede pedir a domicilio (sí
            recoger). La distancia es en línea recta. La ubicación de la bodega nunca se muestra en la tienda.
          </p>
          {missing ? <div className="auth-error">{missing}</div> : null}

          <Suspense fallback={<p>Cargando mapa…</p>}>
            <CoverageMap lat={value.lat} lng={value.lng} radiusKm={value.maxRadiusKm} onChange={setPoint} />
          </Suspense>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.75rem", alignItems: "end" }}>
            <label>
              Latitud de la bodega
              <input type="number" step="any" min={-90} max={90} value={value.lat} onChange={(e) => set({ lat: e.target.value })} placeholder="Clic en el mapa" />
            </label>
            <label>
              Longitud de la bodega
              <input type="number" step="any" min={-180} max={180} value={value.lng} onChange={(e) => set({ lng: e.target.value })} placeholder="Clic en el mapa" />
            </label>
            <label>
              Radio máximo de entrega (km)
              <input type="number" step="0.1" min={0.1} max={500} value={value.maxRadiusKm} onChange={(e) => set({ maxRadiusKm: e.target.value })} placeholder="Ej. 15" />
            </label>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
            <button type="button" className="btn-secondary" onClick={useMyLocation} disabled={locating}>
              {locating ? "Buscando…" : "Usar mi ubicación"}
            </button>
            {hasStoreLocation ? (
              <button type="button" className="btn-secondary" onClick={() => setPoint(storeLocation)}>
                Usar la ubicación de la tienda
              </button>
            ) : null}
          </div>
          {locateError ? <div className="auth-error" style={{ marginTop: "0.5rem" }}>{locateError}</div> : null}

          {shippingEnabled ? (
            <>
              <h5 style={{ margin: "1.25rem 0 0.25rem" }}>Tarifas por distancia (opcional)</h5>
              <p style={{ fontSize: "0.9rem", marginTop: 0 }}>
                Se cobra la primera tarifa que alcance la distancia del cliente. Más lejos que la última tarifa (pero dentro del
                radio) se cobra el costo de envío de arriba. El envío gratis desde cierto monto sigue aplicando.
              </p>
              {value.tiers.map((tier, index) => (
                <div key={index} style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", marginBottom: "0.5rem", flexWrap: "wrap" }}>
                  <label style={{ flex: "1 1 140px" }}>
                    Hasta (km)
                    <input type="number" step="0.1" min={0.1} max={500} value={tier.upToKm} onChange={(e) => updateTier(index, { upToKm: e.target.value })} />
                  </label>
                  <label style={{ flex: "1 1 140px" }}>
                    Costo (MXN)
                    <input type="number" step="0.01" min={0} value={tier.cost} onChange={(e) => updateTier(index, { cost: e.target.value })} placeholder="0 = gratis" />
                  </label>
                  <button type="button" className="btn-secondary" onClick={() => removeTier(index)} aria-label={`Quitar tarifa ${index + 1}`}>
                    Quitar
                  </button>
                </div>
              ))}
              {value.tiers.length < MAX_TIERS ? (
                <button type="button" className="btn-secondary" onClick={() => set({ tiers: [...value.tiers, emptyTier()] })}>
                  + Agregar tarifa
                </button>
              ) : null}
              {segments.length ? (
                <ul style={{ fontSize: "0.9rem", marginTop: "0.75rem" }} aria-label="Resumen de tarifas">
                  {segments.map((s) => (
                    <li key={`${s.fromKm}-${s.toKm}`}>
                      De {km(s.fromKm)} a {km(s.toKm)}:{" "}
                      {s.cost === null ? <strong>sin tarifa (captura el costo de envío de arriba)</strong> : s.cost === 0 ? "gratis" : formatMxn(s.cost)}
                    </li>
                  ))}
                  <li>Más de {km(value.maxRadiusKm)}: sin entrega a domicilio</li>
                </ul>
              ) : null}
            </>
          ) : (
            <p style={{ fontSize: "0.9rem", marginTop: "0.75rem" }}>
              El envío es gratis: la cobertura solo limita hasta dónde se entrega.
            </p>
          )}
        </>
      ) : null}
    </div>
  );
};

export default ShippingCoverageSection;
