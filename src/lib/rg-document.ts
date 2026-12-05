import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { format } from "date-fns";
import { comparePropertyOrder } from "./property-order";

export type Property = {
  id: string;
  street_name: string | null;
  side: string | null;
  number: string;
  sequence: number | null;
  complement: string | null;
  type: string;
  inhabitants: number | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  geocoded_at: string | null;
  had_previous_focus: boolean | null;
  status: string | null;
  // Status real de campo, derivado da última visita (tabela visits/visit_status) —
  // NÃO confundir com `status` acima, que é property_status (raramente muda).
  visit_status?: string | null;
  last_visit_date?: string | null;
};

export type Boletim = {
  id: string;
  block_id: string | null;
  block_number: string | null;
  agent_id: string;
  uf: string | null;
  municipality: string | null;
  locality: string | null;
  sublocality: string | null;
  district: string | null;
  subdistrict: string | null;
  category_1: string | null;
  category_2: string | null;
  sequence: string | null;
  side: string | null;
  inspector_general: string | null;
  inspector: string | null;
  team_lead: string | null;
  agent_name: string | null;
  agent_registration: string | null;
  created_at: string;
};

export function tipoCodigo(t: string): "R" | "C" | "TB" | "PE" | "O" {
  const x = (t || "").toLowerCase();
  if (x === "residence" || x === "residential" || x === "r") return "R";
  if (x === "commerce" || x === "commercial" || x === "c") return "C";
  if (x === "vacant_lot" || x === "tb") return "TB";
  if (x === "strategic_point" || x === "pe") return "PE";
  return "O";
}

