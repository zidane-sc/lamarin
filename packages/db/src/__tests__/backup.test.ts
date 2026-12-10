import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseBackupArgs } from "../backup/cli-backup";
import { parseRestoreArgs } from "../backup/cli-restore";
import {
  assertDirectBackupUrl,
  assertEncryptionPassphrase,
  type BackupManifest,
  decryptFileOpenSsl,
  encryptFileOpenSsl,
  filterRestoreToc,
  formatTelegramBackupSummary,
  isRemoteSupabaseHost,
  parsePgMajorVersion,
  preparePgCliEnv,
  reassembleFileChunks,
  redactDbUrl,
  resolveInputParts,
  sanitizeDbError,
  sendTelegramDocument,
  sendTelegramMessage,
  sha256File,
  splitFileIntoChunks,
  stripPgRestrictMetaCommands,
  validateDumpToc,
} from "../backup/core";

const tempDirs: string[] = [];

async function makeTempDir(prefix = "lamarin-backup-test-"): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("backup URL & TLS guards", () => {
  it("accepts session pooler (5432) and direct Postgres URLs", () => {
    const url =
      "postgresql://postgres.abc:super-secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require";
    expect(assertDirectBackupUrl(url)).toBe(url);
    expect(isRemoteSupabaseHost(url)).toBe(true);
    expect(redactDbUrl(url)).toBe(
      "postgresql://postgres.abc:***@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require",
    );
    expect(sanitizeDbError(`failed connecting to ${url} with super-secret`, url)).not.toContain(
      "super-secret",
    );
  });

  it("rejects transaction pooler (:6543 or pgbouncer=true)", () => {
    expect(() =>
      assertDirectBackupUrl(
        "postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
      ),
    ).toThrow(/6543/);

    expect(() =>
      assertDirectBackupUrl(
        "postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?pgbouncer=true",
      ),
    ).toThrow(/pgbouncer/);
  });

  it("prepares PGSSLROOTCERT temp file when PG_SSL_CA_CERT is provided and cleans up", async () => {
    const fakePem = "-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----\n";
    const base64Pem = Buffer.from(fakePem, "utf8").toString("base64");
    const result = await preparePgCliEnv(
      "postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres",
      {
        PG_SSL_CA_CERT: base64Pem,
      },
    );

    expect(result.env.PGSSLMODE).toBe("verify-full");
    expect(result.env.PGSSLROOTCERT).toBeTruthy();
    const certPath = result.env.PGSSLROOTCERT ?? "";
    expect(await readFile(certPath, "utf8")).toBe(fakePem);

    await result.cleanup();
    await expect(readFile(certPath, "utf8")).rejects.toThrow();
  });
});

