"use client";

import { getSectionHeadingLabel } from "@lamarin/ai/cv-builder-client";
import type { CvBuilderDocument, CvBuilderSectionKey } from "@lamarin/db";
import { cn } from "@/components/ui/cn";

export interface CvBuilderAtsPreviewProps {
  document: CvBuilderDocument;
  onHighlightUnverified?: () => void;
  className?: string;
}

const PLACEHOLDER_TOKEN_REGEX = /(\[(?:isi\s+angka[^\]]*|fill\s+in\s+metric[^\]]*|X%)\])/gi;

function renderBulletTextWithHighlight(
  text: string,
  highlightPlaceholder: boolean,
  onHighlightClick?: () => void,
) {
  if (!highlightPlaceholder || !PLACEHOLDER_TOKEN_REGEX.test(text)) {
    return <span>{text}</span>;
  }

  PLACEHOLDER_TOKEN_REGEX.lastIndex = 0;
  const parts = text.split(PLACEHOLDER_TOKEN_REGEX);
  let charOffset = 0;

  return (
    <span>
      {parts.map((part) => {
        const offsetKey = charOffset;
        charOffset += part.length;
        if (!part) {
          return null;
        }
        PLACEHOLDER_TOKEN_REGEX.lastIndex = 0;
        if (PLACEHOLDER_TOKEN_REGEX.test(part)) {
          return (
            <button
              key={`ph-${offsetKey}-${part}`}
              type="button"
              onClick={onHighlightClick}
              title="Klik untuk mengisi atau menghapus angka ini di editor"
              className="mx-0.5 inline-block cursor-pointer rounded bg-[#FEF3C7] px-1 py-0.5 font-semibold text-[#92400E] underline decoration-dashed hover:bg-[#FDE68A]"
            >
              {part}
            </button>
          );
        }
        return <span key={`tx-${offsetKey}`}>{part}</span>;
      })}
    </span>
  );
}

