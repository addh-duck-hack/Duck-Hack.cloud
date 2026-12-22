// src/components/HowItWorks.jsx
//
// "Cómo funciona" en Inicio: a la izquierda, título y texto fijos sobre el
// servicio (compramos en el club de precios y entregamos el mismo día); a la
// derecha, una tarjeta por cada StoreConfig.commands activo ("Pasos / cómo
// funciona" en el admin: ícono de Font Awesome + título + nota). Sin pasos
// capturados se muestran FALLBACK_STEPS para que la sección no quede vacía.
// Sin nombre de tienda ni marca: eso sale del admin.
import React from 'react';
import { useStoreConfig } from '../hooks/useStoreConfig';
import { sortActive } from '../utils/storeConfigLists';
import { safeIconClass } from '../utils/icons';
import './HowItWorks.css';

const FALLBACK_STEPS = [
  { icon: 'fa-solid fa-basket-shopping', cmd: 'Elige tus productos', note: 'Arma tu canasta en la tienda en línea, sin membresía.' },
  { icon: 'fa-solid fa-money-bill-transfer', cmd: 'Paga como prefieras', note: 'Por transferencia o en efectivo al recibir tu pedido.' },
  { icon: 'fa-solid fa-truck-fast', cmd: 'Recíbelo hoy', note: 'Te lo llevamos a tu puerta el mismo día.' },
];

const HowItWorks = () => {
  const { config } = useStoreConfig();
  const configured = sortActive(config?.commands || []).filter((c) => c.cmd);
  const steps = configured.length ? configured : FALLBACK_STEPS;

  return (
    <section className="how" aria-labelledby="how-title">
      <div className="how-text">
        <h2 id="how-title" className="how-title">
          Del club de precios
          <em>a tu puerta</em>
        </h2>
        <p className="text-justify">
          Vamos al club de precios por ti y te llevamos a casa los productos que ya conoces: despensa, limpieza,
          cuidado personal, mascotas y más. Sin membresía y sin manejar hasta otra ciudad.
        </p>
        <p className="text-justify">
          Haces tu pedido en línea, pagas por transferencia o al recibir, y te lo entregamos el mismo día.
        </p>
      </div>

      <ul className="how-steps">
        {steps.map((step, i) => {
          const icon = safeIconClass(step.icon);
          return (
            <li className="how-step" key={`${i}-${step.cmd}`}>
              {icon ? <i className={`${icon} how-step-icon`} aria-hidden="true" /> : null}
              <h3 className="how-step-title">{step.cmd}</h3>
              {step.note ? <p className="how-step-note text-justify">{step.note}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default HowItWorks;
