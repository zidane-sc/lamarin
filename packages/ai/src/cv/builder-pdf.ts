import fontkit from "@cantoo/fontkit";
import { PDFDocument, type PDFFont, type PDFPage, type RGB, rgb } from "@cantoo/pdf-lib";
import type { CvBuilderDocument, CvBuilderSectionKey } from "@lamarin/db";
import { getSectionHeadingLabel } from "./builder-core";

export interface BuilderPdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

interface TemplateTheme {
  marginX: number;
  marginY: number;
  nameSize: number;
  contactSize: number;
  headingSize: number;
  subheadingSize: number;
  bodySize: number;
  lineHeightMultiplier: number;
  sectionGap: number;
  entryGap: number;
  bulletGap: number;
  headerAlign: "center" | "left";
  accentColor: RGB;
  headingColor: RGB;
  inkColor: RGB;
  mutedColor: RGB;
  ruleColor: RGB;
  ruleThickness: number;
}

function getTemplateTheme(doc: CvBuilderDocument): TemplateTheme {
  const isCompact = doc.density === "compact";
  const baseBody = isCompact ? 9.2 : 10;
  const margin = isCompact ? 38 : 46;
  const lineMult = isCompact ? 1.26 : 1.34;

  if (doc.templateKey === "modern-minimal") {
    return {
      marginX: margin,
      marginY: margin,
      nameSize: isCompact ? 16 : 17.5,
      contactSize: isCompact ? 8.6 : 9,
      headingSize: isCompact ? 9.8 : 10.5,
      subheadingSize: isCompact ? 9.5 : 10.2,
      bodySize: baseBody,
      lineHeightMultiplier: lineMult,
      sectionGap: isCompact ? 9 : 13,
      entryGap: isCompact ? 6 : 8.5,
      bulletGap: isCompact ? 2 : 3,
      headerAlign: "left",
      accentColor: rgb(0.059, 0.463, 0.431), // #0F766E subtle Pacific Teal
      headingColor: rgb(0.059, 0.463, 0.431),
      inkColor: rgb(0.067, 0.094, 0.153), // #111827
      mutedColor: rgb(0.28, 0.34, 0.42),
      ruleColor: rgb(0.059, 0.463, 0.431),
      ruleThickness: 1,
    };
  }

  return {
    marginX: margin,
    marginY: margin,
    nameSize: isCompact ? 15.5 : 17,
    contactSize: isCompact ? 8.6 : 9,
    headingSize: isCompact ? 9.8 : 10.5,
    subheadingSize: isCompact ? 9.5 : 10.2,
    bodySize: baseBody,
    lineHeightMultiplier: lineMult,
    sectionGap: isCompact ? 9 : 12,
    entryGap: isCompact ? 5.5 : 8,
    bulletGap: isCompact ? 2 : 2.5,
    headerAlign: doc.templateKey === "classic-ats" ? "center" : "left",
    accentColor: rgb(0.067, 0.094, 0.153),
    headingColor: rgb(0.067, 0.094, 0.153),
    inkColor: rgb(0.067, 0.094, 0.153),
    mutedColor: rgb(0.28, 0.34, 0.42),
    ruleColor: rgb(0.2, 0.25, 0.33),
    ruleThickness: 0.75,
  };
}

/**
 * Normalizes text safely for LiberationSans TTF glyph coverage while preserving
 * ASCII, Indonesian punctuation, bullets, en/em-dashes, and accented Latin letters.
 */
export function sanitizePdfText(raw: string): string {
  let out = "";
  for (const ch of raw) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) {
      continue;
    }
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d) {
      out += " ";
      continue;
    }
    if (cp < 0x20 || cp === 0x7f) {
      continue;
    }
    // Replace high-plane symbols/emoji (unsupported in LiberationSans) cleanly
    if (
      cp > 0x024f &&
      cp !== 0x2013 &&
      cp !== 0x2014 &&
      cp !== 0x2018 &&
      cp !== 0x2019 &&
      cp !== 0x201c &&
      cp !== 0x201d &&
      cp !== 0x2022
    ) {
      continue;
    }
    out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

function splitWordToFit(word: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const ch of word) {
    const candidate = current + ch;
    if (current.length > 0 && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
      parts.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) {
    parts.push(current);
  }
  return parts;
}