describe("PG version & TOC validation", () => {
  it("parses PostgreSQL major version strings", () => {
    expect(parsePgMajorVersion("pg_dump (PostgreSQL) 17.5 (Ubuntu 17.5-1.pgdg22.04+1)")).toBe(17);
    expect(parsePgMajorVersion("15.8 (Ubuntu 15.8-1.pgdg20.04+1)")).toBe(15);
    expect(parsePgMajorVersion("unknown")).toBeNull();
  });

  it("validates required tables in pg_restore --list TOC output", () => {
    const validToc = [
      "; Archive created at 2026-12-11",
      "234; 1259 16401 TABLE public jobs postgres",
      "235; 1259 16402 TABLE public profiles postgres",
      "236; 1259 16403 TABLE public credit_wallets postgres",
      "237; 1259 16404 TABLE public _lamarin_migrations postgres",
      "4001; 0 16401 TABLE DATA public jobs postgres",
    ].join("\n");

    expect(validateDumpToc(validToc)).toEqual({
      ok: true,
      missingTables: [],
      lineCount: 5,
    });

    const missingToc = "234; 1259 16401 TABLE public jobs postgres\n";
    const badResult = validateDumpToc(missingToc);
    expect(badResult.ok).toBe(false);
    expect(badResult.missingTables).toEqual(["profiles", "credit_wallets", "_lamarin_migrations"]);
  });

  it("strips public schema creation and comment entries from restore TOC list", () => {
    const rawToc = [
      "; Archive header",
      "7; 2615 2200 SCHEMA - public pg_database_owner",
      "4122; 0 0 COMMENT - SCHEMA public pg_database_owner",
      "234; 1259 16401 TABLE public jobs postgres",
    ].join("\n");

    const filtered = filterRestoreToc(rawToc);
    expect(filtered).not.toContain("SCHEMA - public");
    expect(filtered).not.toContain("COMMENT - SCHEMA public");
    expect(filtered).toContain("234; 1259 16401 TABLE public jobs postgres");
  });

  it("strips pg_dump 18 restrict/unrestrict meta-commands from SQL text", () => {
    const rawSql = [
      "-- header",
      "\\restrict ABC123xyz_token",
      "INSERT INTO auth.users (id) VALUES ('11111111-1111-4111-8111-111111111111');",
      "\\unrestrict ABC123xyz_token",
    ].join("\n");

    const sanitized = stripPgRestrictMetaCommands(rawSql);
    expect(sanitized).not.toContain("\\restrict");
    expect(sanitized).not.toContain("\\unrestrict");
    expect(sanitized).toContain("INSERT INTO auth.users");
  });
});

describe("OpenSSL encryption & chunk splitting", () => {
  it("rejects short encryption passphrases", () => {
    expect(() => assertEncryptionPassphrase("short")).toThrow(/16/);
  });

  it("round-trips encrypt and decrypt with OpenSSL AES-256-PBKDF2", async () => {
    const dir = await makeTempDir();
    const plainPath = path.join(dir, "sample.tar.gz");
    const encPath = path.join(dir, "sample.tar.gz.enc");
    const decPath = path.join(dir, "sample.decrypted.tar.gz");

    const payload = Buffer.from("lamarin-db-backup-payload-test-0123456789", "utf8");
    await writeFile(plainPath, payload);

    const passphrase = "correct-horse-battery-staple-lamarin-2026";
    await encryptFileOpenSsl(plainPath, encPath, passphrase);

    const encBytes = await readFile(encPath);
    expect(encBytes.toString("utf8")).not.toContain("lamarin-db-backup-payload");

    await decryptFileOpenSsl(encPath, decPath, passphrase);
    expect(await readFile(decPath)).toEqual(payload);

    await expect(
      decryptFileOpenSsl(encPath, path.join(dir, "bad.tar.gz"), "wrong-passphrase-1234567890"),
    ).rejects.toThrow(/OpenSSL decryption failed/);
  });

  it("splits oversized encrypted files into <= chunk cap parts and reassembles identically", async () => {
    const dir = await makeTempDir();
    const sourcePath = path.join(dir, "lamarin-backup-20261211.tar.gz.enc");
    const sourceBytes = Buffer.alloc(2500, 0x4b);
    for (let i = 0; i < sourceBytes.length; i += 1) {
      sourceBytes[i] = i % 251;
    }
    await writeFile(sourcePath, sourceBytes);
    const expectedSha = await sha256File(sourcePath);

    const partsDir = path.join(dir, "parts");
    const parts = await splitFileIntoChunks(sourcePath, 1000, partsDir);
    expect(parts).toHaveLength(3);
    expect(parts.map((p) => path.basename(p))).toEqual([
      "lamarin-backup-20261211.tar.gz.enc.part000",
      "lamarin-backup-20261211.tar.gz.enc.part001",
      "lamarin-backup-20261211.tar.gz.enc.part002",
    ]);

    const resolvedFromPart = await resolveInputParts(parts[0] ?? "");
    expect(resolvedFromPart).toEqual(parts);

    const resolvedFromDir = await resolveInputParts(partsDir);
    expect(resolvedFromDir).toEqual(parts);

    const reassembledPath = path.join(dir, "reassembled.tar.gz.enc");
    await reassembleFileChunks(resolvedFromPart, reassembledPath);
    expect(await sha256File(reassembledPath)).toBe(expectedSha);
  });
});

