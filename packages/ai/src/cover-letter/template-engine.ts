import type { CoverLetterLanguage, CoverLetterTone, EmploymentType, WorkMode } from "@lamarin/db";
import { normalizeSkillToken } from "../matching/scorer";

export const TOTAL_COVER_LETTER_VARIANTS = 3 as const;

export interface SmartCoverLetterCandidateInput {
  name?: string | null;
  targetRole?: string | null;
  educationSummary?: string | null;
  experienceHighlight?: string | null;
  skills: readonly string[];
  yearsOfExperience?: number | null;
}

export interface SmartCoverLetterJobInput {
  title: string;
  companyName: string;
  city?: string | null;
  workMode?: WorkMode;
  employmentType?: EmploymentType;
  requiredSkills: readonly string[];
  preferredSkills?: readonly string[];
}

export interface GenerateSmartCoverLetterInput {
  language: CoverLetterLanguage;
  tone: CoverLetterTone;
  variantIndex?: number;
  candidate: SmartCoverLetterCandidateInput;
  job: SmartCoverLetterJobInput;
  matchedSkills?: readonly string[];
}

export interface SmartCoverLetterResult {
  content: string;
  variantIndex: number;
  totalVariants: number;
  usedSkills: string[];
}

interface TemplateContext {
  candidateName: string | null;
  targetRole: string | null;
  educationSummary: string | null;
  experienceHighlight: string | null;
  yearsOfExperience: number | null;
  jobTitle: string;
  companyName: string | null;
  city: string | null;
  workMode?: WorkMode;
  employmentType?: EmploymentType;
  skillsListText: string;
  hasSkills: boolean;
}

interface NormalizedSkillEntry {
  raw: string;
  key: string;
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed.length > 0 ? trimmed : null;
}

function dedupeSkillEntries(skills: readonly string[]): NormalizedSkillEntry[] {
  const seen = new Set<string>();
  const result: NormalizedSkillEntry[] = [];
  for (const raw of skills) {
    const cleaned = cleanOptionalText(raw);
    if (!cleaned) {
      continue;
    }
    const key = normalizeSkillToken(cleaned) || cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ raw: cleaned, key });
    }
  }
  return result;
}

function selectRelevantSkills(
  candidateSkills: readonly string[],
  requiredSkills: readonly string[],
  preferredSkills?: readonly string[],
  matchedSkills?: readonly string[],
): string[] {
  const cleanedMatched = dedupeSkillEntries(matchedSkills ?? []);
  if (cleanedMatched.length > 0) {
    return cleanedMatched.slice(0, 4).map((entry) => entry.raw);
  }

  const candidateEntries = dedupeSkillEntries(candidateSkills);
  const candidateKeySet = new Set(candidateEntries.map((entry) => entry.key));
  const requiredEntries = dedupeSkillEntries(requiredSkills);
  const requiredKeys = new Set(requiredEntries.map((entry) => entry.key));

  const requiredMatches = requiredEntries
    .filter((entry) => candidateKeySet.has(entry.key))
    .map((entry) => entry.raw);

  if (requiredMatches.length >= 3) {
    return requiredMatches.slice(0, 4);
  }

  const preferredEntries = dedupeSkillEntries(preferredSkills ?? []).filter(
    (entry) => !requiredKeys.has(entry.key),
  );
  const preferredMatches = preferredEntries
    .filter((entry) => candidateKeySet.has(entry.key))
    .map((entry) => entry.raw);

  const combinedMatches = [...requiredMatches, ...preferredMatches];
  if (combinedMatches.length > 0) {
    return combinedMatches.slice(0, 4);
  }

  return candidateEntries.slice(0, 4).map((entry) => entry.raw);
}

