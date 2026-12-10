const MAX_FILENAME_CHARS = 120;

export function sanitizePdfDownloadFilename(rawName: string | null | undefined): string {
  const baseName = (rawName ?? "").split(/[\\/]/).pop() ?? "";
  let cleaned = "";
  for (let i = 0; i < baseName.length; i += 1) {
    const code = baseName.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      continue;
    }
    const ch = baseName[i];
    if (ch === '"' || ch === "'" || ch === ";" || ch === "\\") {
      cleaned += "_";
    } else {
      cleaned += ch;
    }
  }

  const collapsed = cleaned.replace(/\s+/g, " ").trim().slice(0, MAX_FILENAME_CHARS);
  if (!collapsed) {
    return "cv-lamarin.pdf";
  }

  return collapsed.toLowerCase().endsWith(".pdf") ? collapsed : `${collapsed}.pdf`;
}

export function buildPdfContentDisposition(
  rawName: string | null | undefined,
  mode: "inline" | "attachment",
): string {
  const utf8Name = sanitizePdfDownloadFilename(rawName);
  const asciiFallback =
    utf8Name
      .replace(/[^\x20-\x7e]/g, "_")
      .replace(/"/g, "_")
      .trim() || "cv-lamarin.pdf";

  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`;
}
