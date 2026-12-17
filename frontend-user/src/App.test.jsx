import { render, screen } from '@testing-library/react';
import App from './App';

// Sin pantalla de carga: el sitio (menú con el logo) se pinta en el primer
// render, sin esperar ningún temporizador.
test('pinta el sitio de inmediato al montar', () => {
  render(<App />);
  expect(screen.getAllByAltText(/duck-hack/i).length).toBeGreaterThan(0);
});
