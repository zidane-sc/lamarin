const BANNED_HOSTNAMES: Record<string, true> = {
  localhost: true,
  local: true,
  internal: true,
  localdomain: true,
};

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function parseIpv4Octets(hostname: string): readonly [number, number, number, number] | null {
  const parts = hostname.split(".");
  if (parts.length !== 4) {
    return null;
  }
  const [p0, p1, p2, p3] = parts;
  if (!p0 || !p1 || !p2 || !p3) {
    return null;
  }
  const decimalOctetRegex = /^(?:0|[1-9]\d{0,2})$/;
  if (
    !decimalOctetRegex.test(p0) ||
    !decimalOctetRegex.test(p1) ||
    !decimalOctetRegex.test(p2) ||
    !decimalOctetRegex.test(p3)
  ) {
    return null;
  }
  const o0 = Number(p0);
  const o1 = Number(p1);
  const o2 = Number(p2);
  const o3 = Number(p3);
  if (o0 > 255 || o1 > 255 || o2 > 255 || o3 > 255) {
    return null;
  }
  return [o0, o1, o2, o3] as const;
}

function trimTrailingDots(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 0x2e) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

function isBlockedIpv4(octets: readonly [number, number, number, number]): boolean {
  const [o0, o1, o2] = octets;
  if (o0 === 0) return true; // 0.0.0.0/8 (unspecified)
  if (o0 === 10) return true; // 10.0.0.0/8 (private)
  if (o0 === 100 && o1 >= 64 && o1 <= 127) return true; // 100.64.0.0/10 (CGNAT / cloud metadata)
  if (o0 === 127) return true; // 127.0.0.0/8 (loopback)
  if (o0 === 169 && o1 === 254) return true; // 169.254.0.0/16 (link-local & instance metadata)
  if (o0 === 172 && o1 >= 16 && o1 <= 31) return true; // 172.16.0.0/12 (private)
  if (o0 === 192 && o1 === 0 && o2 === 0) return true; // 192.0.0.0/24 (IETF protocol assignments)
  if (o0 === 192 && o1 === 0 && o2 === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (o0 === 192 && o1 === 168) return true; // 192.168.0.0/16 (private)
  if (o0 === 198 && (o1 === 18 || o1 === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (o0 === 198 && o1 === 51 && o2 === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (o0 === 203 && o1 === 0 && o2 === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (o0 >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved / broadcast
  return false;
}

function parseHexGroups(parts: readonly string[]): number[] | null {
  const words: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) {
      return null;
    }
    words.push(Number.parseInt(part, 16));
  }
  return words;
}

function parseIpv6Words(hostname: string): number[] | null {
  if (!hostname.startsWith("[") || !hostname.endsWith("]")) {
    return null;
  }
  const inner = hostname.slice(1, -1).toLowerCase();
  if (!inner || inner.includes("%")) {
    return null;
  }

  let ipv6Part = inner;
  let embeddedIpv4Words: [number, number] | null = null;

  const lastColon = inner.lastIndexOf(":");
  if (lastColon !== -1) {
    const tail = inner.slice(lastColon + 1);
    if (tail.includes(".")) {
      const ipv4 = parseIpv4Octets(tail);
      if (!ipv4) {
        return null;
      }
      embeddedIpv4Words = [(ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]];
      ipv6Part = inner.slice(0, lastColon);
      if (ipv6Part.endsWith(":")) {
        ipv6Part = `${ipv6Part}:`;
      }
    }
  }

  const doubleColonIndex = ipv6Part.indexOf("::");
  if (doubleColonIndex !== -1 && ipv6Part.indexOf("::", doubleColonIndex + 2) !== -1) {
    return null;
  }

  const targetWords = embeddedIpv4Words ? 6 : 8;
  let words: number[] = [];

  if (doubleColonIndex !== -1) {
    const leftRaw = ipv6Part.slice(0, doubleColonIndex);
    const rightRaw = ipv6Part.slice(doubleColonIndex + 2);
    const leftParts = leftRaw ? leftRaw.split(":") : [];
    const rightParts = rightRaw ? rightRaw.split(":") : [];
    const missing = targetWords - (leftParts.length + rightParts.length);
    if (missing < 1) {
      return null;
    }
    const parsedLeft = parseHexGroups(leftParts);
    const parsedRight = parseHexGroups(rightParts);
    if (!parsedLeft || !parsedRight) {
      return null;
    }
    words = [...parsedLeft, ...new Array<number>(missing).fill(0), ...parsedRight];
  } else {
    const parts = ipv6Part ? ipv6Part.split(":") : [];
    if (parts.length !== targetWords) {
      return null;
    }
    const parsed = parseHexGroups(parts);
    if (!parsed) {
      return null;
    }
    words = parsed;
  }

  if (embeddedIpv4Words) {
    words.push(embeddedIpv4Words[0], embeddedIpv4Words[1]);
  }

  return words.length === 8 ? words : null;
}

function isBlockedIpv6(words: readonly number[]): boolean {
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = words;

  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0 && w6 === 0) {
    if (w7 === 0 || w7 === 1) {
      return true;
    }
  }

  if ((w0 & 0xfe00) === 0xfc00) {
    return true;
  }

  if ((w0 & 0xffc0) === 0xfe80) {
    return true;
  }

  if ((w0 & 0xffc0) === 0xfec0) {
    return true; // fec0::/10 deprecated site-local
  }

  if ((w0 & 0xff00) === 0xff00) {
    return true;
  }

  if (w0 === 0x0100 && w1 === 0 && w2 === 0 && w3 === 0) {
    return true; // 100::/64 discard-only
  }

  if (w0 === 0x2001 && w1 === 0x0db8) {
    return true; // 2001:db8::/32 documentation
  }

  if (w0 === 0x2001 && w1 === 0) {
    return true; // 2001::/32 Teredo tunneling
  }

  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && (w5 === 0xffff || w5 === 0)) {
    return isBlockedIpv4([(w6 >> 8) & 0xff, w6 & 0xff, (w7 >> 8) & 0xff, w7 & 0xff]);
  }

  if (w0 === 0x0064 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
    return isBlockedIpv4([(w6 >> 8) & 0xff, w6 & 0xff, (w7 >> 8) & 0xff, w7 & 0xff]);
  }

  if (w0 === 0x2002) {
    return isBlockedIpv4([(w1 >> 8) & 0xff, w1 & 0xff, (w2 >> 8) & 0xff, w2 & 0xff]);
  }

  return false;
}

function isDisallowedExternalHost(rawHostname: string): boolean {
  const lower = rawHostname.toLowerCase();
  if (lower.startsWith("[")) {
    const words = parseIpv6Words(lower);
    return words === null || isBlockedIpv6(words);
  }

  const normalized = trimTrailingDots(lower);
  if (!normalized) {
    return true;
  }

  if (
    Object.hasOwn(BANNED_HOSTNAMES, normalized) ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized.endsWith(".localdomain")
  ) {
    return true;
  }

  const ipv4 = parseIpv4Octets(normalized);
  if (ipv4) {
    return isBlockedIpv4(ipv4);
  }

  if (!normalized.includes(".")) {
    return true;
  }

  return false;
}

export function safeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (isDisallowedExternalHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function safeRedirectPath(rawNext: string | null | undefined, fallback = "/cv"): string {
  const safeFallback =
    fallback.startsWith("/") && !fallback.startsWith("//") && !fallback.includes("\\")
      ? fallback
      : "/cv";

  if (!rawNext || typeof rawNext !== "string") {
    return safeFallback;
  }

  const trimmed = rawNext.trim();
  if (!trimmed || hasControlChars(trimmed)) {
    return safeFallback;
  }

  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return safeFallback;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return safeFallback;
  }

  if (
    !decoded.startsWith("/") ||
    decoded.startsWith("//") ||
    decoded.includes("\\") ||
    hasControlChars(decoded)
  ) {
    return safeFallback;
  }

  try {
    const base = "https://lamarin.local";
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base) {
      return safeFallback;
    }
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return safeFallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return safeFallback;
  }
}
