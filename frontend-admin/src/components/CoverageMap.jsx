// Mapa de la cobertura por distancia (StoreConfigPayments → Envío a
// domicilio): pin de la bodega y círculo del radio de entrega. Clic en el
// mapa o arrastrar el pin cambia la ubicación (onChange({ lat, lng })).
// Leaflet + teselas de OpenStreetMap (sin API key; la CSP del admin ya
// permite img-src https:). Se carga con React.lazy para que Leaflet solo
// baje en esta pantalla. El pin es un divIcon con CSS: los íconos de imagen
// por default de Leaflet no resuelven sus rutas con Vite.
import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./CoverageMap.css";

// Sin bodega marcada: México completo.
const DEFAULT_VIEW = { center: [23.6, -102.5], zoom: 5 };

const pinIcon = L.divIcon({
  className: "coverage-map-pin",
  html: '<span class="coverage-map-pin-dot"></span>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

const isNum = (value) => value !== "" && value !== null && value !== undefined && Number.isFinite(Number(value));

const CoverageMap = ({ lat, lng, radiusKm, onChange }) => {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const hasPoint = isNum(lat) && isNum(lng);
  const point = hasPoint ? [Number(lat), Number(lng)] : null;
  const radiusM = isNum(radiusKm) && Number(radiusKm) > 0 ? Number(radiusKm) * 1000 : 0;

  // Crear el mapa una sola vez.
  useEffect(() => {
    const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    }).addTo(map);
    map.on("click", (event) => onChangeRef.current({ lat: event.latlng.lat, lng: event.latlng.lng }));
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
  }, []);

  // Pin y círculo siguen a los props.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!point) {
      markerRef.current?.remove();
      circleRef.current?.remove();
      markerRef.current = null;
      circleRef.current = null;
      return;
    }
    if (!markerRef.current) {
      markerRef.current = L.marker(point, { icon: pinIcon, draggable: true, keyboard: false, title: "Bodega" }).addTo(map);
      markerRef.current.on("dragend", () => {
        const { lat: newLat, lng: newLng } = markerRef.current.getLatLng();
        onChangeRef.current({ lat: newLat, lng: newLng });
      });
    } else {
      markerRef.current.setLatLng(point);
    }
    if (radiusM) {
      if (!circleRef.current) {
        circleRef.current = L.circle(point, { radius: radiusM, className: "coverage-map-circle" }).addTo(map);
      } else {
        circleRef.current.setLatLng(point).setRadius(radiusM);
      }
    } else {
      circleRef.current?.remove();
      circleRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [point?.[0], point?.[1], radiusM]);

  // Encuadrar cuando cambia el radio o se marca la bodega por primera vez
  // (no en cada arrastre, para no mover la vista bajo el cursor).
  const framedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !point) return;
    if (circleRef.current) map.fitBounds(circleRef.current.getBounds(), { padding: [20, 20] });
    else if (!framedRef.current) map.setView(point, 13);
    framedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radiusM, hasPoint]);

  return (
    <div
      ref={containerRef}
      className="coverage-map"
      role="application"
      aria-label="Mapa de cobertura: haz clic para marcar la bodega o arrastra el pin"
    />
  );
};

export default CoverageMap;
