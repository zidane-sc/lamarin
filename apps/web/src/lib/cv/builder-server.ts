import type { AiQuotaStatus, CvBuilderDocument } from "@lamarin/db";

export function computeBuilderInputChars(doc: CvBuilderDocument): number {
  let total = 0;
  total += doc.identity.fullName.length;
  total += doc.identity.email.length;
  total += doc.identity.phone.length;
  total += doc.identity.city.length;
  total += doc.identity.linkedinUrl?.length ?? 0;
  total += doc.identity.portfolioUrl?.length ?? 0;
  total += doc.targetRole?.length ?? 0;
  total += doc.summary.text.length;

  for (const exp of doc.experiences) {
    total += exp.company.length + exp.role.length + exp.rawNotes.length;
    total += exp.toolsUsed.join(" ").length;
    for (const bullet of exp.bullets) {
      total += bullet.text.length;
    }
  }

  for (const proj of doc.projects) {
    total += proj.name.length + (proj.role?.length ?? 0) + proj.rawNotes.length;
    total += proj.toolsUsed.join(" ").length;
    for (const bullet of proj.bullets) {
      total += bullet.text.length;
    }
  }

  for (const edu of doc.educations) {
    total += edu.institution.length + edu.degreeMajor.length + (edu.achievements?.length ?? 0);
  }

  for (const cert of doc.certifications) {
    total += cert.name.length + (cert.issuer?.length ?? 0);
  }

  total +=
    doc.skills.technical.join(" ").length +
    doc.skills.tools.join(" ").length +
    doc.skills.softOrDomain.join(" ").length +
    doc.skills.languages.join(" ").length;

  return total;
}

export function hasMeaningfulBuilderContent(doc: CvBuilderDocument): boolean {
  const hasName = doc.identity.fullName.trim().length >= 2;
  if (!hasName) {
    return false;
  }

  const hasExperience = doc.experiences.some(
    (e) =>
      e.role.trim().length > 0 ||
      e.company.trim().length > 0 ||
      e.rawNotes.trim().length > 0 ||
      e.bullets.some((b) => b.text.trim().length > 0),
  );
  const hasProject = doc.projects.some(
    (p) =>
      p.name.trim().length > 0 ||
      p.rawNotes.trim().length > 0 ||
      p.bullets.some((b) => b.text.trim().length > 0),
  );
  const hasEducation = doc.educations.some(
    (edu) => edu.institution.trim().length > 0 || edu.degreeMajor.trim().length > 0,
  );
  const hasSkills =
    doc.skills.technical.length > 0 ||
    doc.skills.tools.length > 0 ||
    doc.skills.softOrDomain.length > 0;
  const hasSummary = doc.summary.text.trim().length >= 10;

  return hasExperience || hasProject || hasEducation || hasSkills || hasSummary;
}

export function buildBuilderQuotaHeaders(
  quota: AiQuotaStatus,
  fallbackWindowSeconds: number,
  options: { remainingOverride?: number; includeRetryAfter?: boolean } = {},
): Record<string, string> {
  const parsedResetMs = Date.parse(quota.resetAt);
  const nowMs = Date.now();
  const effectiveResetMs = Number.isFinite(parsedResetMs)
    ? parsedResetMs
    : nowMs + fallbackWindowSeconds * 1000;
  const resetEpochSeconds = Math.ceil(effectiveResetMs / 1000);
  const remaining = Math.max(0, options.remainingOverride ?? quota.remaining);

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(quota.limit),
    "X-RateLimit-Remaining": String(remaining),
    "X-RateLimit-Reset": String(resetEpochSeconds),
  };

  if (options.includeRetryAfter) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil((effectiveResetMs - nowMs) / 1000)));
  }

  return headers;
}
