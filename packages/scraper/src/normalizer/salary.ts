export interface SalaryParseInput {
  salaryText?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
}

export interface ParsedSalaryRange {
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
}

const MAX_PG_INT = 2_000_000_000;

const UNDISCLOSED_PATTERN =
  /\b(?:gaji\s+tidak\s+ditampilkan|tidak\s+ditampilkan|undisclosed|negotiable|nego|competitive|kompetitif|dirahasiakan|confidential|sesuai\s+kesepakatan|market\s+rate|n\/a)\b/i;

function normalizeCurrencyCode(raw: string | null | undefined, fallback = "IDR"): string {
  if (!raw) {
    return fallback;
  }
  const lower = raw.trim().toLowerCase();
  if (!lower) {
    return fallback;
  }
  if (lower.includes("usd") || lower.includes("us$") || lower.includes("$")) {
    return "USD";
  }
  if (lower.includes("sgd") || lower.includes("s$")) {
    return "SGD";
  }
  if (lower.includes("eur") || lower.includes("€")) {
    return "EUR";
  }
  if (lower.includes("gbp") || lower.includes("£")) {
    return "GBP";
  }
  if (lower.includes("myr") || lower === "rm") {
    return "MYR";
  }
  if (
    lower.includes("rp") ||
    lower.includes("idr") ||
    lower.includes("jt") ||
    lower.includes("juta")
  ) {
    return "IDR";
  }
  const upper = raw.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : fallback;
}

function detectCurrencyFromText(text: string, fallback: string): string {
  if (/(?:us\$|\$|usd\b)/i.test(text) && !/(?:s\$|sgd\b)/i.test(text)) {
    return "USD";
  }
  if (/(?:s\$|\bsgd\b)/i.test(text)) {
    return "SGD";
  }
  if (/(?:€|\beur\b)/i.test(text)) {
    return "EUR";
  }
  if (/(?:£|\bgbp\b)/i.test(text)) {
    return "GBP";
  }
  if (/(?:\brp\.?\b|\bidr\b|\bjt\b|\bjuta\b|\brb\b|\bribu\b)/i.test(text)) {
    return "IDR";
  }
  return fallback;
}

function sanitizeExplicitInt(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value);
  if (rounded <= 0 || rounded > MAX_PG_INT) {
    return null;
  }
  return rounded;
}

function unitMultiplier(unit: string | undefined): number {
  if (!unit) {
    return 1;
  }
  const lower = unit.toLowerCase();
  if (lower === "jt" || lower === "juta" || lower === "m") {
    return 1_000_000;
  }
  if (lower === "rb" || lower === "ribu" || lower === "k") {
    return 1_000;
  }
  return 1;
}

function parseNumericToken(rawNumber: string, hasUnitSuffix: boolean): number | null {
  const cleaned = rawNumber.trim();
  if (!cleaned) {
    return null;
  }

  // E.g. "5.000.000" or "3,500,000" (thousands-separated)
  if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/\./g, ""));
    return Number.isFinite(val) ? val : null;
  }
  if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/,/g, ""));
    return Number.isFinite(val) ? val : null;
  }

  // Decimal numbers with comma ("4,5") or dot ("3.5")
  if (/^\d+[,.]\d{1,2}$/.test(cleaned)) {
    if (hasUnitSuffix) {
      const val = Number(cleaned.replace(",", "."));
      return Number.isFinite(val) ? val : null;
    }
    if (cleaned.includes(",")) {
      const val = Number(cleaned.replace(",", "."));
      return Number.isFinite(val) ? val : null;
    }
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  // Plain integer ("6", "13", "4500000")
  if (/^\d+$/.test(cleaned)) {
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  return null;
}

function isPlausibleSalaryAmount(amount: number, currency: string): boolean {
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_PG_INT) {
    return false;
  }
  if (currency === "IDR") {
    return amount >= 100_000;
  }
  return amount >= 100;
}

interface ExtractedNumberToken {
  rawNumber: string;
  unit?: string;
}

