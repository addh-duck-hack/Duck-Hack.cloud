import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { getApiBaseUrl } from "../utils/apiBaseUrl";
import Alert from "./Alert";
import { markupPercent, formatPercent, LOW_MARKUP } from "../utils/pricing";

const formatMxn = (value) => Number(value || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

// Ganancia sobre costo (utils/pricing.js). Sin variantes: la del producto.
// Con variantes: la menor de las que tienen costo. Rojo debajo de LOW_MARKUP;
// "↑" si el último costo subió.
const formatMarkup = (p) => {
  const rows = p.variants?.length
    ? p.variants.map((v) => ({ price: v.price ?? p.price, cost: v.cost, previous: v.previousCost }))
    : [{ price: p.price, cost: p.cost, previous: p.previousCost }];
  const withCost = rows.filter((r) => r.cost > 0);
  if (withCost.length === 0) return <span style={{ opacity: 0.6 }}>Sin costo</span>;
  const lowest = withCost.reduce((min, r) => (min === null || markupPercent(r.price, r.cost) < markupPercent(min.price, min.cost) ? r : min), null);
  const markup = markupPercent(lowest.price, lowest.cost);
  const costUp = withCost.some((r) => r.previous !== null && r.previous !== undefined && r.cost > r.previous);
  return (
    <span style={{ color: markup < LOW_MARKUP ? "var(--error-color, #c0392b)" : undefined }} title={costUp ? "El costo subió en la última compra: revisa el precio" : undefined}>
      {p.variants?.length > 1 ? "desde " : ""}
      {formatPercent(markup)}
      {costUp ? " ↑" : ""}
    </span>
  );
};

// Con variantes: rango de precios efectivos (la variante sin precio usa el del producto).
const formatPrice = (p) => {
  if (!p.variants?.length) return formatMxn(p.price);
  const prices = p.variants.map((v) => (v.price !== undefined && v.price !== null ? v.price : p.price));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? formatMxn(min) : `${formatMxn(min)} – ${formatMxn(max)}`;
};

const ProductList = () => {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const baseUrl = getApiBaseUrl();
  const getAuthHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });

  const loadProducts = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await axios.get(`${baseUrl}/api/products`, { headers: getAuthHeaders() });
      setProducts(response.data?.items || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || "No fue posible cargar los productos.");
    } finally {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleDelete = async (id) => {
    if (!window.confirm("¿Eliminar este producto?")) return;
    setError("");
    try {
      await axios.delete(`${baseUrl}/api/products/${id}`, { headers: getAuthHeaders() });
      await loadProducts();
    } catch (err) {
      setError(err.response?.data?.error?.message || "No fue posible eliminar el producto.");
    }
  };

  return (
    <section>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
        <h3 style={{ margin: 0 }}>Productos</h3>
        <button type="button" onClick={() => navigate("/admin/products/new")} style={{ width: "auto" }}>
          Nuevo producto
        </button>
      </div>
      <p>Catálogo de la tienda pública — solo los productos activos se muestran en el storefront.</p>

      {error ? <Alert type="error">{error}</Alert> : null}

      <table>
        <thead>
          <tr>
            <th></th>
            <th>Nombre</th>
            <th>SKU</th>
            <th>Categoría</th>
            <th>Precio</th>
            <th title="Ganancia sobre el costo real (con gastos del viaje)">Ganancia</th>
            <th>Estado</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          {!isLoading && products.length === 0 ? (
            <tr>
              <td colSpan={8}>Sin productos registrados.</td>
            </tr>
          ) : null}
          {products.map((p) => (
            <tr key={p._id}>
              <td style={{ position: "relative" }}>
                {p.images?.[0] ? (
                  <>
                    <img src={`${baseUrl}/${p.images[0]}`} alt={p.name} style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 4 }} />
                    {p.images.length > 1 ? (
                      <span
                        style={{
                          fontSize: "0.65rem",
                          color: "var(--placeholder-color)",
                          display: "block",
                          textAlign: "center",
                        }}
                      >
                        +{p.images.length - 1}
                      </span>
                    ) : null}
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td>
                {p.name}
                {p.featured ? (
                  <span className="badge badge-blue" style={{ marginLeft: "0.5rem" }}>
                    Destacado
                  </span>
                ) : null}
                {p.variants?.length ? (
                  <small style={{ display: "block", opacity: 0.75 }}>
                    {p.variants.length} variante{p.variants.length === 1 ? "" : "s"} · {p.options.map((o) => o.name).join(", ")}
                  </small>
                ) : null}
              </td>
              <td>{p.sku}</td>
              <td>{p.category?.name || "—"}</td>
              <td>{formatPrice(p)}</td>
              <td>{formatMarkup(p)}</td>
              <td>
                <span className={`badge badge-${p.isActive === false ? "red" : "green"}`}>
                  {p.isActive === false ? "Inactivo" : "Activo"}
                </span>
              </td>
              <td style={{ display: "flex", gap: "0.5rem" }}>
                <button type="button" onClick={() => navigate(`/admin/products/${p._id}/edit`)}>
                  Editar
                </button>
                <button type="button" className="btn-secondary" onClick={() => handleDelete(p._id)}>
                  Eliminar
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

export default ProductList;
