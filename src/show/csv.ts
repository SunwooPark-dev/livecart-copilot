import { emptyProduct, skuTaken, type Product } from "./catalog";
import { parseMoney } from "./money";
import type { Workspace } from "./plan";

export type CsvImportResult = {
  workspace: Workspace;
  added: number;
  held: number;
  errors: string[];
};

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(current);
      current = "";
    } else current += ch;
  }
  out.push(current);
  return out.map((cell) => cell.trim());
}

/** Import into the product library. Rows are not auto-included in the show. Duplicate SKUs are held, never overwritten. */
export function importCsv(workspace: Workspace, text: string): CsvImportResult {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) {
    return { workspace, added: 0, held: 0, errors: ["CSV needs a header and at least one row"] };
  }
  const header = splitCsvLine(lines[0]).map((cell) => cell.toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  if (["name", "sku"].some((name) => idx(name) < 0)) {
    return { workspace, added: 0, held: 0, errors: ["CSV must include name and sku columns"] };
  }
  const next: Workspace = structuredClone(workspace);
  let added = 0;
  let held = 0;
  const errors: string[] = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line);
    const sku = cols[idx("sku")] || "";
    const name = cols[idx("name")] || "";
    if (!sku || !name || skuTaken(next.products, sku)) {
      held += 1;
      continue;
    }
    const costRaw = idx("cost") >= 0 ? cols[idx("cost")] ?? "" : "";
    const priceRaw = idx("price") >= 0 ? cols[idx("price")] ?? "" : idx("target") >= 0 ? cols[idx("target")] ?? "" : "";
    const cost = parseMoney(costRaw);
    const price = parseMoney(priceRaw);
    if (costRaw && Number.isNaN(cost)) {
      held += 1;
      errors.push(`Held ${sku}: invalid cost`);
      continue;
    }
    if (priceRaw && Number.isNaN(price)) {
      held += 1;
      errors.push(`Held ${sku}: invalid price`);
      continue;
    }
    const product: Product = emptyProduct({
      name,
      sku,
      category: idx("category") >= 0 ? cols[idx("category")] || "General" : "General",
      costCents: cost,
      defaultTargetCents: price,
    });
    next.products.push(product);
    added += 1;
  }
  return { workspace: next, added, held, errors };
}