export function parseSalaryRange(input: SalaryParseInput): ParsedSalaryRange {
  const baseCurrency = normalizeCurrencyCode(input.salaryCurrency, "IDR");
  const explicitMin = sanitizeExplicitInt(input.salaryMin);
  const explicitMax = sanitizeExplicitInt(input.salaryMax);

  if (explicitMin !== null || explicitMax !== null) {
    let minVal =
      explicitMin !== null && isPlausibleSalaryAmount(explicitMin, baseCurrency)
        ? explicitMin
        : null;
    let maxVal =
      explicitMax !== null && isPlausibleSalaryAmount(explicitMax, baseCurrency)
        ? explicitMax
        : null;
    if (minVal !== null && maxVal !== null && minVal > maxVal) {
      [minVal, maxVal] = [maxVal, minVal];
    }
    return {
      salaryMin: minVal,
      salaryMax: maxVal,
      salaryCurrency: baseCurrency,
    };
  }

  const text = input.salaryText?.trim();
  if (!text) {
    return {
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: baseCurrency,
    };
  }

  const detectedCurrency = detectCurrencyFromText(text, baseCurrency);

  if (UNDISCLOSED_PATTERN.test(text) && !/\d/.test(text)) {
    return {
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: detectedCurrency,
    };
  }

  // Normalize dashes and spacing around currency tokens
  const normalizedText = text.replace(/[–—]/g, "-");

  // Extract number + optional unit tokens like "4,5", "6 jt", "5.000.000", "3.5k"
  const tokenRegex = /(\d+(?:[.,]\d+)*)\s*(juta|jt|ribu|rb|k|m)?(?![a-z0-9])/gi;
  const tokens: ExtractedNumberToken[] = [];
  for (const match of normalizedText.matchAll(tokenRegex)) {
    const rawNumber = match[1];
    if (!rawNumber) {
      continue;
    }
    const unit = match[2];
    tokens.push({ rawNumber, unit });
  }

  if (tokens.length === 0) {
    return {
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: detectedCurrency,
    };
  }

  const isMaxOnly = /\b(?:up\s+to|hingga|sampai(?:\s+dengan)?|maks(?:imal)?|max\.?)\b/i.test(
    normalizedText,
  );
  const isMinOnly = /\b(?:mulai\s+dari|starting\s+(?:from|at)|min(?:imal|imum)?|from)\b/i.test(
    normalizedText,
  );

  // If 2 numbers appear in a range like "Rp 4,5 - 6 jt/bln" or "Rp 6-13jt" or "$3.5k-$5k",
  // propagate the trailing unit to the first token when the first token has no explicit unit.
  const firstToken = tokens[0];
  const secondToken = tokens[1];
  if (firstToken && secondToken) {
    const resolvedUnitSecond = secondToken.unit;
    const rawFirstAsNumber = parseNumericToken(firstToken.rawNumber, Boolean(resolvedUnitSecond));
    const canInheritUnit =
      !firstToken.unit &&
      Boolean(resolvedUnitSecond) &&
      rawFirstAsNumber !== null &&
      rawFirstAsNumber > 0 &&
      rawFirstAsNumber < 1000;
    const resolvedUnitFirst = firstToken.unit ?? (canInheritUnit ? resolvedUnitSecond : undefined);

    const parsedFirst = parseNumericToken(firstToken.rawNumber, Boolean(resolvedUnitFirst));
    const parsedSecond = parseNumericToken(secondToken.rawNumber, Boolean(resolvedUnitSecond));

    const valFirst =
      parsedFirst !== null ? Math.round(parsedFirst * unitMultiplier(resolvedUnitFirst)) : null;
    const valSecond =
      parsedSecond !== null ? Math.round(parsedSecond * unitMultiplier(resolvedUnitSecond)) : null;

    if (
      valFirst !== null &&
      valSecond !== null &&
      isPlausibleSalaryAmount(valFirst, detectedCurrency) &&
      isPlausibleSalaryAmount(valSecond, detectedCurrency)
    ) {
      const minVal = Math.min(valFirst, valSecond);
      const maxVal = Math.max(valFirst, valSecond);
      return {
        salaryMin: minVal,
        salaryMax: maxVal,
        salaryCurrency: detectedCurrency,
      };
    }
  }

  const single = tokens[0];
  if (!single) {
    return {
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: detectedCurrency,
    };
  }
  const parsedSingle = parseNumericToken(single.rawNumber, Boolean(single.unit));
  const singleAmount =
    parsedSingle !== null ? Math.round(parsedSingle * unitMultiplier(single.unit)) : null;

  if (singleAmount !== null && isPlausibleSalaryAmount(singleAmount, detectedCurrency)) {
    if (isMaxOnly) {
      return {
        salaryMin: null,
        salaryMax: singleAmount,
        salaryCurrency: detectedCurrency,
      };
    }
    if (isMinOnly) {
      return {
        salaryMin: singleAmount,
        salaryMax: null,
        salaryCurrency: detectedCurrency,
      };
    }
    return {
      salaryMin: singleAmount,
      salaryMax: singleAmount,
      salaryCurrency: detectedCurrency,
    };
  }

  return {
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: detectedCurrency,
  };
}
