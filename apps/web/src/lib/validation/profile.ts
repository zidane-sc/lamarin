import { z } from "zod";
import { isValidEmail, MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";

export const PROFILE_CATEGORY_CLUSTERS = [
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
] as const;

export const PROFILE_WORK_MODES = ["remote", "hybrid", "onsite"] as const;

export function hasDisallowedControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) {
      return true;
    }
  }
  return false;
}

export const patchProfileBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .max(120, "Nama lengkap maksimal 120 karakter.")
      .refine((val) => !hasDisallowedControlChars(val), {
        message: "Nama lengkap mengandung karakter tidak valid.",
      })
      .nullable()
      .optional(),
    preferredCity: z
      .string()
      .trim()
      .max(80, "Nama kota preferensi maksimal 80 karakter.")
      .refine((val) => !hasDisallowedControlChars(val), {
        message: "Nama kota preferensi mengandung karakter tidak valid.",
      })
      .nullable()
      .optional(),
    preferredWorkMode: z.enum(PROFILE_WORK_MODES).nullable().optional(),
    preferredClusters: z.array(z.enum(PROFILE_CATEGORY_CLUSTERS)).max(6).optional(),
  })
  .strict()
  .refine(
    (val) =>
      val.fullName !== undefined ||
      val.preferredCity !== undefined ||
      val.preferredWorkMode !== undefined ||
      val.preferredClusters !== undefined,
    {
      message: "Minimal satu pengaturan profil atau preferensi harus dikirim.",
    },
  );

export const changePasswordBodySchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Kata sandi saat ini wajib diisi.")
      .max(128, "Kata sandi maksimal 128 karakter.")
      .optional(),
    newPassword: z
      .string()
      .min(
        MIN_PASSWORD_LENGTH,
        `Kata sandi baru minimal harus terdiri dari ${MIN_PASSWORD_LENGTH} karakter.`,
      )
      .max(128, "Kata sandi maksimal 128 karakter."),
  })
  .strict();

export const changeEmailBodySchema = z
  .object({
    newEmail: z
      .string()
      .trim()
      .max(254, "Format email maksimal 254 karakter.")
      .refine(isValidEmail, { message: "Format alamat email baru tidak valid." }),
    currentPassword: z
      .string()
      .min(1, "Kata sandi saat ini wajib diisi.")
      .max(128, "Kata sandi maksimal 128 karakter.")
      .optional(),
  })
  .strict();
