import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { apiUrl, authHeaders, jsonHeaders, errorMessage, formatMxn } from "../utils/storeFinance";
import { markupPercent, formatPercent, LOW_MARKUP, MARGIN_SOURCE_LABELS, ROUNDING_LABELS } from "../utils/pricing";
import Alert from "./Alert";

// "Revisar precios" de una compra (PurchaseDetail.jsx): por producto, costo
// del proveedor → costo real (con gastos del viaje) → precio sugerido con el
// % de ganancia (producto → categoría → general, ver
// packages/core-api/lib/pricing.js). El staff elige qué precios aplicar y
// puede corregir el sugerido; nada cambia sin presionar "Aplicar".
// GET /api/store-accounting/purchases/:id/pricing y POST …/apply-prices
// (este último también exige el permiso de Productos).
const PurchasePricingReview = ({ purchaseId, reloadKey }) => {
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await axios.get(apiUrl(`/api/store-accounting/purchases/${purchaseId}/pricing`), { headers: authHeaders() });
      setData(response.data);
      setRows(
        response.data.lines
          .filter((l) => !l.missing)
          .map((l) => ({
            ...l,
            newPrice: l.suggestedPrice ?? l.currentPrice ?? "",
            selected: l.suggestedPrice !== null && l.suggestedPrice !== l.currentPrice,
          }))
      );
    } catch (err) {
      setError(errorMessage(err, "No fue posible calcular los precios."));
    }
  }, [purchaseId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const update = (index, patch) => setRows((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const apply = async () => {
    const prices = rows.filter((r) => r.selected).map((r) => ({ product: r.product, variant: r.variant, price: Number(r.newPrice) }));
    if (prices.length === 0) return setError("Marca al menos un producto.");
    if (prices.some((p) => !(p.price > 0))) return setError("Revisa los precios marcados: deben ser mayores a 0.");
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await axios.post(apiUrl(`/api/store-accounting/purchases/${purchaseId}/apply-prices`), { prices }, { headers: jsonHeaders() });
      setMessage(response.data?.message || "Precios actualizados.");
      await load();
    } catch (err) {
      setError(errorMessage(err, "No fue posible aplicar los precios."));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return error ? <Alert type="error">{error}</Alert> : null;
  if (rows.length === 0) return null;
  const noMargin = rows.every((r) => r.targetMargin === null);

  return (
    <div style={{ marginTop: "2rem" }}>
      <h4>Revisar precios</h4>
      <p style={{ fontSize: "0.9rem", color: "var(--placeholder-color)" }}>
        Costo real = costo del proveedor + su parte de los gastos del viaje ({formatMxn(data.purchase.expensesTotal)}). Precio sugerido = costo real + % de ganancia,
        redondeado: {ROUNDING_LABELS[data.settings.rounding] || data.settings.rounding}. Marca los que quieras cambiar en la tienda; puedes corregir el precio antes de
        aplicarlo.
      </p>
      {noMargin ? (
        <div className="auth-error">
          No hay % de ganancia configurado: defínelo en Configurar tienda → Ventas y pagos (general), en cada categoría o en el producto para ver el precio sugerido.
        </div>
      ) : null}
      {message ? <Alert type="success">{message}</Alert> : null}
      {error ? <Alert type="error">{error}</Alert> : null}
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th />
              <th>Producto</th>
              <th>Costo proveedor</th>
              <th>Costo real</th>
              <th>Costo anterior</th>
              <th>Precio actual</th>
              <th>% ganancia</th>
              <th>Nuevo precio</th>
              <th>Ganancia</th>
              <th>Otras tiendas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const newMarkup = markupPercent(row.newPrice, row.landedUnitCost);
              const costUp = row.previousCost !== null && row.landedUnitCost > row.previousCost;
              const cheapestRef = (row.referencePrices || []).reduce((min, r) => (min === null || r.price < min.price ? r : min), null);
              const refBelow = cheapestRef && Number(row.newPrice) > cheapestRef.price;
              return (
                <tr key={`${row.product}:${row.variant || ""}`}>
                  <td>
                    <input type="checkbox" checked={row.selected} onChange={(e) => update(index, { selected: e.target.checked })} aria-label={`Aplicar precio de ${row.description}`} />
                  </td>
                  <td>
                    {row.description}
                    {!row.isActive ? <span className="badge badge-yellow">Inactivo</span> : null}
                    <div style={{ fontSize: "0.8rem", color: "var(--placeholder-color)" }}>
                      {row.sku} · {row.quantity} pzas
                    </div>
                  </td>
                  <td>{row.unitCost !== null ? formatMxn(row.unitCost) : "—"}</td>
                  <td>
                    <strong>{formatMxn(row.landedUnitCost)}</strong>
                  </td>
                  <td>
                    {row.previousCost !== null ? formatMxn(row.previousCost) : "—"}
                    {costUp ? <span className="badge badge-red" title="El costo subió: revisa el precio">↑ subió</span> : null}
                  </td>
                  <td>
                    {row.currentPrice !== null ? formatMxn(row.currentPrice) : "—"}
                    <div style={{ fontSize: "0.8rem", color: row.currentMarkup !== null && row.currentMarkup < LOW_MARKUP ? "var(--error-color, #c0392b)" : "var(--placeholder-color)" }}>
                      {formatPercent(row.currentMarkup)}
                    </div>
                  </td>
                  <td>
                    {row.targetMargin !== null ? `${row.targetMargin}%` : "—"}
                    <div style={{ fontSize: "0.8rem", color: "var(--placeholder-color)" }}>{MARGIN_SOURCE_LABELS[row.marginSource] || "sin configurar"}</div>
                  </td>
                  <td style={{ minWidth: 120 }}>
                    <input type="number" min="0" step="0.01" value={row.newPrice} onChange={(e) => update(index, { newPrice: e.target.value, selected: true })} />
                    {row.suggestedPrice !== null && Number(row.newPrice) !== row.suggestedPrice ? (
                      <button type="button" className="btn-secondary" style={{ width: "auto", fontSize: "0.75rem", padding: "0.2rem 0.5rem", marginTop: "0.25rem" }} onClick={() => update(index, { newPrice: row.suggestedPrice })}>
                        Sugerido: {formatMxn(row.suggestedPrice)}
                      </button>
                    ) : null}
                  </td>
                  <td style={{ color: newMarkup !== null && newMarkup < LOW_MARKUP ? "var(--error-color, #c0392b)" : undefined }}>
                    {formatPercent(newMarkup)}
                    {newMarkup !== null && newMarkup < LOW_MARKUP ? <div style={{ fontSize: "0.8rem" }}>menos de {LOW_MARKUP}%</div> : null}
                  </td>
                  <td style={{ fontSize: "0.85rem" }}>
                    {(row.referencePrices || []).length === 0
                      ? "—"
                      : row.referencePrices.map((r, i) => (
                          <div key={i}>
                            {r.url ? (
                              <a href={r.url} target="_blank" rel="noopener noreferrer">
                                {r.source}
                              </a>
                            ) : (
                              r.source
                            )}
                            : {formatMxn(r.price)}
                          </div>
                        ))}
                    {refBelow ? <div style={{ color: "var(--error-color, #c0392b)" }}>Más caro que {cheapestRef.source}</div> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button type="button" style={{ width: "auto", marginTop: "0.75rem" }} disabled={busy || !rows.some((r) => r.selected)} onClick={apply}>
        {busy ? "Aplicando..." : `Aplicar precios seleccionados (${rows.filter((r) => r.selected).length})`}
      </button>
    </div>
  );
};

export default PurchasePricingReview;
