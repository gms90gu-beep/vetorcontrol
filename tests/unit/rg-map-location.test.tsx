import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { RGOperationalMap, type RGMapProperty } from "@/components/rg/RGOperationalMap";
import { hasRGLocation } from "@/lib/rg-location";

vi.mock("@/components/map/shared/hooks/useMapResize", () => ({ useMapResize: () => {} }));
vi.mock("@/components/map/shared/SharedRouteLayer", () => ({ SharedRouteLayer: () => null }));
vi.mock("@/components/map/shared/hooks/useResilientTileLayer", () => ({
  attachResilientTileLayer: () => ({ current: null, destroy: vi.fn() }),
}));

const properties: RGMapProperty[] = ["A", "B", "C"].map((complement, i) => ({
  id: complement, complement, number: "10", street_name: "Rua Teste", sequence: i,
  type: null, inhabitants: null, latitude: i === 2 ? null : -10 - i, longitude: -39,
}));

function Viewer({ initial = null }: { initial?: string | null }) {
  const [id, setId] = useState(initial);
  return <RGOperationalMap blockNumber="2" properties={properties} selectedId={id} onSelect={setId} />;
}

describe("RG — localizar imóvel", () => {
  it("recusa coordenadas inválidas e aceita pontos sobre um dos eixos", () => {
    for (const [latitude, longitude] of [[0, 0], [NaN, 1], [91, 0], [10, -181], [null, 1]]) {
      expect(hasRGLocation({ latitude, longitude })).toBe(false);
    }
    expect(hasRGLocation({ latitude: 0, longitude: -39 })).toBe(true);
  });

  it("abre o cadastro correto, volta à lista e reabre o mesmo marcador", () => {
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      const { container } = render(<Viewer initial="A" />);
      const popup = () => container.querySelector(".leaflet-popup-content");
      expect(popup()).toHaveTextContent("-10.000000");
      const button = screen.getByRole("button", { name: /10 · B.*Ver no mapa/ });
      fireEvent.click(button);
      expect(popup()).toHaveTextContent("-11.000000");
      expect(screen.getByRole("region")).toHaveFocus();
      fireEvent.click(container.querySelector(".leaflet-popup-close-button")!);
      fireEvent.click(screen.getByText("Voltar à lista"));
      expect(button).toHaveFocus();
      fireEvent.click(button);
      expect(popup()).toHaveTextContent("-11.000000");
      expect(scroll).toHaveBeenCalledTimes(4);
      const info = vi.spyOn(toast, "info");
      fireEvent.click(screen.getByRole("button", { name: /10 · C.*Sem GPS/ }));
      expect(info).toHaveBeenCalledWith(expect.stringContaining("Georref."));
      expect(scroll).toHaveBeenCalledTimes(4);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
});