export function wrapTextLines(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const cleaned = sanitizePdfText(rawText);
  if (!cleaned) {
    return [];
  }
  const words = cleaned.split(" ");
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    if (!word) {
      continue;
    }
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      currentLine = candidate;
      continue;
    }
    if (currentLine) {
      lines.push(currentLine);
      currentLine = "";
    }
    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      currentLine = word;
    } else {
      const broken = splitWordToFit(word, font, fontSize, maxWidth);
      for (let i = 0; i < broken.length; i += 1) {
        const piece = broken[i];
        if (!piece) {
          continue;
        }
        if (i < broken.length - 1) {
          lines.push(piece);
        } else {
          currentLine = piece;
        }
      }
    }
  }

  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

class SingleColumnPdfCursor {
  private readonly pdfDoc: PDFDocument;
  private page: PDFPage;
  private cursorY: number;
  private readonly theme: TemplateTheme;
  private readonly contentWidth: number;
  readonly regularFont: PDFFont;
  readonly boldFont: PDFFont;
  readonly italicFont: PDFFont;

  constructor(
    pdfDoc: PDFDocument,
    theme: TemplateTheme,
    fonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont },
  ) {
    this.pdfDoc = pdfDoc;
    this.theme = theme;
    this.contentWidth = A4_WIDTH_PT - theme.marginX * 2;
    this.regularFont = fonts.regular;
    this.boldFont = fonts.bold;
    this.italicFont = fonts.italic;
    this.page = this.pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    this.cursorY = A4_HEIGHT_PT - theme.marginY;
  }

  getLineHeight(fontSize: number): number {
    return Math.round(fontSize * this.theme.lineHeightMultiplier * 100) / 100;
  }

  ensureSpace(heightNeeded: number): void {
    if (this.cursorY - heightNeeded < this.theme.marginY) {
      this.page = this.pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
      this.cursorY = A4_HEIGHT_PT - this.theme.marginY;
    }
  }

  advance(points: number): void {
    this.cursorY -= points;
  }

  drawCenteredOrLeftLine(
    text: string,
    font: PDFFont,
    fontSize: number,
    color: RGB,
    align: "left" | "center",
  ): void {
    const clean = sanitizePdfText(text);
    if (!clean) {
      return;
    }
    const lh = this.getLineHeight(fontSize);
    this.ensureSpace(lh);
    const textWidth = font.widthOfTextAtSize(clean, fontSize);
    const x =
      align === "center"
        ? Math.max(this.theme.marginX, (A4_WIDTH_PT - textWidth) / 2)
        : this.theme.marginX;
    this.page.drawText(clean, {
      x,
      y: this.cursorY - fontSize,
      size: fontSize,
      font,
      color,
    });
    this.cursorY -= lh;
  }

  drawWrappedBlock(
    text: string,
    options: {
      font?: PDFFont;
      fontSize?: number;
      color?: RGB;
      indent?: number;
      bulletPrefix?: string;
      align?: "left" | "center";
    } = {},
  ): void {
    const font = options.font ?? this.regularFont;
    const fontSize = options.fontSize ?? this.theme.bodySize;
    const color = options.color ?? this.theme.inkColor;
    const indent = options.indent ?? 0;
    const prefix = options.bulletPrefix ?? "";
    const prefixWidth = prefix ? font.widthOfTextAtSize(prefix, fontSize) : 0;
    const availableWidth = Math.max(80, this.contentWidth - indent - prefixWidth);
    const lines = wrapTextLines(text, font, fontSize, availableWidth);
    const lh = this.getLineHeight(fontSize);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) {
        continue;
      }
      this.ensureSpace(lh);
      if (i === 0 && prefix) {
        this.page.drawText(prefix, {
          x: this.theme.marginX + indent,
          y: this.cursorY - fontSize,
          size: fontSize,
          font,
          color,
        });
      }
      const lineX =
        options.align === "center"
          ? Math.max(this.theme.marginX, (A4_WIDTH_PT - font.widthOfTextAtSize(line, fontSize)) / 2)
          : this.theme.marginX + indent + prefixWidth;
      this.page.drawText(line, {
        x: lineX,
        y: this.cursorY - fontSize,
        size: fontSize,
        font,
        color,
      });
      this.cursorY -= lh;
    }
  }

  drawSectionHeader(title: string, minFirstBlockHeight: number): void {
    const headingLh = this.getLineHeight(this.theme.headingSize);
    const headerBlockHeight = this.theme.sectionGap + headingLh + 6 + minFirstBlockHeight;
    this.ensureSpace(headerBlockHeight);

    this.cursorY -= this.theme.sectionGap;
    const cleanTitle = sanitizePdfText(title);
    this.page.drawText(cleanTitle, {
      x: this.theme.marginX,
      y: this.cursorY - this.theme.headingSize,
      size: this.theme.headingSize,
      font: this.boldFont,
      color: this.theme.headingColor,
    });
    const ruleY = this.cursorY - this.theme.headingSize - 3;
    this.page.drawLine({
      start: { x: this.theme.marginX, y: ruleY },
      end: { x: A4_WIDTH_PT - this.theme.marginX, y: ruleY },
      thickness: this.theme.ruleThickness,
      color: this.theme.ruleColor,
    });
    this.cursorY = ruleY - 6;
  }

  drawSubheaderWithRightMeta(leftText: string, rightText: string): void {
    const cleanLeft = sanitizePdfText(leftText);
    const cleanRight = sanitizePdfText(rightText);
    const fontSize = this.theme.subheadingSize;
    const lh = this.getLineHeight(fontSize);

    if (!cleanRight) {
      this.drawWrappedBlock(cleanLeft, {
        font: this.boldFont,
        fontSize,
        color: this.theme.inkColor,
      });
      return;
    }

    const rightWidth = this.regularFont.widthOfTextAtSize(cleanRight, fontSize - 0.5);
    const maxLeftWidth = this.contentWidth - rightWidth - 14;
    const leftLines = wrapTextLines(
      cleanLeft,
      this.boldFont,
      fontSize,
      Math.max(120, maxLeftWidth),
    );
    const firstLeft = leftLines[0] ?? cleanLeft;

    this.ensureSpace(lh * Math.max(1, leftLines.length));
    this.page.drawText(firstLeft, {
      x: this.theme.marginX,
      y: this.cursorY - fontSize,
      size: fontSize,
      font: this.boldFont,
      color: this.theme.inkColor,
    });
    this.page.drawText(cleanRight, {
      x: A4_WIDTH_PT - this.theme.marginX - rightWidth,
      y: this.cursorY - fontSize,
      size: fontSize - 0.5,
      font: this.regularFont,
      color: this.theme.mutedColor,
    });
    this.cursorY -= lh;

    for (let i = 1; i < leftLines.length; i += 1) {
      const line = leftLines[i];
      if (!line) {
        continue;
      }
      this.ensureSpace(lh);
      this.page.drawText(line, {
        x: this.theme.marginX,
        y: this.cursorY - fontSize,
        size: fontSize,
        font: this.boldFont,
        color: this.theme.inkColor,
      });
      this.cursorY -= lh;
    }
  }
}