export function CvBuilderAtsPreview({
  document: doc,
  onHighlightUnverified,
  className,
}: CvBuilderAtsPreviewProps) {
  const isCompact = doc.density === "compact";
  const isClassic = doc.templateKey === "classic-ats";
  const isModern = doc.templateKey === "modern-minimal";

  const contactItems = [
    doc.identity.city.trim(),
    doc.identity.phone.trim(),
    doc.identity.email.trim(),
    doc.identity.linkedinUrl?.trim() ?? "",
    doc.identity.portfolioUrl?.trim() ?? "",
  ].filter(Boolean);

  const renderSection = (sectionKey: CvBuilderSectionKey) => {
    const headingLabel = getSectionHeadingLabel(sectionKey, doc.language);
    const headingClass = cn(
      "border-b pb-0.5 font-extrabold uppercase tracking-wider",
      isCompact ? "text-[10.5px]" : "text-[11.5px]",
      isModern ? "border-[#0F766E] text-[#0F766E]" : "border-[#334155] text-[#111827]",
    );

    if (sectionKey === "summary") {
      if (!doc.summary.visible || !doc.summary.text.trim()) {
        return null;
      }
      return (
        <section key="summary" className={isCompact ? "mt-2.5" : "mt-3.5"}>
          <h3 className={headingClass}>{headingLabel}</h3>
          <p
            className={cn(
              "mt-1.5 break-words text-[#111827]",
              isCompact ? "text-[10.5px] leading-[1.34]" : "text-[11.5px] leading-[1.45]",
            )}
          >
            {doc.summary.text}
          </p>
        </section>
      );
    }

    if (sectionKey === "experience") {
      const populated = doc.experiences.filter(
        (e) => e.role.trim() || e.company.trim() || e.bullets.length > 0 || e.rawNotes.trim(),
      );
      if (populated.length === 0) {
        return null;
      }

      return (
        <section key="experience" className={isCompact ? "mt-2.5" : "mt-3.5"}>
          <h3 className={headingClass}>{headingLabel}</h3>
          <div className={cn("mt-1.5", isCompact ? "space-y-2" : "space-y-2.5")}>
            {populated.map((exp) => {
              const period = [
                exp.startDate.trim(),
                exp.isCurrent
                  ? doc.language === "en"
                    ? "Present"
                    : "Sekarang"
                  : exp.endDate.trim(),
              ]
                .filter(Boolean)
                .join(" – ");

              const companyLine = [exp.company.trim(), exp.location?.trim() ?? ""]
                .filter(Boolean)
                .join(" — ");

              const displayBullets =
                exp.bullets.length > 0
                  ? exp.bullets
                  : exp.rawNotes.trim()
                    ? [
                        {
                          id: `${exp.id}_raw`,
                          text: exp.rawNotes.trim(),
                          provenance: "user" as const,
                          verifiedByUser: true,
                        },
                      ]
                    : [];

              return (
                <div key={exp.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p
                      className={cn(
                        "font-bold text-[#111827]",
                        isCompact ? "text-[11px]" : "text-[12px]",
                      )}
                    >
                      {exp.role.trim() || exp.company.trim()}
                    </p>
                    {period ? (
                      <span
                        className={cn(
                          "shrink-0 text-[#475569]",
                          isCompact ? "text-[10px]" : "text-[11px]",
                        )}
                      >
                        {period}
                      </span>
                    ) : null}
                  </div>
                  {companyLine ? (
                    <p
                      className={cn(
                        "italic text-[#475569]",
                        isCompact ? "text-[10px]" : "text-[11px]",
                      )}
                    >
                      {companyLine}
                    </p>
                  ) : null}
                  {displayBullets.length > 0 ? (
                    <ul
                      className={cn(
                        "mt-1 list-disc pl-4 text-[#111827]",
                        isCompact
                          ? "space-y-0.5 text-[10.5px] leading-[1.34]"
                          : "space-y-1 text-[11.5px] leading-[1.42]",
                      )}
                    >
                      {displayBullets.map((b) => (
                        <li key={b.id} className="break-words">
                          {renderBulletTextWithHighlight(
                            b.text,
                            b.provenance === "ai_needs_review" && !b.verifiedByUser,
                            onHighlightUnverified,
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (sectionKey === "projects") {
      const populated = doc.projects.filter(
        (p) => p.name.trim() || p.bullets.length > 0 || p.rawNotes.trim(),
      );
      if (populated.length === 0) {
        return null;
      }

      return (
        <section key="projects" className={isCompact ? "mt-2.5" : "mt-3.5"}>
          <h3 className={headingClass}>{headingLabel}</h3>
          <div className={cn("mt-1.5", isCompact ? "space-y-2" : "space-y-2.5")}>
            {populated.map((proj) => {
              const titleLeft = [proj.name.trim(), proj.role?.trim() ?? ""]
                .filter(Boolean)
                .join(" — ");
              const displayBullets =
                proj.bullets.length > 0
                  ? proj.bullets
                  : proj.rawNotes.trim()
                    ? [
                        {
                          id: `${proj.id}_raw`,
                          text: proj.rawNotes.trim(),
                          provenance: "user" as const,
                          verifiedByUser: true,
                        },
                      ]
                    : [];

              return (
                <div key={proj.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p
                      className={cn(
                        "font-bold text-[#111827]",
                        isCompact ? "text-[11px]" : "text-[12px]",
                      )}
                    >
                      {titleLeft}
                    </p>
                    {proj.period?.trim() ? (
                      <span
                        className={cn(
                          "shrink-0 text-[#475569]",
                          isCompact ? "text-[10px]" : "text-[11px]",
                        )}
                      >
                        {proj.period.trim()}
                      </span>
                    ) : null}
                  </div>
                  {proj.url?.trim() ? (
                    <p
                      className={cn(
                        "break-all italic text-[#475569]",
                        isCompact ? "text-[10px]" : "text-[10.5px]",
                      )}
                    >
                      {proj.url.trim()}
                    </p>
                  ) : null}
                  {displayBullets.length > 0 ? (
                    <ul
                      className={cn(
                        "mt-1 list-disc pl-4 text-[#111827]",
                        isCompact
                          ? "space-y-0.5 text-[10.5px] leading-[1.34]"
                          : "space-y-1 text-[11.5px] leading-[1.42]",
                      )}
                    >
                      {displayBullets.map((b) => (
                        <li key={b.id} className="break-words">
                          {renderBulletTextWithHighlight(
                            b.text,
                            b.provenance === "ai_needs_review" && !b.verifiedByUser,
                            onHighlightUnverified,
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (sectionKey === "education") {
      const populated = doc.educations.filter((e) => e.institution.trim() || e.degreeMajor.trim());
      if (populated.length === 0) {
        return null;
      }

      return (
        <section key="education" className={isCompact ? "mt-2.5" : "mt-3.5"}>
          <h3 className={headingClass}>{headingLabel}</h3>
          <div className={cn("mt-1.5", isCompact ? "space-y-1.5" : "space-y-2")}>
            {populated.map((edu) => {
              const years = [edu.startYear?.trim() ?? "", edu.endYear?.trim() ?? ""]
                .filter(Boolean)
                .join(" – ");
              const degreeLine = [
                edu.degreeMajor.trim(),
                edu.showGpa && edu.gpa?.trim()
                  ? `${doc.language === "en" ? "GPA" : "IPK"}: ${edu.gpa.trim()}`
                  : "",
              ]
                .filter(Boolean)
                .join("  |  ");

              return (
                <div key={edu.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p
                      className={cn(
                        "font-bold text-[#111827]",
                        isCompact ? "text-[11px]" : "text-[12px]",
                      )}
                    >
                      {edu.institution.trim()}
                    </p>
                    {years ? (
                      <span
                        className={cn(
                          "shrink-0 text-[#475569]",
                          isCompact ? "text-[10px]" : "text-[11px]",
                        )}
                      >
                        {years}
                      </span>
                    ) : null}
                  </div>
                  {degreeLine ? (
                    <p
                      className={cn(
                        "text-[#111827]",
                        isCompact ? "text-[10.5px]" : "text-[11.5px]",
                      )}
                    >
                      {degreeLine}
                    </p>
                  ) : null}
                  {edu.achievements?.trim() ? (
                    <ul
                      className={cn(
                        "mt-0.5 list-disc pl-4 text-[#475569]",
                        isCompact ? "text-[10px]" : "text-[11px]",
                      )}
                    >
                      <li className="break-words">{edu.achievements.trim()}</li>
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (sectionKey === "skills") {
      const groups: Array<{ label: string; items: string[] }> = [];
      if (doc.skills.technical.length > 0) {
        groups.push({
          label: doc.language === "en" ? "Technical Skills" : "Keahlian Teknis",
          items: doc.skills.technical,
        });
      }
      if (doc.skills.tools.length > 0) {
        groups.push({
          label: doc.language === "en" ? "Tools & Platforms" : "Alat & Platform",
          items: doc.skills.tools,
        });
      }
      if (doc.skills.softOrDomain.length > 0) {
        groups.push({
          label: doc.language === "en" ? "Domain Competencies" : "Kompetensi Bidang",
          items: doc.skills.softOrDomain,
        });
      }
      if (doc.skills.languages.length > 0) {
        groups.push({
          label: doc.language === "en" ? "Languages" : "Bahasa",
          items: doc.skills.languages,
        });
      }
      if (groups.length === 0) {
        return null;
      }

      return (
        <section key="skills" className={isCompact ? "mt-2.5" : "mt-3.5"}>
          <h3 className={headingClass}>{headingLabel}</h3>
          <div
            className={cn(
              "mt-1.5 space-y-1 text-[#111827]",
              isCompact ? "text-[10.5px] leading-[1.34]" : "text-[11.5px] leading-[1.42]",
            )}
          >
            {groups.map((group) => (
              <p key={group.label} className="break-words">
                <span className="font-semibold">{group.label}:</span> {group.items.join(", ")}
              </p>
            ))}
          </div>
        </section>
      );
    }

    if (sectionKey === "certifications") {
      const populated = doc.certifications.filter((c) => c.name.trim());
      if (populated.length === 0) {
        return null;
      }
      return (
        <section key="certifications" className={isCompact ? "mt-2.5" : "mt-3.5"}>
          <h3 className={headingClass}>{headingLabel}</h3>
          <ul
            className={cn(
              "mt-1.5 list-disc space-y-0.5 pl-4 text-[#111827]",
              isCompact ? "text-[10.5px]" : "text-[11.5px]",
            )}
          >
            {populated.map((cert) => {
              const line = [cert.name.trim(), cert.issuer?.trim() ?? "", cert.year?.trim() ?? ""]
                .filter(Boolean)
                .join(" — ");
              return (
                <li key={cert.id} className="break-words">
                  {line}
                </li>
              );
            })}
          </ul>
        </section>
      );
    }

    return null;
  };

  return (
    <div
      data-testid="cv-builder-ats-sheet"
      className={cn(
        "mx-auto w-full max-w-[794px] rounded-xl border border-[#CBD5E1] bg-white text-[#111827] shadow-card",
        isCompact ? "px-5 py-5 sm:px-7 sm:py-6" : "px-6 py-6 sm:px-9 sm:py-8",
        className,
      )}
    >
      {/* Document Header */}
      <header className={cn(isClassic ? "text-center" : "text-left")}>
        <h2
          className={cn(
            "break-words font-extrabold tracking-tight text-[#111827]",
            isCompact ? "text-[19px]" : "text-[22px]",
          )}
        >
          {doc.identity.fullName.trim() || "Nama Lengkap Kandidat"}
        </h2>
        {doc.targetRole?.trim() ? (
          <p
            className={cn(
              "mt-0.5 font-bold",
              isCompact ? "text-[11.5px]" : "text-[12.5px]",
              isModern ? "text-[#0F766E]" : "text-[#111827]",
            )}
          >
            {doc.targetRole.trim()}
          </p>
        ) : null}
        {contactItems.length > 0 ? (
          <p
            className={cn(
              "mt-1 break-words text-[#475569]",
              isCompact ? "text-[10px]" : "text-[11px]",
            )}
          >
            {contactItems.join("  |  ")}
          </p>
        ) : (
          <p className="mt-1 text-[10.5px] italic text-[#94A3B8]">Kota | No. HP | Email aktif</p>
        )}
      </header>

      {/* Sections rendered strictly in 1-column order */}
      {doc.sectionOrder.map((key) => renderSection(key))}
    </div>
  );
}