export function buildRGDocument(boletim: Boletim, rows: Property[], previous?: jsPDF) {
  const offset = previous?.getNumberOfPages() ?? 0;
  const doc = previous ? previous.addPage() : new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const imoveis = [...rows].sort(comparePropertyOrder);
  const counts = { R: 0, C: 0, TB: 0, PE: 0, O: 0 };
  imoveis.forEach((p) => counts[tipoCodigo(p.type)]++);
  const totalImoveis = imoveis.length;
  const totalHabitantes = imoveis.reduce((n, p) => n + (p.inhabitants || 0), 0);
  const geo = imoveis.filter((p) => p.latitude != null && p.longitude != null).length;
  const gpsStats = {
    total: totalImoveis,
    geo,
    pendentes: totalImoveis - geo,
    cobertura: totalImoveis ? (100 * geo) / totalImoveis : 0,
  };
  // Reservar o cabeçalho e o fechamento antes de distribuir as linhas.
  const tableY = 62;
  const body = imoveis.map((p) => [
    p.street_name || "",
    p.side || "",
    p.number || "",
    p.sequence != null ? String(p.sequence) : "",
    p.complement || "",
    tipoCodigo(p.type),
    String(p.inhabitants ?? 0),
  ]);

  autoTable(doc, {
    startY: tableY,
    head: [["Rua ou Logradouro", "Lado", "Número", "SEQ", "Comp.", "Tipo", "Hab."]],
    body,
    theme: "grid",
    styles: {
      fontSize: 8,
      cellPadding: { top: 0.45, bottom: 0.45, left: 1, right: 1 },
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
    },
    headStyles: { fillColor: [230, 230, 230], textColor: [0, 0, 0], fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 72 },
      1: { cellWidth: 14, halign: "center" },
      2: { cellWidth: 22, halign: "center" },
      3: { cellWidth: 14, halign: "center" },
      4: { cellWidth: 36, halign: "center" },
      5: { cellWidth: 16, halign: "center" },
      6: { cellWidth: 16, halign: "center" },
    },
    margin: { left: 10, right: 10, top: 62, bottom: 63 },
    rowPageBreak: "avoid",
  });

  const finalY = (doc as any).lastAutoTable.finalY + 4;
  autoTable(doc, {
    startY: finalY,
    head: [["R", "C", "TB", "PE", "O", "Total Geral", "Habitantes"]],
    body: [
      [
        String(counts.R),
        String(counts.C),
        String(counts.TB),
        String(counts.PE),
        String(counts.O),
        String(totalImoveis),
        String(totalHabitantes),
      ],
    ],
    theme: "grid",
    styles: {
      fontSize: 9,
      cellPadding: 0.8,
      halign: "center",
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
    },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: "bold" },
    margin: { left: 10, right: 10, bottom: 8 },
  });

  autoTable(doc, {
    startY: (doc as any).lastAutoTable.finalY + 2,
    head: [["Imóveis", "Georreferenciados", "Pendentes", "Cobertura GPS"]],
    body: [
      [
        String(gpsStats.total),
        String(gpsStats.geo),
        String(gpsStats.pendentes),
        `${gpsStats.cobertura.toFixed(2)}%`,
      ],
    ],
    theme: "grid",
    styles: {
      fontSize: 9,
      cellPadding: 0.8,
      halign: "center",
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
    },
    headStyles: { fillColor: [220, 240, 230], textColor: [0, 0, 0], fontStyle: "bold" },
    margin: { left: 10, right: 10, bottom: 8 },
  });

  const sigY = (doc as any).lastAutoTable.finalY + 14;
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.line(15, sigY, 95, sigY);
  doc.text("Assinatura do Agente", 55, sigY + 4, { align: "center" });
  doc.line(110, sigY, 195, sigY);
  doc.text("Assinatura do Supervisor", 152, sigY + 4, { align: "center" });

  doc.setFontSize(7);
  doc.text(
    `Nº Agente: ${boletim.agent_registration || "—"}    Data: ${format(new Date(), "dd/MM/yyyy")}`,
    15,
    sigY + 12,
  );
  doc.text("FA-D-05", pageWidth - 15, sigY + 12, { align: "right" });

  const pages = doc.getNumberOfPages() - offset;
  for (let idx = 0; idx < pages; idx++) {
    doc.setPage(offset + idx + 1);
    doc.setDrawColor(0);
    doc.setLineWidth(0.1);
    doc.setTextColor(0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("MINISTÉRIO DA SAÚDE - FUNASA", pageWidth / 2, 12, { align: "center" });
    doc.setFontSize(10);
    doc.text("BOLETIM DE RECONHECIMENTO GEOGRÁFICO (BRG)", pageWidth / 2, 17, { align: "center" });

    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    const h1y = 24;
    const labels1 = [
      ["UF", boletim.uf || ""],
      ["Município", boletim.municipality || ""],
      ["Localidade", boletim.locality || ""],
      ["Sublocal", boletim.sublocality || ""],
    ];
    const labels2 = [
      ["Distrito", boletim.district || ""],
      ["Subdistrito", boletim.subdistrict || ""],
      ["Categoria 1", boletim.category_1 || ""],
      ["Categoria 2", boletim.category_2 || ""],
    ];
    const labels3 = [
      ["Quarteirão", boletim.block_number || ""],
      ["Sequência", boletim.sequence || ""],
      ["Lado", boletim.side || ""],
      ["Folha", `${idx + 1}/${pages}`],
    ];
    const drawRow = (y: number, items: string[][]) => {
      const colW = (pageWidth - 20) / items.length;
      items.forEach(([lbl, val], i) => {
        const x = 10 + i * colW;
        doc.rect(x, y, colW, 8);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.5);
        doc.text(lbl.toUpperCase(), x + 1.5, y + 3);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        const value = String(val).replace(/\s+/g, " ");
        doc.setFontSize(Math.min(9, (9 * (colW - 3)) / Math.max(1, doc.getTextWidth(value))));
        doc.text(value, x + 1.5, y + 7);
      });
    };
    drawRow(h1y, labels1);
    drawRow(h1y + 8, labels2);
    drawRow(h1y + 16, labels3);

    const ry = h1y + 26;
    const resp = [
      ["Inspetor Geral", boletim.inspector_general || ""],
      ["Inspetor", boletim.inspector || ""],
      ["Chefe de Equipe", boletim.team_lead || ""],
      ["Agente", boletim.agent_name || ""],
    ];
    drawRow(ry, resp);
  }
  return doc;
}

export function downloadRG(boletim: Boletim, rows: Property[]) {
  const doc = buildRGDocument(boletim, rows);
  doc.save(`BRG_Q${boletim.block_number || "SN"}_${format(new Date(), "yyyy-MM-dd")}.pdf`);
}
