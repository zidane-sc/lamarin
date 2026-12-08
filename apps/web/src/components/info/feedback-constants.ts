export const VISITOR_ROLES = [
  { value: "profesional", label: "Pencari Kerja / Profesional" },
  { value: "mahasiswa", label: "Mahasiswa" },
  { value: "fresh_grad", label: "Fresh Graduate" },
  { value: "recruiter", label: "Recruiter / HR" },
  { value: "dosen", label: "Dosen / Penguji" },
  { value: "umum", label: "Pengunjung Umum" },
] as const;

export type VisitorRoleKey = (typeof VISITOR_ROLES)[number]["value"];

export const VISITOR_ROLE_LABELS: Readonly<Record<VisitorRoleKey, string>> = {
  profesional: "Pencari Kerja / Profesional",
  mahasiswa: "Mahasiswa",
  fresh_grad: "Fresh Graduate",
  recruiter: "Recruiter / HR",
  dosen: "Dosen / Penguji",
  umum: "Pengunjung Umum",
};

export const RATING_SCORES = [1, 2, 3, 4, 5] as const;

export const RATING_SCALE_LABELS: Readonly<Record<number, string>> = {
  1: "Kurang",
  2: "Cukup",
  3: "Baik",
  4: "Sangat Baik",
  5: "Luar Biasa",
};

export const RATING_METRICS = [
  {
    key: "ratingUsability",
    title: "Kemudahan Penggunaan (Usability)",
    description: "Seberapa mudah menelusuri katalog lowongan, filter, dan alur analisis CV?",
  },
  {
    key: "ratingUi",
    title: "Tampilan & Kejelasan Antarmuka (UI/UX)",
    description: "Seberapa nyaman tata letak, kontras warna, dan keterbacaan informasi?",
  },
  {
    key: "ratingBusinessValue",
    title: "Manfaat untuk Pencari Kerja (Business Value)",
    description:
      "Seberapa relevan fitur LamarIn untuk membantu pelamar menyiapkan CV dan lamaran kerja yang lebih terarah?",
  },
] as const;
