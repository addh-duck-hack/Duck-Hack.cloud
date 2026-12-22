import { render, screen } from '@testing-library/react';
import App from './App';

test('monta la app y pinta Inicio', () => {
  render(<App />);
  // "Cómo funciona" es contenido fijo: aparece aunque el backend no responda.
  expect(screen.getByRole('heading', { name: /a tu puerta/ })).toBeInTheDocument();
});
