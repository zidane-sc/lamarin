import { beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  updateCalls: [] as Array<{ set: Record<string, unknown> }>,
  updateQueue: [] as Array<Array<Record<string, unknown>>>,
  insertValues: [] as Array<Record<string, unknown>>,
}));

vi.mock("../client", () => {
  const makeSelectChain = () => {
    const rowsPromise = () => Promise.resolve(mockState.selectQueue.shift() ?? []);
    const chain: Record<string, unknown> = {
      from: vi.fn(() => chain),
      where: vi.fn(() => chain),
      limit: vi.fn(() => rowsPromise()),
      for: vi.fn(() => rowsPromise()),
      // biome-ignore lint/suspicious/noThenProperty: intentional thenable Drizzle mock
      then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
        rowsPromise().then(resolve, reject),
    };
    return chain;
  };

  const tx = {
    select: vi.fn(() => makeSelectChain()),
    insert: vi.fn(() => ({
      values: vi.fn((vals: Record<string, unknown>) => {
        mockState.insertValues.push(vals);
        return {
          onConflictDoNothing: vi.fn(() => ({
            returning: vi.fn(async () => []),
          })),
          returning: vi.fn(async () => [{ id: "tx-1" }]),
        };
      }),
    })),
    update: vi.fn(() => ({
      set: vi.fn((setVal: Record<string, unknown>) => ({
        where: vi.fn(() => {
          mockState.updateCalls.push({ set: setVal });
          const rows = mockState.updateQueue.shift() ?? [];
          return {
            returning: vi.fn(async () => rows),
            // biome-ignore lint/suspicious/noThenProperty: intentional thenable Drizzle mock
            then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
              Promise.resolve(rows).then(resolve, reject),
          };
        }),
      })),
    })),
  };

  return {
    db: {
      transaction: vi.fn(async (fn: (txArg: typeof tx) => Promise<unknown>) => fn(tx)),
    },
    getPgClient: vi.fn(),
  };
});

import { settleCreditOrderFromMidtrans } from "../repositories/credits";

const ORDER_ROW = {
  id: "11111111-1111-4111-8111-111111111111",
  orderId: "LMR-ORDER-1",
  userId: "22222222-2222-4222-8222-222222222222",
  packageKey: "starter" as const,
  creditsAmount: 30,
  grossAmountIdr: 15_000,
  status: "paid" as const,
  midtransSnapToken: "snap-1",
  midtransRedirectUrl: "https://app.midtrans.com/snap/1",
  midtransTransactionId: "mtx-1",
  paymentType: "qris",
  rawNotificationJson: null,
  paidAt: new Date("2026-12-08T01:00:00.000Z"),
  expiresAt: new Date("2026-12-08T02:00:00.000Z"),
  createdAt: new Date("2026-12-08T00:55:00.000Z"),
  updatedAt: new Date("2026-12-08T01:00:00.000Z"),
};

describe("settleCreditOrderFromMidtrans refund clawback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.selectQueue = [];
    mockState.updateCalls = [];
    mockState.updateQueue = [];
    mockState.insertValues = [];
  });

  it("claws back up to available wallet balance and logs topup_refund transaction", async () => {
    // 1. select order (for update), 2. select wallet (ensureWalletLockedTx), 3. select existing refund tx
    mockState.selectQueue.push(
      [ORDER_ROW],
      [
        {
          userId: ORDER_ROW.userId,
          balance: 20,
          lifetimeEarned: 50,
          lifetimeSpent: 30,
          referralCode: "LMR-ABC123",
          currentCheckinStreak: 0,
          lastCheckinDate: null,
        },
      ],
      [],
    );
    mockState.updateQueue.push([], [{ ...ORDER_ROW, status: "refunded" }]);

    const res = await settleCreditOrderFromMidtrans({
      orderId: ORDER_ROW.orderId,
      transactionStatus: "refund",
      midtransTransactionId: "mtx-refund-1",
      paymentType: "qris",
      grossAmountRaw: "15000.00",
    });

    expect(res).toMatchObject({
      found: true,
      amountMismatch: false,
      creditsGranted: 0,
      creditsReversed: 20,
      alreadyPaid: true,
      walletBalance: 0,
    });
    expect(mockState.updateCalls[0]?.set).toMatchObject({
      balance: 0,
      lifetimeEarned: 30,
    });
    const refundTx = mockState.insertValues.find((v) => v.txType === "topup_refund");
    expect(refundTx).toMatchObject({
      txType: "topup_refund",
      amount: -20,
      balanceAfter: 0,
      idempotencyKey: `refund:${ORDER_ROW.orderId}`,
      referenceType: "credit_order",
      referenceId: ORDER_ROW.orderId,
    });
  });

  it("handles zero-balance refund gracefully without inserting zero-amount ledger row", async () => {
    mockState.selectQueue.push(
      [ORDER_ROW],
      [
        {
          userId: ORDER_ROW.userId,
          balance: 0,
          lifetimeEarned: 30,
          lifetimeSpent: 30,
          referralCode: "LMR-ABC123",
          currentCheckinStreak: 0,
          lastCheckinDate: null,
        },
      ],
      [],
    );
    mockState.updateQueue.push([{ ...ORDER_ROW, status: "refunded" }]);

    const res = await settleCreditOrderFromMidtrans({
      orderId: ORDER_ROW.orderId,
      transactionStatus: "chargeback",
    });

    expect(res).toMatchObject({
      found: true,
      amountMismatch: false,
      creditsGranted: 0,
      creditsReversed: 0,
      walletBalance: 0,
    });
    expect(mockState.insertValues.filter((v) => v.txType === "topup_refund")).toHaveLength(0);
  });
});
