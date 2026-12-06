import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  updateQueue: [] as Array<Array<Record<string, unknown>>>,
  queries: [] as Array<{
    kind: "select" | "update";
    keys: string[];
    whereSql: string;
    whereParams: unknown[];
    set?: Record<string, unknown>;
  }>,
}));

const dialect = new PgDialect();

function compileExpr(expr: SQL | undefined): { sql: string; params: unknown[] } {
  if (!expr) {
    return { sql: "", params: [] };
  }
  return dialect.sqlToQuery(expr);
}

vi.mock("../client", () => ({
  db: {
    select: (projection: Record<string, unknown>) => {
      let whereExpr: SQL | undefined;
      const chain = {
        from: () => chain,
        where: (expr?: SQL) => {
          whereExpr = expr;
          return chain;
        },
        limit: () => {
          const compiled = compileExpr(whereExpr);
          mockState.queries.push({
            kind: "select",
            keys: Object.keys(projection),
            whereSql: compiled.sql,
            whereParams: compiled.params,
          });
          return Promise.resolve(mockState.selectQueue.shift() ?? []);
        },
      };
      return chain;
    },
    update: () => {
      let setValues: Record<string, unknown> = {};
      let whereExpr: SQL | undefined;
      const chain = {
        set: (values: Record<string, unknown>) => {
          setValues = values;
          return chain;
        },
        where: (expr?: SQL) => {
          whereExpr = expr;
          return chain;
        },
        returning: (projection: Record<string, unknown>) => {
          const compiled = compileExpr(whereExpr);
          mockState.queries.push({
            kind: "update",
            keys: Object.keys(projection),
            whereSql: compiled.sql,
            whereParams: compiled.params,
            set: setValues,
          });
          return Promise.resolve(mockState.updateQueue.shift() ?? []);
        },
      };
      return chain;
    },
  },
}));

import {
  getUserJobPreferences,
  getUserProfileRole,
  getUserProfileSettings,
  updateUserProfileSettings,
} from "../repositories/profiles";

const VALID_USER_ID = "11111111-1111-4111-8111-111111111111";

describe("profiles repository", () => {
  beforeEach(() => {
    mockState.selectQueue = [];
    mockState.updateQueue = [];
    mockState.queries = [];
  });

  it("rejects non-UUID userIds without touching the database", async () => {
    expect(await getUserProfileRole("not-a-uuid")).toBeNull();
    expect(await getUserJobPreferences("not-a-uuid")).toBeNull();
    expect(await getUserProfileSettings("")).toBeNull();
    expect(await updateUserProfileSettings({ userId: "bad-id", fullName: "Budi" })).toBeNull();
    expect(mockState.queries).toHaveLength(0);
  });

  it("normalizes job preferences when reading getUserJobPreferences", async () => {
    mockState.selectQueue.push([
      {
        preferredCity: "  Bandung  ",
        preferredWorkMode: "remote",
        preferredClusters: ["software-it", "software-it", "invalid-cluster", "uiux-design"],
      },
    ]);

    const prefs = await getUserJobPreferences(VALID_USER_ID);
    expect(prefs).toEqual({
      preferredCity: "Bandung",
      preferredWorkMode: "remote",
      preferredClusters: ["software-it", "uiux-design"],
    });
    expect(mockState.queries[0]?.keys).toEqual([
      "preferredCity",
      "preferredWorkMode",
      "preferredClusters",
    ]);
  });

  it("updates only allowlisted settings columns and normalizes inputs", async () => {
    const now = new Date("2026-12-06T00:00:00.000Z");
    mockState.updateQueue.push([
      {
        id: VALID_USER_ID,
        email: "budi@example.com",
        fullName: "Budi Santoso",
        avatarUrl: null,
        emailVerifiedAt: now,
        role: "user",
        preferredCity: null,
        preferredWorkMode: "hybrid",
        preferredClusters: ["data-analytics"],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const updated = await updateUserProfileSettings({
      userId: `  ${VALID_USER_ID}  `,
      fullName: "  Budi Santoso  ",
      preferredCity: "   ",
      preferredWorkMode: "hybrid",
      preferredClusters: ["data-analytics", "data-analytics"],
    });

    expect(updated?.fullName).toBe("Budi Santoso");
    expect(updated?.preferredCity).toBeNull();
    expect(updated?.preferredWorkMode).toBe("hybrid");
    expect(updated?.preferredClusters).toEqual(["data-analytics"]);

    const query = mockState.queries[0];
    expect(query?.kind).toBe("update");
    expect(query?.whereParams).toEqual([VALID_USER_ID]);
    expect(query?.set).toMatchObject({
      fullName: "Budi Santoso",
      preferredCity: null,
      preferredWorkMode: "hybrid",
      preferredClusters: ["data-analytics"],
    });
    expect(query?.set).not.toHaveProperty("role");
    expect(query?.set).not.toHaveProperty("email");
    expect(query?.set).not.toHaveProperty("emailVerifiedAt");
  });
});
