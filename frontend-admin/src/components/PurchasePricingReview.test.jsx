import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import axios from "axios";
import PurchasePricingReview from "./PurchasePricingReview";

vi.mock("axios");

const pricing = {
  purchase: { _id: "p1", folio: 7, status: "received", itemsSubtotal: 5000, expensesTotal: 750, total: 5750 },
  settings: { defaultMargin: 4, rounding: "5" },
  lines: [
    {
      product: "prod1",
      variant: null,
      name: "Alimento gato",
      description: "Alimento gato 10kg",
      sku: "GATO10",
      quantity: 50,
      unitCost: 100,
      landedUnitCost: 115,
      previousCost: 110,
      currentPrice: 118,
      currentMarkup: 2.6,
      targetMargin: 4,
      marginSource: "store",
      categoryName: "",
      suggestedPrice: 120,
      suggestedMarkup: 4.3,
      referencePrices: [{ source: "Costco en línea", price: 230, url: "https://example.com" }],
      isActive: true,
    },
  ],
};

test("muestra costo real, sugerido y aplica el precio marcado", async () => {
  axios.get.mockResolvedValue({ data: pricing });
  axios.post.mockResolvedValue({ data: { message: "Precio actualizado.", updated: 1 } });
  render(<PurchasePricingReview purchaseId="p1" reloadKey={0} />);

  expect(await screen.findByText("Alimento gato 10kg")).toBeInTheDocument();
  expect(screen.getByText("↑ subió")).toBeInTheDocument();
  expect(screen.getByDisplayValue("120")).toBeInTheDocument();
  expect(screen.getByText("general")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /aplicar precios seleccionados \(1\)/i }));
  await waitFor(() =>
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining("/api/store-accounting/purchases/p1/apply-prices"),
      { prices: [{ product: "prod1", variant: null, price: 120 }] },
      expect.anything()
    )
  );
});
