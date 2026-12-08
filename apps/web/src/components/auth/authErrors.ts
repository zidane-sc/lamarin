import { MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";

const ACCOUNT_SUSPENDED_MESSAGE =
  "Akun kamu sedang dinonaktifkan sementara oleh administrator. Hubungi tim LamarIn jika butuh bantuan.";

const INITIAL_ERROR_MAP: Record<string, string> = {
  auth_callback_failed: "Masuk dengan Google gagal atau dibatalkan. Silakan coba lagi.",
  oauth_failed: "Masuk dengan Google gagal atau dibatalkan. Silakan coba lagi.",
  oauth_error: "Masuk dengan Google gagal atau dibatalkan. Silakan coba lagi.",
  exchange_failed: "Sesi masuk tidak dapat diproses. Silakan coba masuk kembali.",
  access_denied: "Akses dibatalkan. Kamu dapat mencoba masuk kembali kapan saja.",
  invalid_or_expired_link:
    "Tautan verifikasi atau atur ulang sudah kedaluwarsa atau tidak valid. Silakan minta tautan baru.",
  invalid_token: "Tautan verifikasi atau atur ulang sudah tidak valid. Silakan minta tautan baru.",
  expired_token: "Tautan verifikasi atau atur ulang sudah kedaluwarsa. Silakan minta tautan baru.",
  otp_expired: "Tautan verifikasi atau atur ulang sudah kedaluwarsa. Silakan minta tautan baru.",
  confirm_failed: "Konfirmasi email belum berhasil diproses. Silakan kirim ulang email verifikasi.",
  verify_failed:
    "Tautan verifikasi atau atur ulang sudah kedaluwarsa atau tidak valid. Silakan kirim ulang email verifikasi atau minta tautan baru.",
  verification_failed:
    "Konfirmasi email belum berhasil diproses. Silakan kirim ulang email verifikasi.",
  recovery_failed:
    "Tautan atur ulang kata sandi tidak valid atau kedaluwarsa. Silakan minta ulang.",
  missing_token: "Tautan konfirmasi tidak lengkap. Silakan kirim ulang email verifikasi.",
  missing_code: "Respons masuk belum lengkap. Silakan coba masuk kembali.",
  email_not_verified: "Email kamu belum terverifikasi. Cek inbox untuk mengaktifkan akun.",
  account_suspended: ACCOUNT_SUSPENDED_MESSAGE,
  rate_limited: "Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.",
};

export function mapInitialAuthError(rawError: string | null | undefined): string | null {
  if (!rawError) {
    return null;
  }
  const normalized = rawError.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return (
    INITIAL_ERROR_MAP[normalized] ??
    "Sesi atau tautan autentikasi tidak valid atau sudah kedaluwarsa. Silakan coba lagi."
  );
}

export function isUnconfirmedEmailError(message: string, code?: string): boolean {
  const loweredMessage = message.toLowerCase();
  const loweredCode = code?.toLowerCase() ?? "";
  return (
    loweredCode === "email_not_confirmed" ||
    loweredMessage.includes("email not confirmed") ||
    loweredMessage.includes("not confirmed")
  );
}

export function isBannedAuthError(message: string, code?: string): boolean {
  const loweredMessage = message.toLowerCase();
  const loweredCode = code?.toLowerCase() ?? "";
  return (
    loweredCode === "user_banned" ||
    loweredMessage.includes("user is banned") ||
    loweredMessage.includes("banned")
  );
}

export function formatSupabaseAuthError(
  message: string,
  mode: "login" | "register",
  code?: string,
): string {
  const lowered = message.toLowerCase();
  if (lowered.includes("too many requests") || lowered.includes("rate limit")) {
    return "Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.";
  }
  if (mode === "login") {
    if (isBannedAuthError(message, code)) {
      return ACCOUNT_SUSPENDED_MESSAGE;
    }
    if (lowered.includes("invalid login credentials") || lowered.includes("invalid_credentials")) {
      return "Email atau kata sandi belum cocok. Periksa kembali atau klik Lupa sandi.";
    }
    return "Gagal masuk ke akun. Periksa email dan kata sandimu lalu coba lagi.";
  }
  if (lowered.includes("already registered") || lowered.includes("already exists")) {
    return "Email ini sudah terdaftar. Silakan masuk melalui tab Masuk atau atur ulang kata sandi.";
  }
  if (lowered.includes("password")) {
    return `Kata sandi harus terdiri dari minimal ${MIN_PASSWORD_LENGTH} karakter dengan kombinasi yang aman.`;
  }
  return "Pendaftaran belum berhasil diproses. Pastikan email aktif dan coba lagi.";
}
