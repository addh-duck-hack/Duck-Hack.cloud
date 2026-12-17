// Matchers de jest-dom para Vitest (expect(el).toBeInTheDocument(), etc.)
import '@testing-library/jest-dom/vitest';

// APIs del navegador que jsdom no implementa y que usa la home (Inicio.jsx:
// prefers-reduced-motion y las animaciones al hacer scroll). Stubs mínimos.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
}

if (!window.IntersectionObserver) {
  window.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  };
}
