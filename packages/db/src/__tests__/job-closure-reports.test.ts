import { beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  existingJobs: [] as Array<{ id: string; status: "active" | "archived" }>,
  insertedRows: [] as Array<{ id: string }>,
  reportCount: 0,
  archivedRows: [] as Array<{ id: string }>,
  updateCalled: false,
}));

vi.mock("../client", () => {
  const tx = {
    select: vi.fn((projection: Record<string, unknown>) => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          if ("count" in projection) {
            return Promise.resolve([{ count: mockState.reportCount }]);
          }
          return {
            limit: vi.fn(() => Promise.resolve(mockState.existingJobs)),
          };
        }),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onConflictDoNothing: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve(mockState.insertedRows)),
        })),
      })),
    })),
    update: vi.fn(() => {
      mockState.updateCalled = true;
      return {
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: vi.fn(() => Promise.resolve(mockState.archivedRows)),
          })),
        })),
      };
    }),
  };

  return {
    db: {
      transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
    getPgClient: vi.fn(),
  };
});

import { submitJobClosureReport } from "../repositories/jobs";

describe("submitJobClosureReport", () => {
  beforeEach(() => {
    mockState.existingJobs = [{ id: "11111111-1111-4111-8111-111111111111", status: "active" }];
    mockState.insertedRows = [{ id: "99999999-9999-4999-8999-999999999999" }];
    mockState.reportCount = 1;
    mockState.archivedRows = [{ id: "11111111-1111-4111-8111-111111111111" }];
    mockState.updateCalled = false;
  });

  it("returns jobFound=false for invalid UUID or missing job without running transaction", async () => {
    const invalid = await submitJobClosureReport({
      jobId: "not-a-uuid",
      reporterFingerprint: "ip:abc",
    });
    expect(invalid.jobFound).toBe(false);

    mockState.existingJobs = [];
    const missing = await submitJobClosureReport({
      jobId: "11111111-1111-4111-8111-111111111111",
      reporterFingerprint: "ip:abc",
    });
    expect(missing).toEqual({
      jobFound: false,
      jobStatus: null,
      alreadyReported: false,
      reportCount: 0,
      autoArchived: false,
    });
  });

  it("records first report below threshold without auto-archiving", async () => {
    mockState.reportCount = 2;
    const res = await submitJobClosureReport({
      jobId: "11111111-1111-4111-8111-111111111111",
      reporterFingerprint: "ip:abc",
      reason: "closed_on_portal",
    });

    expect(res).toEqual({
      jobFound: true,
      jobStatus: "active",
      alreadyReported: false,
      reportCount: 2,
      autoArchived: false,
    });
    expect(mockState.updateCalled).toBe(false);
  });

  it("flags duplicate report idempotently when conflict occurs", async () => {
    mockState.insertedRows = [];
    mockState.reportCount = 1;
    const res = await submitJobClosureReport({
      jobId: "11111111-1111-4111-8111-111111111111",
      reporterFingerprint: "ip:abc",
    });

    expect(res).toEqual({
      jobFound: true,
      jobStatus: "active",
      alreadyReported: true,
      reportCount: 1,
      autoArchived: false,
    });
  });

  it("auto-archives active job when distinct report count reaches threshold (>= 3)", async () => {
    mockState.reportCount = 3;
    const res = await submitJobClosureReport({
      jobId: "11111111-1111-4111-8111-111111111111",
      reporterUserId: "22222222-2222-4222-8222-222222222222",
      reporterFingerprint: "user:22222222-2222-4222-8222-222222222222",
      reason: "broken_link",
    });

    expect(mockState.updateCalled).toBe(true);
    expect(res).toEqual({
      jobFound: true,
      jobStatus: "archived",
      alreadyReported: false,
      reportCount: 3,
      autoArchived: true,
    });
  });
});
