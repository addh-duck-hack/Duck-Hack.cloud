import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DeliveryLocation from './DeliveryLocation';
import { outOfCoverageMessage } from '../../hooks/useCheckout';

// Leaflet no corre en jsdom: el mapa se sustituye por un marcador.
vi.mock('../LocationMap', () => ({ default: () => <div data-testid="map" /> }));

const baseCo = (overrides = {}) => ({
  coverage: { maxRadiusKm: 15, tiers: [] },
  pin: { lat: 20.17, lng: -98.76 },
  quote: { status: 'idle', distanceKm: null, cost: null, message: '' },
  homeShipping: null,
  hasPickup: true,
  setPin: vi.fn(),
  goToStep: vi.fn(),
  ...overrides,
});

describe('outOfCoverageMessage', () => {
  it('dice la distancia y ofrece recoger solo si hay puntos de venta', () => {
    const quote = { distanceKm: 22.1 };
    expect(outOfCoverageMessage(quote, { maxRadiusKm: 15 }, true)).toBe(
      'Tu ubicación está a 22.1 km y entregamos hasta 15 km. Cambia la dirección o elige recoger tu pedido.'
    );
    expect(outOfCoverageMessage(quote, { maxRadiusKm: 15 }, false)).toMatch(/Elige otra dirección\.$/);
  });
});

describe('DeliveryLocation', () => {
  it('no se muestra si la tienda no usa cobertura', () => {
    const { container } = render(<DeliveryLocation co={baseCo({ coverage: null })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('pide marcar la ubicación cuando no hay pin', async () => {
    render(<DeliveryLocation co={baseCo({ pin: null })} />);
    expect(screen.getByText('Aún no marcas tu ubicación.')).toBeInTheDocument();
    expect(screen.getByText(/entregamos hasta 15 km/)).toBeInTheDocument();
    expect(await screen.findByTestId('map')).toBeInTheDocument();
  });

  it('dentro de la zona muestra la distancia y el envío', () => {
    render(<DeliveryLocation co={baseCo({ quote: { status: 'ok', distanceKm: 7.7, cost: 50 }, homeShipping: 80 })} />);
    expect(screen.getByText(/¡Sí llegamos! Estás a 7\.7 km\. Envío:/)).toBeInTheDocument();
  });

  it('fuera de la zona avisa y ofrece recoger', () => {
    const co = baseCo({ quote: { status: 'out', distanceKm: 22.1, cost: null, message: '' } });
    render(<DeliveryLocation co={co} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Tu ubicación está a 22.1 km');
    screen.getByRole('button', { name: 'Recoger en un punto de venta' }).click();
    expect(co.goToStep).toHaveBeenCalledWith(1);
  });
});
