import { createHash } from "node:crypto";
import { MAX_MISSION_PROOF_BYTES } from "@lamarin/db";

export type DetectedProofImage =
  | {
      valid: true;
      mimeType: "image/png" | "image/jpeg" | "image/webp";
      extension: "png" | "jpg" | "webp";
      sha256: string;
      sizeBytes: number;
    }
  | {
      valid: false;
      message: string;
    };

export function detectProofImageMagicBytes(bytes: Uint8Array): DetectedProofImage {
  if (bytes.byteLength <= 0) {
    return { valid: false, message: "File screenshot tidak boleh kosong." };
  }

  if (bytes.byteLength > MAX_MISSION_PROOF_BYTES) {
    return { valid: false, message: "Ukuran gambar screenshot maksimal 3 MB." };
  }

  let mimeType: "image/png" | "image/jpeg" | "image/webp" | null = null;
  let extension: "png" | "jpg" | "webp" | null = null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    mimeType = "image/png";
    extension = "png";
  } else if (
    // JPEG: FF D8 FF
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    mimeType = "image/jpeg";
    extension = "jpg";
  } else if (
    // WEBP: "RIFF" .... "WEBP"
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    mimeType = "image/webp";
    extension = "webp";
  }

  if (!mimeType || !extension) {
    return {
      valid: false,
      message: "Format screenshot wajib berupa gambar PNG, JPG/JPEG, atau WEBP yang valid.",
    };
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");

  return {
    valid: true,
    mimeType,
    extension,
    sha256,
    sizeBytes: bytes.byteLength,
  };
}
