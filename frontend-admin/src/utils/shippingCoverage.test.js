import { describe, expect, it } from "vitest";
import { coverageToForm, coverageToPayload, describeTiers } from "./shippingCoverage";

describe("shippingCoverage", () => {
  it("convierte la cobertura guardada al formulario y de regreso", () => {
    const saved = { enabled: true, origin: { lat: 20.1011, lng: -98.7591 }, maxRadiusKm: 15, tiers: [{ upToKm: 5, cost: 30 }] };
    const form = coverageToForm(saved);
    expect(form).toEqual({ enabled: true, lat: "20.1011", lng: "-98.7591", maxRadiusKm: "15", tiers: [{ upToKm: "5", cost: "30" }] });
    expect(coverageToPayload(form)).toEqual(saved);
  });

  it("sin cobertura guardada queda apagada y vacía", () => {
    expect(coverageToForm(undefined)).toEqual({ enabled: false, lat: "", lng: "", maxRadiusKm: "", tiers: [] });
    expect(coverageToPayload(coverageToForm(null)).origin).toEqual({ lat: null, lng: null });
  });

  it("arma los tramos de la bodega al radio, en orden", () => {
    const segments = describeTiers({
      tiers: [{ upToKm: "10", cost: "50" }, { upToKm: "5", cost: "30" }, { upToKm: "", cost: "" }],
      cost: "70",
      maxRadiusKm: "15",
    });
    expect(segments).toEqual([
      { fromKm: 0, toKm: 5, cost: 30 },
      { fromKm: 5, toKm: 10, cost: 50 },
      { fromKm: 10, toKm: 15, cost: 70 },
    ]);
  });

  it("si las tarifas llegan al radio no agrega el tramo final; sin costo base queda null", () => {
    expect(describeTiers({ tiers: [{ upToKm: "15", cost: "40" }], cost: "", maxRadiusKm: "15" })).toEqual([{ fromKm: 0, toKm: 15, cost: 40 }]);
    expect(describeTiers({ tiers: [{ upToKm: "5", cost: "0" }], cost: "", maxRadiusKm: "8" })).toEqual([
      { fromKm: 0, toKm: 5, cost: 0 },
      { fromKm: 5, toKm: 8, cost: null },
    ]);
  });

  it("sin radio no hay tramos y descarta tarifas más allá del radio", () => {
    expect(describeTiers({ tiers: [{ upToKm: "5", cost: "30" }], cost: "70", maxRadiusKm: "" })).toEqual([]);
    expect(describeTiers({ tiers: [{ upToKm: "20", cost: "30" }], cost: "70", maxRadiusKm: "10" })).toEqual([{ fromKm: 0, toKm: 10, cost: 70 }]);
  });
});
