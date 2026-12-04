import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

const postgresCalls = vi.hoisted(
  () =>
    [] as Array<{ url: string; options: Record<string, unknown>; beginMock: Mock; endMock: Mock }>,
);

vi.mock("postgres", () => {
  const factory = vi.fn((url: string, options: Record<string, unknown>) => {
    const beginMock = vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(async () => []));
    const endMock = vi.fn(async () => undefined);
    postgresCalls.push({ url, options, beginMock, endMock });
    return Object.assign(async () => [], {
      begin: beginMock,
      end: endMock,
    });
  });
  return { default: factory };
});

import {
  closeDbClients,
  getPgClient,
  isPgvectorIterativeScanSupported,
  resolvePgSslOption,
  STATEMENT_TIMEOUT_MS,
} from "../client";

describe("db client configuration", () => {
  const originalDirectUrl = process.env.DIRECT_URL;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    postgresCalls.length = 0;
  });

  afterEach(async () => {
    await closeDbClients();
    if (originalDirectUrl === undefined) {
      delete process.env.DIRECT_URL;
    } else {
      process.env.DIRECT_URL = originalDirectUrl;
    }
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it("exports STATEMENT_TIMEOUT_MS = 8000", () => {
    expect(STATEMENT_TIMEOUT_MS).toBe(8000);
  });

  it("sets connection.statement_timeout = 8000 on direct non-pooler connections and omits it on pooler connections", () => {
    process.env.DIRECT_URL = "postgresql://postgres:secret@db.example.supabase.co:5432/postgres";
    process.env.DATABASE_URL =
      "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true";

    getPgClient("direct");
    getPgClient("pooler");

    expect(postgresCalls).toHaveLength(2);
    expect(postgresCalls[0]?.options).toMatchObject({
      prepare: true,
      max: 5,
      connection: {
        statement_timeout: 8000,
      },
    });
    expect(postgresCalls[0]?.options).not.toHaveProperty("max_pipeline");
    expect(postgresCalls[1]?.options).toMatchObject({
      prepare: false,
      max_pipeline: 0,
    });
    expect(postgresCalls[1]?.options).not.toHaveProperty("connection");
  });

  it("omits startup statement_timeout and disables pipelining when direct falls back to a PgBouncer pooler URL", () => {
    delete process.env.DIRECT_URL;
    process.env.DATABASE_URL =
      "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true";

    getPgClient("direct");

    expect(postgresCalls).toHaveLength(1);
    expect(postgresCalls[0]?.options).toMatchObject({
      prepare: false,
      max: 5,
      max_pipeline: 0,
    });
    expect(postgresCalls[0]?.options).not.toHaveProperty("connection");
  });

  it("uses max=3 and max_pipeline=0 on pooler in Vercel/production Fluid Compute mode", async () => {
    const originalVercel = process.env.VERCEL;
    process.env.VERCEL = "1";
    process.env.DATABASE_URL =
      "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true";

    try {
      await closeDbClients();
      postgresCalls.length = 0;
      getPgClient("pooler");
      expect(postgresCalls).toHaveLength(1);
      expect(postgresCalls[0]?.options).toMatchObject({
        prepare: false,
        max: 3,
        max_pipeline: 0,
      });
    } finally {
      if (originalVercel === undefined) {
        delete process.env.VERCEL;
      } else {
        process.env.VERCEL = originalVercel;
      }
    }
  });

  it("delegates pooler.begin lazily to a serialized max=1 transaction client and closes both", async () => {
    process.env.DATABASE_URL =
      "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true";

    const pooler = getPgClient("pooler");
    expect(postgresCalls).toHaveLength(1);

    const events: string[] = [];
    const tx1 = pooler.begin(async () => {
      events.push("start-1");
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      events.push("end-1");
      return "first";
    });
    const tx2 = pooler.begin(async () => {
      events.push("start-2");
      events.push("end-2");
      return "second";
    });

    expect(await Promise.all([tx1, tx2])).toEqual(["first", "second"]);
    expect(events).toEqual(["start-1", "end-1", "start-2", "end-2"]);
    expect(postgresCalls).toHaveLength(2);
    expect(postgresCalls[1]?.options).toMatchObject({
      prepare: false,
      max: 1,
    });
    expect(postgresCalls[1]?.options).not.toHaveProperty("max_pipeline");
    expect(postgresCalls[1]?.beginMock).toHaveBeenCalledTimes(2);

    await closeDbClients();
    expect(postgresCalls[0]?.endMock).toHaveBeenCalledTimes(1);
    expect(postgresCalls[1]?.endMock).toHaveBeenCalledTimes(1);
  });

  it("detects pgvector iterative scan support for >= 0.8.0", () => {
    expect(isPgvectorIterativeScanSupported("0.8.0")).toBe(true);
    expect(isPgvectorIterativeScanSupported("0.8.1")).toBe(true);
    expect(isPgvectorIterativeScanSupported("1.0.0")).toBe(true);
    expect(isPgvectorIterativeScanSupported("0.7.4")).toBe(false);
    expect(isPgvectorIterativeScanSupported(null)).toBe(false);
  });

  it("enforces TLS 'require' on remote PostgreSQL URLs while preserving explicit sslmode and local loopback plaintext", async () => {
    const originalPgSslMode = process.env.PGSSLMODE;
    delete process.env.PGSSLMODE;

    try {
      expect(
        resolvePgSslOption("postgresql://postgres:secret@db.example.supabase.co:5432/postgres"),
      ).toBe("require");
      expect(
        resolvePgSslOption(
          "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
        ),
      ).toBe("require");
      expect(
        resolvePgSslOption(
          "postgresql://postgres:secret@db.example.supabase.co:5432/postgres?sslmode=verify-full",
        ),
      ).toBeUndefined();
      expect(
        resolvePgSslOption("postgresql://postgres:postgres@127.0.0.1:5432/lamarin_test"),
      ).toBeUndefined();
      expect(
        resolvePgSslOption("postgresql://postgres:postgres@localhost:5432/lamarin_test"),
      ).toBeUndefined();

      process.env.PGSSLMODE = "verify-full";
      expect(
        resolvePgSslOption("postgresql://postgres:secret@db.example.supabase.co:5432/postgres"),
      ).toBe("verify-full");
      delete process.env.PGSSLMODE;

      await closeDbClients();
      postgresCalls.length = 0;
      process.env.DIRECT_URL = "postgresql://postgres:secret@db.example.supabase.co:5432/postgres";
      getPgClient("direct");
      expect(postgresCalls[0]?.options).toMatchObject({
        ssl: "require",
      });

      await closeDbClients();
      postgresCalls.length = 0;
      process.env.DIRECT_URL =
        "postgresql://postgres:secret@db.example.supabase.co:5432/postgres?sslmode=verify-full";
      getPgClient("direct");
      expect(postgresCalls[0]?.options).not.toHaveProperty("ssl");
    } finally {
      if (originalPgSslMode === undefined) {
        delete process.env.PGSSLMODE;
      } else {
        process.env.PGSSLMODE = originalPgSslMode;
      }
    }
  });

  it("enforces full CA + hostname verification when PG_SSL_CA_CERT or PGSSLROOTCERT is configured", () => {
    const originalCaCert = process.env.PG_SSL_CA_CERT;
    const originalRootCert = process.env.PGSSLROOTCERT;
    const tempDir = mkdtempSync(path.join(tmpdir(), "lamarin-pg-ca-"));
    const samplePem = "-----BEGIN CERTIFICATE-----\nMIIBTESTCERT\n-----END CERTIFICATE-----\n";

    try {
      delete process.env.PGSSLROOTCERT;
      process.env.PG_SSL_CA_CERT = samplePem.replace(/\n/g, "\\n");
      expect(
        resolvePgSslOption(
          "postgresql://postgres:secret@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require",
        ),
      ).toEqual({ ca: samplePem, rejectUnauthorized: true });
      // Local loopback stays plaintext unless TLS is explicitly requested in URL
      expect(
        resolvePgSslOption("postgresql://postgres:postgres@127.0.0.1:5432/lamarin_test"),
      ).toBeUndefined();
      // Explicit sslmode=disable is still honored
      expect(
        resolvePgSslOption(
          "postgresql://postgres:secret@db.example.supabase.co:5432/postgres?sslmode=disable",
        ),
      ).toBeUndefined();

      // Base64-encoded PEM works cleanly
      process.env.PG_SSL_CA_CERT = Buffer.from(samplePem, "utf8").toString("base64");
      expect(
        resolvePgSslOption("postgresql://postgres:secret@db.example.supabase.co:5432/postgres"),
      ).toEqual({ ca: samplePem, rejectUnauthorized: true });

      // Invalid CA cert fails closed instead of silently downgrading
      process.env.PG_SSL_CA_CERT = "not-a-valid-pem";
      expect(() =>
        resolvePgSslOption("postgresql://postgres:secret@db.example.supabase.co:5432/postgres"),
      ).toThrow("Invalid PG_SSL_CA_CERT");

      // File path via PGSSLROOTCERT works cleanly
      delete process.env.PG_SSL_CA_CERT;
      const certFile = path.join(tempDir, "prod-ca-2021.crt");
      writeFileSync(certFile, samplePem, "utf8");
      process.env.PGSSLROOTCERT = certFile;
      expect(
        resolvePgSslOption(
          "postgresql://postgres:secret@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require",
        ),
      ).toEqual({ ca: samplePem, rejectUnauthorized: true });
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
      if (originalCaCert === undefined) {
        delete process.env.PG_SSL_CA_CERT;
      } else {
        process.env.PG_SSL_CA_CERT = originalCaCert;
      }
      if (originalRootCert === undefined) {
        delete process.env.PGSSLROOTCERT;
      } else {
        process.env.PGSSLROOTCERT = originalRootCert;
      }
    }
  });
});
