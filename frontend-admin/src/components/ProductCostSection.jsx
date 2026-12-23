import React from "react";
import { formatMxn } from "../utils/storeFinance";
import { markupPercent, formatPercent, LOW_MARKUP } from "../utils/pricing";

// "Costo y ganancia" de ProductForm.jsx. Interno: nada de esto sale en la
// tienda (packages/core-api/lib/pricing.js#PRIVATE_PRODUCT_FIELDS).
// - Costo real por pieza: lo actualiza solo al recibir una compra (con los
//   gastos del viaje prorrateados); aquí se puede capturar a mano.
// - % de ganancia propio: vacío = el de la categoría o el general.
// - Precios en otras tiendas (Costco en línea, Amazon, Mercado Libre…) para
//   comparar.
// value: { cost, previousCost, targetMargin, referencePrices, shippingSurcharge, price, hasVariants }
export const emptyReference = () => ({ source: "", price: "", url: "" });

const ProductCostSection = ({ value, onChange }) => {
  const { cost, previousCost, targetMargin, referencePrices, shippingSurcharge, price, hasVariants } = value;
  const markup = markupPercent(price, cost);
  const costUp = cost !== "" && previousCost !== null && previousCost !== undefined && Number(cost) > Number(previousCost);
  const cheapest = referencePrices.filter((r) => r.price !== "").reduce((min, r) => (min === null || Number(r.price) < Number(min.price) ? r : min), null);

  const set = (patch) => onChange(patch);
  // Cambiar dónde o cuánto = precio recién revisado (el backend pone la fecha de hoy).
  const updateRef = (index, patch) =>
    set({ referencePrices: referencePrices.map((r, i) => (i === index ? { ...r, ...patch, ...("price" in patch || "source" in patch ? { checkedAt: undefined } : {}) } : r)) });

  return (
    <fieldset style={{ marginTop: "1rem" }}>
      <legend>Costo y ganancia (solo admin)</legend>
      <div className="form-row" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.75rem" }}>
        <label>
          Costo real por pieza (MXN)
          <input type="number" min="0" step="0.01" value={cost} onChange={(e) => set({ cost: e.target.value })} placeholder="Se llena al recibir una compra" />
          {costUp ? (
            <small style={{ color: "var(--error-color, #c0392b)" }}>Subió: antes {formatMxn(Number(previousCost))}. Revisa el precio.</small>
          ) : previousCost !== null && previousCost !== undefined ? (
            <small style={{ opacity: 0.75 }}>Anterior: {formatMxn(Number(previousCost))}</small>
          ) : null}
        </label>
        <label>
          % de ganancia propio
          <input type="number" min="0" max="1000" step="0.01" value={targetMargin} onChange={(e) => set({ targetMargin: e.target.value })} placeholder="El de la categoría o el general" />
        </label>
        <div>
          <span>Ganancia actual</span>
          <p style={{ margin: "0.4rem 0 0", fontWeight: 600, color: markup !== null && markup < LOW_MARKUP ? "var(--error-color, #c0392b)" : undefined }}>
            {formatPercent(markup)}
            {markup !== null ? ` (${formatMxn(Number(price) - Number(cost))} por pieza)` : ""}
          </p>
          {markup !== null && markup < LOW_MARKUP ? <small style={{ color: "var(--error-color, #c0392b)" }}>Menos de {LOW_MARKUP}% sobre el costo.</small> : null}
        </div>
      </div>
      <label style={{ display: "block", maxWidth: 320, marginTop: "0.75rem" }}>
        Recargo de envío por pieza (MXN)
        <input
          type="number"
          min="0"
          max="100000"
          step="0.01"
          value={shippingSurcharge}
          onChange={(e) => set({ shippingSurcharge: e.target.value })}
          placeholder="Sin recargo"
        />
        <small style={{ opacity: 0.75 }}>
          Para productos pesados o voluminosos: se suma al envío a domicilio por cada pieza, aunque el pedido tenga envío
          gratis. Este dato sí lo ve el cliente.
        </small>
      </label>
      {hasVariants ? (
        <p style={{ fontSize: "0.85rem", opacity: 0.8 }}>
          Con variantes, cada una guarda su propio costo al recibir compras; el precio sugerido por variante se revisa en el detalle de la compra.
        </p>
      ) : null}

      <h5 style={{ marginBottom: "0.25rem" }}>Precio en otras tiendas</h5>
      {referencePrices.map((ref, index) => (
        <div key={index} style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", marginBottom: "0.5rem", flexWrap: "wrap" }}>
          <label style={{ flex: "1 1 160px", marginBottom: 0 }}>
            Dónde
            <input type="text" list="reference-sources" value={ref.source} onChange={(e) => updateRef(index, { source: e.target.value })} maxLength={60} />
          </label>
          <label style={{ flex: "1 1 120px", marginBottom: 0 }}>
            Precio
            <input type="number" min="0" step="0.01" value={ref.price} onChange={(e) => updateRef(index, { price: e.target.value })} />
          </label>
          <label style={{ flex: "3 1 260px", marginBottom: 0 }}>
            Enlace (opcional)
            <input type="url" value={ref.url} onChange={(e) => updateRef(index, { url: e.target.value })} maxLength={500} placeholder="https://" />
          </label>
          <button type="button" className="btn-secondary" style={{ width: "auto" }} onClick={() => set({ referencePrices: referencePrices.filter((_, i) => i !== index) })}>
            Quitar
          </button>
        </div>
      ))}
      <datalist id="reference-sources">
        {["Costco en línea", "Amazon", "Mercado Libre", "Walmart", "Sam's Club"].map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <button type="button" className="btn-secondary" style={{ width: "auto" }} onClick={() => set({ referencePrices: [...referencePrices, emptyReference()] })} disabled={referencePrices.length >= 10}>
        + Agregar precio de referencia
      </button>
      {cheapest && price !== "" && Number(price) > Number(cheapest.price) ? (
        <p style={{ color: "var(--error-color, #c0392b)", fontSize: "0.9rem" }}>
          Tu precio ({formatMxn(Number(price))}) es mayor que en {cheapest.source || "otra tienda"} ({formatMxn(Number(cheapest.price))}).
        </p>
      ) : null}
    </fieldset>
  );
};

export default ProductCostSection;