function withEnglishArticle(phrase: string): string {
  const trimmed = phrase.trim();
  if (!trimmed) {
    return "a candidate";
  }

  const firstToken = trimmed.split(/[\s/(-]+/)[0] ?? "";
  const lower = firstToken.toLowerCase();

  if (/^(?:ui|ux|user|use|uni(?![mn])|eu)/i.test(lower) || lower === "one" || lower === "once") {
    return `a ${trimmed}`;
  }

  if (
    /^(?:HR|F&B|ML|NLP|R&D|SEO|SEM|SRE|SQL|HTML|HTTP|LLM|IT|MBA|MP|FP&A)\b/.test(trimmed) ||
    /^(?:hour|honest|honor)/i.test(lower) ||
    /^[aeiou]/i.test(lower)
  ) {
    return `an ${trimmed}`;
  }

  return `a ${trimmed}`;
}

function formatSkillPhrase(skills: readonly string[], language: CoverLetterLanguage): string {
  if (skills.length === 0) {
    return "";
  }
  if (skills.length === 1) {
    return skills[0] ?? "";
  }
  const connector = language === "id" ? "dan" : "and";
  if (skills.length === 2) {
    return `${skills[0]} ${connector} ${skills[1]}`;
  }
  return `${skills.slice(0, -1).join(", ")}, ${connector} ${skills[skills.length - 1]}`;
}

function normalizeVariantIndex(variantIndex?: number): number {
  if (typeof variantIndex !== "number" || !Number.isFinite(variantIndex)) {
    return 0;
  }
  const truncated = Math.trunc(variantIndex);
  return (
    ((truncated % TOTAL_COVER_LETTER_VARIANTS) + TOTAL_COVER_LETTER_VARIANTS) %
    TOTAL_COVER_LETTER_VARIANTS
  );
}

function formatIndonesianWorkContext(city: string | null, workMode?: WorkMode): string {
  if (workMode === "remote") {
    return " dengan skema kerja jarak jauh (remote)";
  }
  if (workMode === "hybrid" && city) {
    return ` dengan skema hybrid di ${city}`;
  }
  if (city) {
    return ` yang berlokasi di ${city}`;
  }
  return "";
}

function formatEnglishWorkContext(city: string | null, workMode?: WorkMode): string {
  if (workMode === "remote") {
    return " in a remote setup";
  }
  if (workMode === "hybrid" && city) {
    return ` in a hybrid setup based in ${city}`;
  }
  if (city) {
    return ` based in ${city}`;
  }
  return "";
}

function formatIndonesianEmploymentLabel(employmentType?: EmploymentType): string {
  switch (employmentType) {
    case "internship":
      return "program magang";
    case "part_time":
      return "posisi paruh waktu";
    case "contract":
      return "posisi kontrak";
    case "freelance":
      return "proyek lepas";
    default:
      return "posisi";
  }
}

function formatEnglishEmploymentLabel(employmentType?: EmploymentType): string {
  switch (employmentType) {
    case "internship":
      return "internship";
    case "part_time":
      return "part-time role";
    case "contract":
      return "contract role";
    case "freelance":
      return "freelance engagement";
    default:
      return "role";
  }
}

function buildIndonesianBackgroundSentence(ctx: TemplateContext, variant: number): string {
  const parts: string[] = [];

  if (ctx.educationSummary && ctx.experienceHighlight) {
    if (variant === 0) {
      parts.push(
        `Dengan latar belakang ${ctx.educationSummary}, saya memiliki pengalaman langsung dalam ${ctx.experienceHighlight}.`,
      );
    } else if (variant === 1) {
      parts.push(
        `Berbekal pendidikan di ${ctx.educationSummary}, saya telah mengasah kemampuan melalui ${ctx.experienceHighlight}.`,
      );
    } else {
      parts.push(
        `Latar belakang ${ctx.educationSummary} dan rekam jejak saya di ${ctx.experienceHighlight} membentuk kesiapan kerja yang solid.`,
      );
    }
  } else if (ctx.experienceHighlight) {
    if (variant === 0) {
      parts.push(
        `Sebelumnya, saya terlibat aktif dalam ${ctx.experienceHighlight} yang melatih ketelitian dan penyelesaian masalah nyata.`,
      );
    } else if (variant === 1) {
      parts.push(
        `Pengalaman saya mengerjakan ${ctx.experienceHighlight} memberi fondasi kuat untuk langsung berkontribusi.`,
      );
    } else {
      parts.push(
        `Melalui ${ctx.experienceHighlight}, saya terbiasa mengeksekusi pekerjaan secara terstruktur dan berorientasi hasil.`,
      );
    }
  } else if (ctx.educationSummary) {
    if (variant === 0) {
      parts.push(
        `Dengan latar belakang ${ctx.educationSummary}, saya terbiasa belajar cepat dan menerapkan ilmu ke dalam proyek nyata.`,
      );
    } else if (variant === 1) {
      parts.push(
        `Pendidikan saya di ${ctx.educationSummary} membekali saya dengan dasar analitis serta kolaborasi tim yang baik.`,
      );
    } else {
      parts.push(
        `Berangkat dari ${ctx.educationSummary}, saya siap menyalurkan pemahaman bidang ini ke dalam tantangan kerja sehari-hari.`,
      );
    }
  } else if (ctx.yearsOfExperience !== null && ctx.yearsOfExperience > 0) {
    if (ctx.yearsOfExperience < 1) {
      const months = Math.max(1, Math.round(ctx.yearsOfExperience * 12));
      parts.push(
        `Dengan pengalaman sekitar ${months} bulan di bidang terkait, saya terbiasa bekerja rapi, adaptif, dan fokus pada hasil tim.`,
      );
    } else {
      const rounded = Math.round(ctx.yearsOfExperience * 10) / 10;
      parts.push(
        `Dengan pengalaman profesional sekitar ${rounded} tahun, saya terbiasa bekerja rapi, adaptif, dan fokus pada hasil tim.`,
      );
    }
  } else {
    parts.push(
      "Saya memiliki motivasi belajar yang tinggi, terbiasa berkolaborasi dalam tim, dan siap beradaptasi cepat dengan alur kerja di tim Anda.",
    );
  }

  if (ctx.hasSkills) {
    if (variant === 0) {
      parts.push(
        `Penguasaan saya pada ${ctx.skillsListText} selaras dengan kebutuhan utama peran ${ctx.jobTitle}.`,
      );
    } else if (variant === 1) {
      const teamTarget = ctx.companyName ? `tim ${ctx.companyName}` : "tim Anda";
      parts.push(
        `Keahlian praktis saya di bidang ${ctx.skillsListText} dapat langsung mendukung target ${teamTarget}.`,
      );
    } else {
      parts.push(
        `Secara khusus, kompetensi ${ctx.skillsListText} menjadi modal utama saya untuk menjaga kualitas eksekusi pada posisi ini.`,
      );
    }
  } else if (ctx.targetRole) {
    parts.push(
      `Fokus pengembangan karier saya di bidang ${ctx.targetRole} sejalan dengan tanggung jawab yang dibutuhkan pada peran ini.`,
    );
  }

  return parts.join(" ");
}

function buildEnglishBackgroundSentence(ctx: TemplateContext, variant: number): string {
  const parts: string[] = [];

  if (ctx.educationSummary && ctx.experienceHighlight) {
    if (variant === 0) {
      parts.push(
        `Building on my background in ${ctx.educationSummary}, I bring hands-on experience in ${ctx.experienceHighlight}.`,
      );
    } else if (variant === 1) {
      parts.push(
        `My academic foundation in ${ctx.educationSummary} paired with ${ctx.experienceHighlight} has prepared me to step in effectively.`,
      );
    } else {
      parts.push(
        `Combining ${ctx.educationSummary} with practical work in ${ctx.experienceHighlight} gives me a reliable base for this role.`,
      );
    }
  } else if (ctx.experienceHighlight) {
    if (variant === 0) {
      parts.push(
        `Most recently, my work in ${ctx.experienceHighlight} sharpened my execution and practical problem-solving skills.`,
      );
    } else if (variant === 1) {
      parts.push(
        `Through ${ctx.experienceHighlight}, I gained direct experience delivering dependable outcomes under real team timelines.`,
      );
    } else {
      parts.push(
        `My hands-on involvement in ${ctx.experienceHighlight} trained me to ship thoughtful work with strong attention to detail.`,
      );
    }
  } else if (ctx.educationSummary) {
    if (variant === 0) {
      parts.push(
        `With my background in ${ctx.educationSummary}, I learn new workflows quickly and enjoy turning concepts into tangible results.`,
      );
    } else if (variant === 1) {
      parts.push(
        `My studies in ${ctx.educationSummary} built a strong analytical mindset and collaborative work ethic.`,
      );
    } else {
      parts.push(
        `Coming from ${ctx.educationSummary}, I am eager to translate foundational knowledge into meaningful day-to-day impact.`,
      );
    }
  } else if (ctx.yearsOfExperience !== null && ctx.yearsOfExperience > 0) {
    if (ctx.yearsOfExperience < 1) {
      const months = Math.max(1, Math.round(ctx.yearsOfExperience * 12));
      parts.push(
        `With around ${months} ${months === 1 ? "month" : "months"} of relevant experience, I am comfortable ramping up quickly and supporting team deliverables.`,
      );
    } else {
      const rounded = Math.round(ctx.yearsOfExperience * 10) / 10;
      parts.push(
        `With around ${rounded} ${rounded === 1 ? "year" : "years"} of relevant experience, I am comfortable ramping up quickly and owning deliverables end to end.`,
      );
    }
  } else {
    parts.push(
      "I bring strong adaptability, structured execution, and a collaborative mindset ready to support your team's goals.",
    );
  }

  if (ctx.hasSkills) {
    if (variant === 0) {
      parts.push(
        `My core strengths in ${ctx.skillsListText} align closely with the key requirements of the ${ctx.jobTitle} role.`,
      );
    } else if (variant === 1) {
      const targetOrg = ctx.companyName ?? "your team";
      parts.push(
        `In particular, my proficiency in ${ctx.skillsListText} equips me to contribute smoothly to ${targetOrg}.`,
      );
    } else {
      parts.push(
        `Hands-on familiarity with ${ctx.skillsListText} enables me to add value early while continuing to grow alongside the team.`,
      );
    }
  } else if (ctx.targetRole) {
    parts.push(
      `My career focus as ${withEnglishArticle(ctx.targetRole)} fits naturally with the scope and direction of this opening.`,
    );
  }

  return parts.join(" ");
}

function renderIndonesianLetter(
  tone: CoverLetterTone,
  variant: number,
  ctx: TemplateContext,
): string {
  const workCtx = formatIndonesianWorkContext(ctx.city, ctx.workMode);
  const empLabel = formatIndonesianEmploymentLabel(ctx.employmentType);
  const background = buildIndonesianBackgroundSentence(ctx, variant);
  const signatureName = ctx.candidateName ?? `Pelamar ${ctx.jobTitle}`;
  const company = ctx.companyName;

  if (tone === "formal") {
    const greetings = company
      ? [
          `Yth. Bapak/Ibu Tim Rekrutmen ${company},`,
          `Kepada Yth. Tim Rekrutmen ${company},`,
          `Yth. Pimpinan & Tim Seleksi ${company},`,
        ]
      : [
          "Yth. Bapak/Ibu Tim Rekrutmen,",
          "Kepada Yth. Tim Rekrutmen,",
          "Yth. Pimpinan & Tim Seleksi,",
        ];
    const atCompany = company ? ` di ${company}` : " di perusahaan Anda";
    const byCompany = company ? ` yang dibuka oleh ${company}` : " yang sedang dibuka";
    const forCompany = company ? `bagi ${company}` : "bagi perusahaan Anda";

    const openings = [
      `Dengan hormat, melalui surat ini saya mengajukan lamaran untuk ${empLabel} ${ctx.jobTitle}${atCompany}${workCtx}.`,
      `Saya menulis surat lamaran ini untuk menyampaikan minat melamar sebagai ${ctx.jobTitle} (${empLabel})${atCompany}${workCtx}.`,
      `Melalui surat permohonan ini, perkenankan saya mengajukan diri guna mengisi ${empLabel} ${ctx.jobTitle}${byCompany}${workCtx}.`,
    ];
    const closings = [
      `Besar harapan saya untuk dapat berdiskusi lebih lanjut mengenai kontribusi yang bisa saya berikan ${forCompany}. Terima kasih atas waktu dan perhatian Bapak/Ibu.`,
      `Saya sangat terbuka untuk mengikuti tahap seleksi dan wawancara guna menjelaskan kesesuaian kualifikasi saya. Atas perhatian Bapak/Ibu, saya ucapkan terima kasih.`,
      `Demikian surat lamaran ini saya sampaikan sebagai bahan pertimbangan Bapak/Ibu. Terima kasih atas kesempatan dan perhatian yang diberikan.`,
    ];

    return [
      greetings[variant],
      "",
      openings[variant],
      "",
      background,
      "",
      closings[variant],
      "",
      "Hormat saya,",
      signatureName,
    ].join("\n");
  }

  if (tone === "semi-formal") {
    const greetings = company
      ? [
          `Halo Tim Rekrutmen ${company},`,
          `Selamat pagi/siang Tim ${company},`,
          `Halo Bapak/Ibu Tim ${company},`,
        ]
      : [
          "Halo Tim Rekrutmen,",
          "Selamat pagi/siang Tim Rekrutmen,",
          "Halo Bapak/Ibu Tim Rekrutmen,",
        ];
    const atCompany = company ? ` di ${company}` : " di perusahaan Anda";
    const helpCompany = company ? `membantu ${company}` : "membantu tim Anda";

    const openings = [
      `Saya sangat tertarik melamar ${empLabel} ${ctx.jobTitle}${atCompany}${workCtx} karena fokus perannya selaras dengan arah pengembangan saya.`,
      `Melihat dibukanya ${empLabel} ${ctx.jobTitle}${atCompany}${workCtx}, saya antusias mengajukan diri untuk ikut berkontribusi di tim Anda.`,
      `Perkenalkan, saya ingin mengajukan lamaran untuk ${empLabel} ${ctx.jobTitle}${atCompany}${workCtx} dan mendukung target tim ke depan.`,
    ];
    const closings = [
      `Saya senang jika berkesempatan berbincang lebih lanjut mengenai bagaimana kemampuan saya dapat ${helpCompany}. Terima kasih banyak atas waktunya.`,
      `Apabila tim membutuhkan penjelasan tambahan seputar portofolio atau pengalaman saya, saya siap berdiskusi kapan saja. Terima kasih atas perhatiannya.`,
      `Semoga profil saya sesuai dengan kebutuhan tim saat ini, dan saya menantikan kesempatan berdiskusi di tahap berikutnya. Terima kasih.`,
    ];

    return [
      greetings[variant],
      "",
      openings[variant],
      "",
      background,
      "",
      closings[variant],
      "",
      "Salam hangat,",
      signatureName,
    ].join("\n");
  }

  // tone === "startup"
  const greetings = company
    ? [`Halo Tim ${company}!`, `Hai Tim ${company},`, `Halo tim hiring ${company},`]
    : ["Halo Tim!", "Hai Tim,", "Halo tim hiring,"];
  const openings = company
    ? [
        `Saya mengikuti perkembangan ${company} dan langsung tertarik saat melihat peluang ${empLabel} ${ctx.jobTitle}${workCtx}.`,
        `Posisi ${ctx.jobTitle} (${empLabel}) di ${company}${workCtx} menarik perhatian saya karena ritme kerja yang dinamis dan berorientasi dampak nyata.`,
        `Saya ingin bergabung bersama ${company} untuk peran ${ctx.jobTitle}${workCtx} dan langsung membantu tim mengeksekusi target kerja secara nyata.`,
      ]
    : [
        `Saya langsung tertarik saat melihat peluang ${empLabel} ${ctx.jobTitle}${workCtx} dan antusias mengajukan diri untuk bergabung.`,
        `Posisi ${ctx.jobTitle} (${empLabel})${workCtx} menarik perhatian saya karena ritme kerja yang dinamis dan berorientasi dampak nyata.`,
        `Saya ingin bergabung untuk peran ${ctx.jobTitle}${workCtx} dan langsung membantu tim mengeksekusi target kerja secara nyata.`,
      ];
  const closings = [
    `Jika cocok dengan kebutuhan tim saat ini, yuk lanjut ngobrol singkat mengenai bagaimana saya bisa langsung membantu${company ? ` di ${company}` : " tim Anda"}. Terima kasih!`,
    `Saya siap berbagi contoh pekerjaan atau studi kasus yang relevan dalam sesi ngobrol singkat bersama tim. Terima kasih sudah meluangkan waktu!`,
    `Antusias menunggu kabar dari ${company ? `tim ${company}` : "tim Anda"} untuk berdiskusi lebih lanjut soal kolaborasi ke depan.`,
  ];

  return [
    greetings[variant],
    "",
    openings[variant],
    "",
    background,
    "",
    closings[variant],
    "",
    "Salam kolaborasi,",
    signatureName,
  ].join("\n");
}

function renderEnglishLetter(tone: CoverLetterTone, variant: number, ctx: TemplateContext): string {
  const workCtx = formatEnglishWorkContext(ctx.city, ctx.workMode);
  const empLabel = formatEnglishEmploymentLabel(ctx.employmentType);
  const background = buildEnglishBackgroundSentence(ctx, variant);
  const signatureName = ctx.candidateName ?? `${ctx.jobTitle} Candidate`;
  const company = ctx.companyName;

  if (tone === "formal") {
    const greetings = company
      ? [
          `Dear ${company} Recruitment Team,`,
          `Dear Hiring Manager at ${company},`,
          `Dear Members of the Selection Committee at ${company},`,
        ]
      : [
          "Dear Recruitment Team,",
          "Dear Hiring Manager,",
          "Dear Members of the Selection Committee,",
        ];
    const atCompany = company ? ` at ${company}` : " at your organization";
    const withCompany = company ? ` with ${company}` : " with your organization";
    const companyPossessive = company ? `${company}'s` : "your organization's";

    const openings = [
      `I am writing to formally express my interest in the ${ctx.jobTitle} ${empLabel}${atCompany}${workCtx}.`,
      `Please accept this application for the ${ctx.jobTitle} ${empLabel} currently open${atCompany}${workCtx}.`,
      `I am pleased to submit my candidacy for the ${ctx.jobTitle} ${empLabel}${withCompany}${workCtx}.`,
    ];
    const closings = [
      `I would welcome the opportunity to discuss how my background aligns with ${companyPossessive} objectives. Thank you sincerely for your time and consideration.`,
      `Thank you for reviewing my application. I look forward to the possibility of speaking with you further during the interview process.`,
      `I appreciate your thoughtful consideration and would be glad to provide any additional details regarding my qualifications.`,
    ];

    return [
      greetings[variant],
      "",
      openings[variant],
      "",
      background,
      "",
      closings[variant],
      "",
      "Sincerely,",
      signatureName,
    ].join("\n");
  }

  if (tone === "semi-formal") {
    const greetings = company
      ? [
          `Hello ${company} Hiring Team,`,
          `Hi ${company} Recruitment Team,`,
          `Hello ${company} Team,`,
        ]
      : ["Hello Hiring Team,", "Hi Recruitment Team,", "Hello Team,"];
    const atCompany = company ? ` at ${company}` : " on your team";
    const companyPossessive = company ? `${company}'s` : "your team's";

    const openings = [
      `I am excited to apply for the ${ctx.jobTitle} ${empLabel}${atCompany}${workCtx}, as the role aligns well with my strengths and goals.`,
      `When I came across the ${ctx.jobTitle} ${empLabel}${atCompany}${workCtx}, I felt eager to share my profile and explore how I can contribute.`,
      `I am reaching out to apply for the ${ctx.jobTitle} ${empLabel}${atCompany}${workCtx} and bring practical momentum to your team.`,
    ];
    const closings = [
      `I would love a chance to chat about how I can support ${companyPossessive} upcoming priorities. Thank you for your time and consideration.`,
      `Thank you for considering my application. I am happy to share more context on my recent work whenever convenient for your team.`,
      `I look forward to connecting and discussing how my skills can make a useful contribution${atCompany}.`,
    ];

    return [
      greetings[variant],
      "",
      openings[variant],
      "",
      background,
      "",
      closings[variant],
      "",
      "Best regards,",
      signatureName,
    ].join("\n");
  }

  // tone === "startup"
  const greetings = company
    ? [`Hi ${company} team,`, `Hey ${company} team,`, `Hello ${company} folks,`]
    : ["Hi team,", "Hey team,", "Hello there,"];
  const openings = company
    ? [
        `I have been following what ${company} is building and jumped at the chance to apply for the ${ctx.jobTitle} ${empLabel}${workCtx}.`,
        `The ${ctx.jobTitle} ${empLabel} at ${company}${workCtx} caught my eye because I thrive in fast-moving teams focused on delivering real value.`,
        `I would love to join ${company} as ${withEnglishArticle(ctx.jobTitle)} (${empLabel})${workCtx} and help turn ambitious goals into shipped results.`,
      ]
    : [
        `I jumped at the chance to apply for the ${ctx.jobTitle} ${empLabel}${workCtx} and bring immediate energy to your team.`,
        `The ${ctx.jobTitle} ${empLabel}${workCtx} caught my eye because I thrive in fast-moving teams focused on delivering real value.`,
        `I would love to join your team as ${withEnglishArticle(ctx.jobTitle)} (${empLabel})${workCtx} and help turn ambitious goals into shipped results.`,
      ];
  const closings = [
    `If this sounds aligned with what you need right now, I would be thrilled to hop on a quick call and dive deeper. Thanks for reading!`,
    `Happy to walk through relevant projects or jump into a quick intro chat anytime this week. Appreciate your time!`,
    `Looking forward to hearing from you and hopefully collaborating together${company ? ` at ${company}` : ""}.`,
  ];

  return [
    greetings[variant],
    "",
    openings[variant],
    "",
    background,
    "",
    closings[variant],
    "",
    "Cheers,",
    signatureName,
  ].join("\n");
}

export function generateSmartCoverLetter(
  input: GenerateSmartCoverLetterInput,
): SmartCoverLetterResult {
  const variantIndex = normalizeVariantIndex(input.variantIndex);
  const usedSkills = selectRelevantSkills(
    input.candidate.skills,
    input.job.requiredSkills,
    input.job.preferredSkills,
    input.matchedSkills,
  );
  const skillsListText = formatSkillPhrase(usedSkills, input.language);

  const ctx: TemplateContext = {
    candidateName: cleanOptionalText(input.candidate.name),
    targetRole: cleanOptionalText(input.candidate.targetRole),
    educationSummary: cleanOptionalText(input.candidate.educationSummary),
    experienceHighlight: cleanOptionalText(input.candidate.experienceHighlight),
    yearsOfExperience:
      typeof input.candidate.yearsOfExperience === "number" &&
      Number.isFinite(input.candidate.yearsOfExperience)
        ? Math.max(0, input.candidate.yearsOfExperience)
        : null,
    jobTitle: cleanOptionalText(input.job.title) ?? "Role",
    companyName: cleanOptionalText(input.job.companyName),
    city: cleanOptionalText(input.job.city),
    workMode: input.job.workMode,
    employmentType: input.job.employmentType,
    skillsListText,
    hasSkills: usedSkills.length > 0,
  };

  const content =
    input.language === "en"
      ? renderEnglishLetter(input.tone, variantIndex, ctx)
      : renderIndonesianLetter(input.tone, variantIndex, ctx);

  return {
    content,
    variantIndex,
    totalVariants: TOTAL_COVER_LETTER_VARIANTS,
    usedSkills,
  };
}