describe("Telegram formatting & API delivery", () => {
  it("formats concise backup summary for Telegram", () => {
    const manifest: BackupManifest = {
      version: 1,
      app: "lamarin",
      createdAtUtc: "2026-12-11T03:00:00.000Z",
      pgServerVersion: "17.4",
      pgClientVersion: "pg_dump (PostgreSQL) 17.5",
      leanMode: false,
      authIncluded: true,
      publicDumpFilename: "lamarin-public-20261211-030000Z.dump",
      publicDumpBytes: 1_500_000,
      publicDumpSha256: "abc123",
      authDumpFilename: "lamarin-auth-20261211-030000Z.sql",
      authDumpBytes: 12_000,
      authDumpSha256: "def456",
      tableCounts: {
        jobs: 12450,
        profiles: 32,
        credit_orders: 5,
      },
    };

    const text = formatTelegramBackupSummary({
      manifest,
      encryptedBytes: 980_000,
      encryptedSha256: "deadbeef",
      partCount: 1,
      runUrl: "https://github.com/zidane-sc/lamarin/actions/runs/1",
    });

    expect(text).toContain("LamarIn DB Backup Sukses");
    expect(text).toContain("jobs: 12,450");
    expect(text).toContain("Auth snapshot: Ya");
    expect(text).toContain("SHA-256 (.enc): deadbeef");
  });

  it("sends Telegram document & message and redacts bot token on error", async () => {
    const dir = await makeTempDir();
    const docPath = path.join(dir, "backup.tar.gz.enc");
    await writeFile(docPath, "encrypted-bytes");

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response("Unauthorized token fake-telegram-bot-token-for-unit-test", { status: 401 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const config = {
      botToken: "fake-telegram-bot-token-for-unit-test",
      chatId: "-1001234567890",
      messageThreadId: 42,
      apiBaseUrl: "https://api.telegram.org",
    };

    await sendTelegramDocument(config, docPath, "Part 1/1");
    await sendTelegramMessage(config, "Done");

    const docCall = fetchMock.mock.calls[0]?.[1];
    expect(docCall?.body).toBeInstanceOf(FormData);
    if (!(docCall?.body instanceof FormData)) {
      throw new Error("Expected FormData body for sendDocument");
    }
    expect(docCall.body.get("message_thread_id")).toBe("42");

    const msgCall = fetchMock.mock.calls[1]?.[1];
    expect(JSON.parse(String(msgCall?.body))).toMatchObject({
      chat_id: "-1001234567890",
      message_thread_id: 42,
      text: "Done",
    });

    await expect(sendTelegramMessage(config, "Fail")).rejects.toThrow(/\[REDACTED_BOT_TOKEN\]/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("CLI argument parsing", () => {
  it("parses backup and restore CLI flags", () => {
    const backupOpts = parseBackupArgs([
      "--telegram",
      "--lean",
      "--no-auth",
      "--keep-local=7",
      "--out-dir=./tmp-backups",
    ]);
    expect(backupOpts.telegram).toBe(true);
    expect(backupOpts.lean).toBe(true);
    expect(backupOpts.includeAuth).toBe(false);
    expect(backupOpts.keepLocal).toBe(7);
    expect(backupOpts.outDir.endsWith("tmp-backups")).toBe(true);

    const restoreOpts = parseRestoreArgs([
      "--file=./backups/test.tar.gz.enc",
      "--dry-run",
      "--clean",
      "--local-compat",
      "--allow-remote",
      "--confirm-restore=LAMARIN_RESTORE",
    ]);
    expect(restoreOpts.dryRun).toBe(true);
    expect(restoreOpts.clean).toBe(true);
    expect(restoreOpts.localCompat).toBe(true);
    expect(restoreOpts.allowRemote).toBe(true);
    expect(restoreOpts.confirmRestore).toBe("LAMARIN_RESTORE");
  });
});
