import { expect, it } from "vitest";
import { buildRGDocument, type Property, type Boletim } from "@/lib/rg-document";

for (const count of [1, 39, 40, 41, 54, 80, 101]) {
  it(`gera BRG A4 com ${count} imóveis, cabeçalho em cada página e fechamento único`, () => {
    const rows = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      number: String(i + 1),
      street_name: "Rua do Campo",
      type: "residence",
      inhabitants: 3,
    })) as Property[];
    const doc = buildRGDocument({ block_number: "2" } as Boletim, rows);
    const pages = doc.getNumberOfPages();
    expect(pages).toBe(Math.ceil(count / 40));
    const content = doc.output();
    expect(content.match(/FUNASA/g)).toHaveLength(pages);
    expect(content.match(/FA-D-05/g)).toHaveLength(1);
    expect(content.match(/Rua do Campo/g)).toHaveLength(count);
  });
}

it("repete o cabeçalho em folhas adicionais para endereços extensos", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    id: String(i),
    number: String(i + 1),
    type: "R",
    street_name:
      "Rua Comprida com nome que ultrapassa a largura de uma célula e exige quebra de linha",
  })) as Property[];
  const doc = buildRGDocument({ block_number: "1" } as Boletim, rows);
  expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  const content = doc.output();
  expect(content.match(/FUNASA/g)).toHaveLength(doc.getNumberOfPages());
  expect(content.match(/Rua Comprida/g)).toHaveLength(40);
  expect(content.match(/Assinatura do Supervisor/g)).toHaveLength(1);
});

it("mantém cabeçalhos e fechamentos separados no PDF de vários RGs", () => {
  const rows = Array.from({ length: 41 }, (_, i) => ({
    id: String(i),
    number: String(i),
    type: "R",
    street_name: "Rua Um",
  })) as Property[];
  const first = buildRGDocument({ block_number: "11", locality: "ALFA" } as Boletim, rows);
  const doc = buildRGDocument(
    { block_number: "12", locality: "BETA" } as Boletim,
    rows.slice(0, 1),
    first,
  );
  expect(doc.getNumberOfPages()).toBe(3);
  const text = doc.output();
  expect(text.match(/FA-D-05/g)).toHaveLength(2);
  expect(text.match(/ALFA/g)).toHaveLength(2);
  expect(text.match(/BETA/g)).toHaveLength(1);
  expect(text.match(/Rua Um/g)).toHaveLength(42);
});
