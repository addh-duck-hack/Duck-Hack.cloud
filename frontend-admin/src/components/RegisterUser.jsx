import React, { useState } from "react";
import axios from "axios";
import { getApiBaseUrl } from "../utils/apiBaseUrl";
import PhoneInput from "./PhoneInput";
import Alert from "./Alert";

const RegisterUser = ({ onBack }) => {
  const [userData, setUserData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
    phone: "",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleChange = (e) => {
    const { name, value } = e.target;
    setUserData({
      ...userData,
      [name]: value,
    });
    // limpiar errores cuando el usuario escribe
    setError("");
  };

  // Validación en tiempo real: aviso en línea bajo los campos, NO el modal de
  // <Alert> (antes se ponía en `error` y el modal se reabría con cada tecla,
  // quitando el foco del campo). El modal queda para el envío y el servidor.
  const passwordHint =
    userData.password && userData.password.length < 8
      ? "La contraseña debe tener al menos 8 caracteres"
      : userData.confirmPassword && userData.password !== userData.confirmPassword
        ? "Las contraseñas no coinciden"
        : "";

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Validaciones en cliente
    if (!userData.password || userData.password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres');
      return;
    }
    if (userData.password !== userData.confirmPassword) {
      setError('Las contraseñas no coinciden');
      return;
    }

    try {
      const { name, email, password, phone } = userData;
      const payload = { name, email, password };
      if (phone) payload.phone = phone;
      const response = await axios.post(`${getApiBaseUrl()}/api/users/register`, payload);
      setMessage(response.data.message || "Usuario registrado correctamente");
      setUserData({ name: "", email: "", password: "", confirmPassword: "", phone: "" });
    } catch (error) {
      // Mostrar el mensaje del servidor como error si existe
      const serverMsg = error.response?.data?.error?.message;
      if (serverMsg) {
        setError(serverMsg);
      } else {
        setError("Error al registrar el usuario");
      }
      setMessage("");
    }
  };

  return (
    <>
      <h2>Registrar usuario</h2>
      <p>Crea una cuenta nueva (rol customer).</p>
      <form className="auth-form" onSubmit={handleSubmit}>
        <input
          type="text"
          name="name"
          placeholder="Nombre"
          aria-label="Nombre"
          value={userData.name}
          onChange={handleChange}
          required
        />
        <input
          type="email"
          name="email"
          placeholder="Correo electrónico"
          aria-label="Correo electrónico"
          value={userData.email}
          onChange={handleChange}
          required
        />
        <input
          type="password"
          name="password"
          placeholder="Contraseña"
          aria-label="Contraseña"
          value={userData.password}
          onChange={handleChange}
          required
        />
        <input
          type="password"
          name="confirmPassword"
          placeholder="Confirmar contraseña"
          aria-label="Confirmar contraseña"
          value={userData.confirmPassword}
          onChange={handleChange}
          required
        />
        {passwordHint ? (
          <div className="auth-error" role="status" aria-live="polite">
            {passwordHint}
          </div>
        ) : null}
        <PhoneInput name="phone" placeholder="Teléfono (opcional, 10 dígitos)" aria-label="Teléfono (opcional)" value={userData.phone} onChange={handleChange} />
        {/* El rol se asigna por defecto en backend como 'customer' */}
        <button type="submit" disabled={userData.password !== userData.confirmPassword}>Registrar</button>
      </form>

      {error && <Alert type="error">{error}</Alert>}
      {message && <Alert type="success">{message}</Alert>}

      <div className="auth-link">
        ¿Ya tienes una cuenta?{" "}
        <button type="button" className="auth-link-btn" onClick={onBack}>Iniciar sesión</button>
      </div>
    </>
  );
};

export default RegisterUser;