export async function renderBuilderCvPdfBytes(
  doc: CvBuilderDocument,
  fonts: BuilderPdfFonts,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const [regularFont, boldFont, italicFont] = await Promise.all([
    pdfDoc.embedFont(fonts.regular, { subset: true }),
    pdfDoc.embedFont(fonts.bold, { subset: true }),
    pdfDoc.embedFont(fonts.italic, { subset: true }),
  ]);

  const theme = getTemplateTheme(doc);
  const cursor = new SingleColumnPdfCursor(pdfDoc, theme, {
    regular: regularFont,
    bold: boldFont,
    italic: italicFont,
  });

  const cleanName = sanitizePdfText(doc.identity.fullName) || "Kandidat LamarIn";
  pdfDoc.setTitle(`${cleanName} — CV`);
  pdfDoc.setAuthor(cleanName);
  pdfDoc.setSubject(sanitizePdfText(doc.targetRole ?? "ATS Curriculum Vitae"));
  pdfDoc.setCreator("LamarIn ATS CV Builder");

  // Header
  cursor.drawCenteredOrLeftLine(
    cleanName,
    boldFont,
    theme.nameSize,
    theme.inkColor,
    theme.headerAlign,
  );

  if (doc.targetRole?.trim()) {
    cursor.drawCenteredOrLeftLine(
      doc.targetRole.trim(),
      boldFont,
      theme.contactSize + 0.8,
      theme.accentColor,
      theme.headerAlign,
    );
  }

  const contactItems = [
    doc.identity.city.trim(),
    doc.identity.phone.trim(),
    doc.identity.email.trim(),
    doc.identity.linkedinUrl?.trim() ?? "",
    doc.identity.portfolioUrl?.trim() ?? "",
  ]
    .map((item) => sanitizePdfText(item))
    .filter((item) => item.length > 0);

  if (contactItems.length > 0) {
    cursor.drawWrappedBlock(contactItems.join("  |  "), {
      font: regularFont,
      fontSize: theme.contactSize,
      color: theme.mutedColor,
      align: theme.headerAlign,
    });
  }

  const renderSection = (sectionKey: CvBuilderSectionKey): void => {
    if (sectionKey === "summary") {
      if (!doc.summary.visible || !doc.summary.text.trim()) {
        return;
      }
      cursor.drawSectionHeader(
        getSectionHeadingLabel("summary", doc.language),
        cursor.getLineHeight(theme.bodySize) * 2,
      );
      cursor.drawWrappedBlock(doc.summary.text, {
        font: regularFont,
        fontSize: theme.bodySize,
        color: theme.inkColor,
      });
      return;
    }

    if (sectionKey === "experience") {
      const populated = doc.experiences.filter(
        (e) => e.role.trim() || e.company.trim() || e.bullets.length > 0 || e.rawNotes.trim(),
      );
      if (populated.length === 0) {
        return;
      }
      cursor.drawSectionHeader(
        getSectionHeadingLabel("experience", doc.language),
        cursor.getLineHeight(theme.subheadingSize) + cursor.getLineHeight(theme.bodySize) * 2,
      );

      for (let i = 0; i < populated.length; i += 1) {
        const exp = populated[i];
        if (!exp) {
          continue;
        }
        const period = [
          exp.startDate.trim(),
          exp.isCurrent ? (doc.language === "en" ? "Present" : "Sekarang") : exp.endDate.trim(),
        ]
          .filter(Boolean)
          .join(" – ");

        cursor.ensureSpace(
          cursor.getLineHeight(theme.subheadingSize) + cursor.getLineHeight(theme.bodySize) * 2,
        );
        cursor.drawSubheaderWithRightMeta(exp.role || exp.company, period);
        const companyLine = [exp.company.trim(), exp.location?.trim() ?? ""]
          .filter(Boolean)
          .join(" — ");
        if (companyLine) {
          cursor.drawWrappedBlock(companyLine, {
            font: italicFont,
            fontSize: theme.bodySize - 0.3,
            color: theme.mutedColor,
          });
        }

        const bullets =
          exp.bullets.length > 0
            ? exp.bullets.map((b) => b.text)
            : exp.rawNotes.trim()
              ? [exp.rawNotes.trim()]
              : [];

        for (const bulletText of bullets) {
          cursor.advance(theme.bulletGap);
          cursor.drawWrappedBlock(bulletText, {
            font: regularFont,
            fontSize: theme.bodySize,
            color: theme.inkColor,
            indent: 6,
            bulletPrefix: "•  ",
          });
        }

        if (i < populated.length - 1) {
          cursor.advance(theme.entryGap);
        }
      }
      return;
    }

    if (sectionKey === "projects") {
      const populated = doc.projects.filter(
        (p) => p.name.trim() || p.bullets.length > 0 || p.rawNotes.trim(),
      );
      if (populated.length === 0) {
        return;
      }
      cursor.drawSectionHeader(
        getSectionHeadingLabel("projects", doc.language),
        cursor.getLineHeight(theme.subheadingSize) + cursor.getLineHeight(theme.bodySize) * 2,
      );

      for (let i = 0; i < populated.length; i += 1) {
        const proj = populated[i];
        if (!proj) {
          continue;
        }
        const titleLeft = [proj.name.trim(), proj.role?.trim() ?? ""].filter(Boolean).join(" — ");
        cursor.ensureSpace(
          cursor.getLineHeight(theme.subheadingSize) + cursor.getLineHeight(theme.bodySize) * 2,
        );
        cursor.drawSubheaderWithRightMeta(titleLeft, proj.period?.trim() ?? "");
        if (proj.url?.trim()) {
          cursor.drawWrappedBlock(proj.url.trim(), {
            font: italicFont,
            fontSize: theme.bodySize - 0.5,
            color: theme.mutedColor,
          });
        }
        const bullets =
          proj.bullets.length > 0
            ? proj.bullets.map((b) => b.text)
            : proj.rawNotes.trim()
              ? [proj.rawNotes.trim()]
              : [];
        for (const bulletText of bullets) {
          cursor.advance(theme.bulletGap);
          cursor.drawWrappedBlock(bulletText, {
            font: regularFont,
            fontSize: theme.bodySize,
            color: theme.inkColor,
            indent: 6,
            bulletPrefix: "•  ",
          });
        }
        if (i < populated.length - 1) {
          cursor.advance(theme.entryGap);
        }
      }
      return;
    }

    if (sectionKey === "education") {
      const populated = doc.educations.filter((e) => e.institution.trim() || e.degreeMajor.trim());
      if (populated.length === 0) {
        return;
      }
      cursor.drawSectionHeader(
        getSectionHeadingLabel("education", doc.language),
        cursor.getLineHeight(theme.subheadingSize) + cursor.getLineHeight(theme.bodySize),
      );
      for (let i = 0; i < populated.length; i += 1) {
        const edu = populated[i];
        if (!edu) {
          continue;
        }
        const years = [edu.startYear?.trim() ?? "", edu.endYear?.trim() ?? ""]
          .filter(Boolean)
          .join(" – ");
        cursor.ensureSpace(
          cursor.getLineHeight(theme.subheadingSize) + cursor.getLineHeight(theme.bodySize),
        );
        cursor.drawSubheaderWithRightMeta(edu.institution.trim(), years);
        const degreeParts = [
          edu.degreeMajor.trim(),
          edu.showGpa && edu.gpa?.trim()
            ? `${doc.language === "en" ? "GPA" : "IPK"}: ${edu.gpa.trim()}`
            : "",
        ].filter(Boolean);
        if (degreeParts.length > 0) {
          cursor.drawWrappedBlock(degreeParts.join("  |  "), {
            font: regularFont,
            fontSize: theme.bodySize,
            color: theme.inkColor,
          });
        }
        if (edu.achievements?.trim()) {
          cursor.advance(theme.bulletGap);
          cursor.drawWrappedBlock(edu.achievements.trim(), {
            font: regularFont,
            fontSize: theme.bodySize - 0.3,
            color: theme.mutedColor,
            indent: 6,
            bulletPrefix: "•  ",
          });
        }
        if (i < populated.length - 1) {
          cursor.advance(theme.entryGap - 1);
        }
      }
      return;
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
        return;
      }
      cursor.drawSectionHeader(
        getSectionHeadingLabel("skills", doc.language),
        cursor.getLineHeight(theme.bodySize) * groups.length,
      );
      for (const group of groups) {
        cursor.drawWrappedBlock(`${group.label}: ${group.items.join(", ")}`, {
          font: regularFont,
          fontSize: theme.bodySize,
          color: theme.inkColor,
        });
        cursor.advance(theme.bulletGap);
      }
      return;
    }

    if (sectionKey === "certifications") {
      const populated = doc.certifications.filter((c) => c.name.trim());
      if (populated.length === 0) {
        return;
      }
      cursor.drawSectionHeader(
        getSectionHeadingLabel("certifications", doc.language),
        cursor.getLineHeight(theme.bodySize) * 2,
      );
      for (const cert of populated) {
        const line = [cert.name.trim(), cert.issuer?.trim() ?? "", cert.year?.trim() ?? ""]
          .filter(Boolean)
          .join(" — ");
        cursor.drawWrappedBlock(line, {
          font: regularFont,
          fontSize: theme.bodySize,
          color: theme.inkColor,
          indent: 6,
          bulletPrefix: "•  ",
        });
        cursor.advance(theme.bulletGap);
      }
    }
  };

  for (const key of doc.sectionOrder) {
    renderSection(key);
  }

  return pdfDoc.save();
}
