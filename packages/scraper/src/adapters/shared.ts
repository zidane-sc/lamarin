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

export const MAX_PER_COMPANY_PER_PORTAL = 12;

export function clampAdapterLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    return 100;
  }
  return Math.min(Math.floor(limit), 4000);
}

const INDONESIA_ELIGIBLE_REMOTE_LOCATION_REGEX =
  /\b(?:worldwide|anywhere|global|indonesia|apac|asia(?:\s+pacific)?|southeast\s+asia)\b/i;

export function isIndonesiaEligibleRemoteLocation(rawLocation: string | null | undefined): boolean {
  const trimmed = rawLocation?.trim();
  if (!trimmed) {
    return true;
  }
  return INDONESIA_ELIGIBLE_REMOTE_LOCATION_REGEX.test(trimmed);
}

export function trimChar(
  value: string,
  char: string,
  options: { start?: boolean; end?: boolean } = {},
): string {
  if (value.length === 0 || char.length === 0) {
    return value;
  }

  const trimStart = options.start ?? true;
  const trimEnd = options.end ?? true;
  if (!trimStart && !trimEnd) {
    return value;
  }

  if (char.length === 1) {
    const code = char.charCodeAt(0);
    let start = 0;
    let end = value.length;

    if (trimStart) {
      while (start < end && value.charCodeAt(start) === code) {
        start += 1;
      }
    }

    if (trimEnd) {
      while (end > start && value.charCodeAt(end - 1) === code) {
        end -= 1;
      }
    }

    return start === 0 && end === value.length ? value : value.slice(start, end);
  }

  let start = 0;
  let end = value.length;

  if (trimStart) {
    while (end - start >= char.length && value.startsWith(char, start)) {
      start += char.length;
    }
  }

  if (trimEnd) {
    while (end - start >= char.length && value.endsWith(char, end)) {
      end -= char.length;
    }
  }

  return start === 0 && end === value.length ? value : value.slice(start, end);
}

export function trimTrailingChar(value: string, char: string): string {
  return trimChar(value, char, { start: false, end: true });
}

export function sanitizeSlugSegment(raw: string): string {
  const collapsed = raw.trim().replace(/[^a-zA-Z0-9._-]+/g, "-");
  return trimChar(collapsed, "-");
}
