export function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const val of values) {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return null;
}

export function firstIdString(...values: Array<string | number | null | undefined>): string | null {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
  }
  return null;
}

export function firstFiniteNumber(
  ...values: Array<string | number | null | undefined>
): number | null {
  for (const val of values) {
    if (typeof val === "number" && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === "string" && val.trim().length > 0) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}

export type SkillEntryLike =
  | string
  | {
      name?: string | null;
      title?: string | null;
      label?: string | null;
      skill?: string | null;
      value?: string | null;
    };

export function normalizeSkillEntries(
  items: readonly SkillEntryLike[] | null | undefined,
): string[] {
  if (!items || items.length === 0) {
    return [];
  }
  const result: string[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) {
        result.push(trimmed);
      }
    } else {
      const label = firstNonEmpty(item.name, item.title, item.label, item.skill, item.value);
      if (label) {
        result.push(label);
      }
    }
  }
  return result;
}

export function clampAdapterLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    return 30;
  }
  return Math.min(Math.floor(limit), 100);
}

export function sanitizeSlugSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
