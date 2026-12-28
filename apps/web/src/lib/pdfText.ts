/**
 * Browser-only PDF text extraction for unofficial transcripts.
 *
 * The PDF is read with FileReader/ArrayBuffer in the page and parsed by
 * pdf.js inside the browser. Nothing is uploaded anywhere. pdf.js is
 * dynamically imported so it only loads when a student actually picks a PDF
 * (and never during SSR / the Next.js build).
 */

export interface PdfTextResult {
  text: string;
  pages: number;
  /** False when the PDF has no selectable text (e.g. a scanned image). */
  hasText: boolean;
}

interface PositionedItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

export class PdfReadError extends Error {
  constructor(
    message: string,
    readonly kind: "password" | "invalid" | "unknown",
  ) {
    super(message);
    this.name = "PdfReadError";
  }
}

/** Group text items into visual lines by their y position, left-to-right. */
function itemsToLines(items: PositionedItem[]): string[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PositionedItem[][] = [];
  for (const item of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - item.y) <= 3) line.push(item);
    else lines.push([item]);
  }
  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    let out = "";
    let prevEnd: number | null = null;
    for (const item of line) {
      if (!item.str) continue;
      if (prevEnd !== null) {
        const gap = item.x - prevEnd;
        // Column gaps become wider spacing; normal word gaps one space.
        if (gap > 12) out += "   ";
        else if (gap > 1 && !/\s$/.test(out) && !/^\s/.test(item.str)) out += " ";
      }
      out += item.str;
      prevEnd = item.x + item.width;
    }
    return out.replace(/\s+$/g, "");
  });
}

export async function extractPdfText(file: Blob): Promise<PdfTextResult> {
  if (typeof window === "undefined") {
    throw new PdfReadError("PDF reading only works in the browser.", "unknown");
  }
  const pdfjs = await import("pdfjs-dist");
  // Served from /public so the worker is same-origin (no CDN fetch).
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  let doc;
  try {
    doc = await loadingTask.promise;
  } catch (err) {
    const name = (err as { name?: string })?.name ?? "";
    await loadingTask.destroy().catch(() => undefined);
    if (name === "PasswordException") {
      throw new PdfReadError(
        "This PDF is password-protected. Save an unprotected copy (Print → Save as PDF) and try again, or paste the transcript text.",
        "password",
      );
    }
    if (name === "InvalidPDFException") {
      throw new PdfReadError(
        "That file doesn't look like a readable PDF. Download the Unofficial Transcript PDF from MyUCLA again, or paste the transcript text.",
        "invalid",
      );
    }
    throw new PdfReadError(
      "Couldn't read that PDF in your browser. Try pasting the transcript text instead.",
      "unknown",
    );
  }

  try {
    const pages: string[] = [];
    let chars = 0;
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: PositionedItem[] = [];
      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const t = raw.transform as number[];
        items.push({ str: raw.str, x: t[4], y: t[5], width: raw.width ?? 0 });
        chars += raw.str.trim().length;
      }
      pages.push(itemsToLines(items).join("\n"));
      page.cleanup();
    }
    return { text: pages.join("\n\f\n"), pages: doc.numPages, hasText: chars >= 20 };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
