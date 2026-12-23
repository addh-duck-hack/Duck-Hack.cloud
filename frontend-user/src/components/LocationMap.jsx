// src/components/LocationMap.jsx
//
// Mapa para marcar la ubicación de entrega en el checkout (cobertura por
// distancia, ver hooks/useShippingQuote.js). Tocar el mapa o arrastrar el pin
// llama a onChange({ lat, lng }). Leaflet + teselas de OpenStreetMap (sin API
// key). Se carga con React.lazy (components/checkout/DeliveryLocation.jsx)
// para que Leaflet solo baje si la tienda usa cobertura. El pin es un divIcon
// con CSS: los íconos de imagen por default de Leaflet no resuelven sus rutas
// con Vite.
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './LocationMap.css';

const pinIcon = L.divIcon({
  className: 'location-map-pin',
  html: '<span class="location-map-pin-dot"></span>',
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

// `center` = { lat, lng } para la vista inicial sin pin (p. ej. la ubicación
// pública de la tienda); sin él, México completo.
const LocationMap = ({ pin, center, onChange }) => {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const start = pin || center;
    const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView(
      start ? [start.lat, start.lng] : [23.6, -102.5],
      pin ? 16 : start ? 12 : 5
    );
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    }).addTo(map);
    map.on('click', (event) => onChangeRef.current({ lat: event.latlng.lat, lng: event.latlng.lng }));
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Solo al montar: después, el pin se mueve en el efecto de abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!pin) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    const point = [pin.lat, pin.lng];
    if (!markerRef.current) {
      markerRef.current = L.marker(point, { icon: pinIcon, draggable: true, keyboard: false, title: 'Tu ubicación' }).addTo(map);
      markerRef.current.on('dragend', () => {
        const { lat, lng } = markerRef.current.getLatLng();
        onChangeRef.current({ lat, lng });
      });
      // Primer pin (p. ej. "usar mi ubicación"): acercar ahí.
      map.setView(point, Math.max(map.getZoom(), 16));
    } else {
      markerRef.current.setLatLng(point);
      if (!map.getBounds().contains(point)) map.panTo(point);
    }
  }, [pin?.lat, pin?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={containerRef}
      className="location-map"
      role="application"
      aria-label="Mapa: toca para marcar dónde entregamos o arrastra el pin"
    />
  );
};

export default LocationMap;
