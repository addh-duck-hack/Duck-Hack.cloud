import { render, screen, fireEvent } from "@testing-library/react";
import RegisterUser from "./RegisterUser";

// Antes, cada tecla en la contraseña abría el modal de <Alert> ("No se pudo
// completar") y le quitaba el foco al campo. La validación en vivo debe ser un
// aviso en línea; el modal solo al enviar o por error del servidor.
test("escribir la contraseña muestra un aviso en línea, no el modal", () => {
  render(<RegisterUser onBack={() => {}} />);
  const password = screen.getByLabelText("Contraseña");

  for (const value of ["a", "ab", "abc", "abcd"]) {
    fireEvent.change(password, { target: { name: "password", value } });
  }
  expect(screen.getByRole("status")).toHaveTextContent("al menos 8 caracteres");
  expect(screen.queryByText(/no se pudo completar/i)).not.toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

  fireEvent.change(password, { target: { name: "password", value: "abcdefgh" } });
  fireEvent.change(screen.getByLabelText("Confirmar contraseña"), { target: { name: "confirmPassword", value: "abcdefgX" } });
  expect(screen.getByRole("status")).toHaveTextContent("no coinciden");

  fireEvent.change(screen.getByLabelText("Confirmar contraseña"), { target: { name: "confirmPassword", value: "abcdefgh" } });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
