import { formatCents } from "./money";
import { isVerified, saleFor, showLotViews, showStats, type Workspace } from "./plan";
import { lotStatus } from "./lots";

function esc(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrap(lines: string[], pageHeight = 720): string[][] {
  const pages: string[][] = [];
  for (const line of lines) {
    if (!pages.length || pages[pages.length - 1].length >= 48) pages.push([]);
    pages[pages.length - 1].push(line.slice(0, 96));
  }
  if (!pages.length) pages.push(["(empty)"]);
  return pages;
}

/** Minimal multi-page PDF for the Show Card / run sheet. DRAFT or STALE when unverified. */
export function buildShowCardPdf(workspace: Workspace): Uint8Array {
  const verified = isVerified(workspace);
  const stats = showStats(workspace);
  const mark = !workspace.session.verifiedHash ? "DRAFT" : verified ? "VERIFIED SNAPSHOT" : "STALE PLAN";
  const lines: string[] = [
    "LiveCart Show Card",
    workspace.session.title,
    mark,
    `Lots ${stats.productCount}  Costs covered ${stats.readyCount}  Issues ${stats.attentionCount}`,
    `Estimated profit (calculable only): ${stats.totalExpectedProfit === null ? "unknown" : formatCents(Math.round(stats.totalExpectedProfit * 100))}`,
    `Fee rule ${workspace.session.feeRule.version}  ${workspace.session.feeRule.official ? "official" : "example"}  ${workspace.session.feeRule.source}`,
    "",
  ];
  for (const lot of showLotViews(workspace)) {
    const row = lotStatus(lot, workspace.session.feeRule);
    const sale = saleFor(workspace, lot.id);
    const floor = row.minSellPrice === null ? "unknown" : formatCents(Math.round(row.minSellPrice * 100));
    const profit = row.expectedProfit === null ? "unknown" : formatCents(Math.round(row.expectedProfit * 100));
    const saleLabel = !sale ? "unsold" : sale.type === "skip" ? "skipped" : `sold ${formatCents(sale.recorded_price)}`;
    lines.push(`${lot.name}  ${lot.sku}`);
    lines.push(`DO NOT SELL BELOW  ${floor}`);
    lines.push(`Status ${row.displayStatus}  Profit ${profit}  ${saleLabel}`);
    lines.push("");
  }
  return encodePdf(wrap(lines), mark);
}

function encodePdf(pages: string[][], watermark: string): Uint8Array {
  const objects: string[] = [];
  const kids: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  const pageIds: number[] = [];
  const contentIds: number[] = [];
  // We'll assign ids after we know counts: 1 catalog, 2 pages, then pages and contents and font
  const fontIdPlaceholder = 0;
  const pageCount = pages.length;
  const firstPageId = 3;
  const fontId = firstPageId + pageCount * 2;
  for (let i = 0; i < pageCount; i += 1) {
    const pageId = firstPageId + i * 2;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    contentIds.push(contentId);
    kids.push(`${pageId} 0 R`);
  }
  objects.push(`<< /Type /Pages /Count ${pageCount} /Kids [${kids.join(" ")}] >>`);

  const built: { id: number; body: string }[] = [
    { id: 1, body: objects[0] },
    { id: 2, body: objects[1] },
  ];
  for (let i = 0; i < pageCount; i += 1) {
    const pageId = pageIds[i];
    const contentId = contentIds[i];
    built.push({
      id: pageId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R /F2 ${fontId + 1} 0 R >> >> >>`,
    });
    const streamLines = [
      "BT",
      `/F2 48 Tf 0.9 0.85 0.85 rg 80 400 Td (${esc(watermark)}) Tj 0 g`,
      "ET BT",
      "/F1 12 Tf 48 740 Td",
    ];
    pages[i].forEach((line, index) => {
      const font = line.startsWith("DO NOT SELL BELOW") ? "/F2 22 Tf" : "/F1 12 Tf";
      if (index === 0) {
        streamLines.push("/F2 18 Tf (LiveCart Show Card) Tj");
        streamLines.push("/F1 12 Tf 0 -22 Td");
        return;
      }
      streamLines.push(`${font} (${esc(line)}) Tj 0 -16 Td`);
    });
    streamLines.push("ET");
    const stream = streamLines.join("\n");
    built.push({
      id: contentId,
      body: `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    });
  }
  built.push({ id: fontId, body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>" });
  built.push({ id: fontId + 1, body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>" });
  built.sort((a, b) => a.id - b.id);

  let out = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of built) {
    offsets[obj.id] = out.length;
    out += `${obj.id} 0 obj\n${obj.body}\nendobj\n`;
  }
  const xref = out.length;
  const maxId = built[built.length - 1].id;
  out += `xref\n0 ${maxId + 1}\n`;
  out += "0000000000 65535 f \n";
  for (let i = 1; i <= maxId; i += 1) {
    const offset = offsets[i] ?? 0;
    out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer << /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

export function downloadPdf(filename: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
