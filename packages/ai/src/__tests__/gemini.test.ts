import { EMBEDDING_DIMENSIONS } from "@lamarin/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { InvalidEmbeddingVectorError, vectorL2Norm } from "../embedding/normalize";
import {
  createGeminiClient,
  embedSingleText,
  embedTexts,
  executeWithGeminiClient,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_FLASH_MODEL,
  type GeminiClientLike,
  type GeminiEmbedContentParams,
  type GeminiGenerateContentParams,
  type GeminiKeyEventPayload,
  generateStructuredJson,
  getGeminiFlashModel,
  getGeminiKeyPoolFingerprints,
  isAuthKeyError,
  isTimeoutOrAbortError,
  resetGeminiKeyCooldownsForTests,
  resetGeminiKeyEventReporterForTests,
  resolveGeminiApiKeys,
  sanitizeErrorMessage,
  setGeminiKeyEventReporter,
} from "../provider/gemini";
import {
  createTokenPacer,
  extractSafeErrorDetails,
  isRetryableGeminiError,
  withRetry,
} from "../provider/retry";

function makeUnnormalizedVector(seed: number, length = EMBEDDING_DIMENSIONS): number[] {
  return Array.from({ length }, (_, idx) => ((idx + seed) % 7) + 1);
}

describe("Gemini provider & retry resilience", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalApiKeys = process.env.GEMINI_API_KEYS;
  const originalFlashModel = process.env.GEMINI_FLASH_MODEL;

  afterEach(() => {
    vi.useRealTimers();
    resetGeminiKeyCooldownsForTests();
    resetGeminiKeyEventReporterForTests();
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
    if (originalApiKeys === undefined) {
      delete process.env.GEMINI_API_KEYS;
    } else {
      process.env.GEMINI_API_KEYS = originalApiKeys;
    }
    if (originalFlashModel === undefined) {
      delete process.env.GEMINI_FLASH_MODEL;
    } else {
      process.env.GEMINI_FLASH_MODEL = originalFlashModel;
    }
    vi.restoreAllMocks();
  });

  it("throws lazily from createGeminiClient when GEMINI_API_KEY is missing", () => {
    delete process.env.GEMINI_API_KEY;

    expect(() => createGeminiClient()).toThrow(/GEMINI_API_KEY/);
    expect(() => createGeminiClient("   ")).toThrow(/GEMINI_API_KEY/);

    const client = createGeminiClient("test-key-123");
    const typedClient: GeminiClientLike = client;
    expect(typedClient.models).toBeDefined();
  });

  it("returns [] immediately for empty or whitespace-only inputs without calling Gemini API", async () => {
    delete process.env.GEMINI_API_KEY;

    const embedSpy = vi.fn();
    const client: GeminiClientLike = {
      models: {
        embedContent: embedSpy,
        generateContent: vi.fn(),
      },
    };

    expect(await embedTexts([], { taskType: "RETRIEVAL_DOCUMENT", client })).toEqual([]);
    expect(await embedTexts(["   ", "\n\t"], { taskType: "RETRIEVAL_QUERY", client })).toEqual([]);
    expect(await embedTexts([], { taskType: "RETRIEVAL_DOCUMENT" })).toEqual([]);
    await expect(
      embedTexts(["Backend Golang", "   "], { taskType: "RETRIEVAL_DOCUMENT", client }),
    ).rejects.toThrow(InvalidEmbeddingVectorError);
    expect(embedSpy).not.toHaveBeenCalled();
  });

  it("chunks >32 inputs into multiple batches, forwards taskType/timeout, and L2-normalizes vectors", async () => {
    const recordedCalls: GeminiEmbedContentParams[] = [];

    const client: GeminiClientLike = {
      models: {
        embedContent: vi.fn(async (params: GeminiEmbedContentParams) => {
          recordedCalls.push(params);
          return {
            embeddings: params.contents.map((_, idx) => ({
              values: makeUnnormalizedVector(idx + 1),
            })),
          };
        }),
        generateContent: vi.fn(),
      },
    };

    const inputs = Array.from({ length: 70 }, (_, idx) => `  Job description ${idx}  `);
    const vectors = await embedTexts(inputs, {
      taskType: "RETRIEVAL_DOCUMENT",
      timeoutMs: 15_000,
      client,
    });

    expect(recordedCalls).toHaveLength(3);
    expect(recordedCalls.map((call) => call.contents.length)).toEqual([32, 32, 6]);
    expect(recordedCalls[0]?.contents[0]).toBe("Job description 0");
    expect(recordedCalls[0]).toMatchObject({
      model: GEMINI_EMBEDDING_MODEL,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_DOCUMENT",
        httpOptions: { timeout: 15_000 },
      },
    });

    expect(vectors).toHaveLength(70);
    for (const vector of vectors) {
      expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
      expect(vectorL2Norm(vector)).toBeCloseTo(1.0, 6);
    }
  });

  it("clamps oversized batchSize to 50 and forwards RETRIEVAL_QUERY in embedSingleText", async () => {
    const recordedCalls: GeminiEmbedContentParams[] = [];

    const client: GeminiClientLike = {
      models: {
        embedContent: vi.fn(async (params: GeminiEmbedContentParams) => {
          recordedCalls.push(params);
          return {
            embeddings: params.contents.map((_, idx) => ({
              values: makeUnnormalizedVector(idx + 3),
            })),
          };
        }),
        generateContent: vi.fn(),
      },
    };

    const batchInputs = Array.from({ length: 55 }, (_, idx) => `doc-${idx}`);
    await embedTexts(batchInputs, {
      taskType: "RETRIEVAL_DOCUMENT",
      batchSize: 120,
      client,
    });

    expect(recordedCalls.map((call) => call.contents.length)).toEqual([50, 5]);

    const single = await embedSingleText("  backend golang jakarta remote  ", {
      taskType: "RETRIEVAL_QUERY",
      client,
    });

    expect(single).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(vectorL2Norm(single)).toBeCloseTo(1.0, 6);
    expect(recordedCalls[2]?.contents).toEqual(["backend golang jakarta remote"]);
    expect(recordedCalls[2]?.config?.taskType).toBe("RETRIEVAL_QUERY");

    await expect(embedSingleText("   ", { taskType: "RETRIEVAL_QUERY", client })).rejects.toThrow(
      /empty/i,
    );
  });

  it("retries 429/503 with exponential backoff and retry-delay hints, while failing fast on 400", async () => {
    const sleepDurations: number[] = [];
    let attempt = 0;

    const flakyResult = await withRetry(
      async () => {
        attempt += 1;
        if (attempt === 1) {
          throw Object.assign(new Error("429 RESOURCE_EXHAUSTED"), {
            status: 429,
            retryAfterMs: 120,
          });
        }
        if (attempt === 2) {
          throw Object.assign(new Error("503 Service Unavailable"), {
            status: 503,
          });
        }
        return "ok";
      },
      {
        maxRetries: 3,
        baseDelayMs: 50,
        maxDelayMs: 500,
        sleepFn: async (ms) => {
          sleepDurations.push(ms);
        },
      },
    );

    expect(flakyResult).toBe("ok");
    expect(attempt).toBe(3);
    expect(sleepDurations).toHaveLength(2);
    expect(sleepDurations[0]).toBeGreaterThanOrEqual(120);

    const fastFailFn = vi.fn(async () => {
      throw Object.assign(new Error("400 INVALID_ARGUMENT"), { status: 400 });
    });

    await expect(
      withRetry(fastFailFn, {
        maxRetries: 3,
        baseDelayMs: 50,
        sleepFn: async () => undefined,
      }),
    ).rejects.toThrow(/400/);
    expect(fastFailFn).toHaveBeenCalledTimes(1);

    expect(isRetryableGeminiError(Object.assign(new Error("401"), { status: 401 }))).toBe(false);
    expect(isRetryableGeminiError(Object.assign(new Error("403"), { status: 403 }))).toBe(false);
    expect(isRetryableGeminiError(Object.assign(new Error("404"), { status: 404 }))).toBe(false);
    expect(isRetryableGeminiError(Object.assign(new Error("reset"), { code: "ECONNRESET" }))).toBe(
      true,
    );
  });

  it("honors long Gemini retryDelay hints (58.8s) up to 65s when maxDelayMs is not explicitly capped", async () => {
    const sleepDurations: number[] = [];
    let attempt = 0;

    const result = await withRetry(
      async () => {
        attempt += 1;
        if (attempt === 1) {
          throw new Error('429 RESOURCE_EXHAUSTED. Please retry in 58.8s. {"retryDelay":"58s"}');
        }
        return "recovered";
      },
      {
        maxRetries: 2,
        sleepFn: async (ms) => {
          sleepDurations.push(ms);
        },
      },
    );

    expect(result).toBe("recovered");
    expect(attempt).toBe(2);
    expect(sleepDurations[0]).toBeGreaterThanOrEqual(58_000);
    expect(sleepDurations[0]).toBeLessThanOrEqual(65_000);
  });

  it("retries 429 inside embedTexts and rejects zero-vector responses from Gemini", async () => {
    vi.useFakeTimers();

    let embedCalls = 0;
    const clientWith429Recovery: GeminiClientLike = {
      models: {
        embedContent: vi.fn(async () => {
          embedCalls += 1;
          if (embedCalls === 1) {
            throw Object.assign(new Error("Too Many Requests"), { status: 429 });
          }
          return {
            embeddings: [{ values: makeUnnormalizedVector(5) }],
          };
        }),
        generateContent: vi.fn(),
      },
    };

    const recoveryPromise = embedTexts(["hello world"], {
      taskType: "RETRIEVAL_DOCUMENT",
      client: clientWith429Recovery,
      maxRetries: 2,
    });
    await vi.runAllTimersAsync();
    const recovered = await recoveryPromise;
    expect(embedCalls).toBe(2);
    expect(vectorL2Norm(recovered[0] ?? [])).toBeCloseTo(1.0, 6);

    const zeroVectorClient: GeminiClientLike = {
      models: {
        embedContent: vi.fn(async () => ({
          embeddings: [{ values: Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0) }],
        })),
        generateContent: vi.fn(),
      },
    };

    await expect(
      embedTexts(["zero test"], {
        taskType: "RETRIEVAL_DOCUMENT",
        client: zeroVectorClient,
      }),
    ).rejects.toThrow(InvalidEmbeddingVectorError);
  });

  it("parses markdown-fenced JSON and validates Zod schema in generateStructuredJson", async () => {
    const schema = z.object({
      overall_score: z.number().int().min(0).max(100),
      skills: z.array(z.string()),
      ready: z.boolean().default(true),
    });

    const generateCalls: GeminiGenerateContentParams[] = [];

    const client: GeminiClientLike = {
      models: {
        embedContent: vi.fn(),
        generateContent: vi.fn(async (params: GeminiGenerateContentParams) => {
          generateCalls.push(params);
          return {
            text: '```json\n{\n  "overall_score": 84,\n  "skills": ["TypeScript", "SQL"]\n}\n```',
          };
        }),
      },
    };

    const parsed = await generateStructuredJson({
      contents: "Review this CV",
      schema,
      systemInstruction: "Return JSON only.",
      temperature: 0.2,
      maxOutputTokens: 1024,
      timeoutMs: 18_000,
      client,
    });

    expect(parsed).toEqual({
      overall_score: 84,
      skills: ["TypeScript", "SQL"],
      ready: true,
    });
    expect(generateCalls[0]).toMatchObject({
      model: GEMINI_FLASH_MODEL,
      contents: "Review this CV",
      config: {
        responseMimeType: "application/json",
        systemInstruction: "Return JSON only.",
        temperature: 0.2,
        maxOutputTokens: 1024,
        httpOptions: { timeout: 18_000 },
      },
    });
  });

  it("throws crisp errors on malformed JSON or Zod schema failure in generateStructuredJson", async () => {
    const schema = z.object({
      score: z.number().min(0).max(100),
    });

    const malformedClient: GeminiClientLike = {
      models: {
        embedContent: vi.fn(),
        generateContent: vi.fn(async () => ({
          text: "{not valid json",
        })),
      },
    };

    await expect(
      generateStructuredJson({
        contents: "test",
        schema,
        client: malformedClient,
      }),
    ).rejects.toThrow(/malformed JSON/i);

    const schemaFailClient: GeminiClientLike = {
      models: {
        embedContent: vi.fn(),
        generateContent: vi.fn(async () => ({
          text: '{"score": 150}',
        })),
      },
    };

    await expect(
      generateStructuredJson({
        contents: "test",
        schema,
        client: schemaFailClient,
      }),
    ).rejects.toThrow(z.ZodError);
  });

  it("paces concurrent calls with createTokenPacer without stalling on failure", async () => {
    const sleepCalls: number[] = [];
    const pacer = createTokenPacer(50, async (ms) => {
      sleepCalls.push(ms);
    });

    const first = pacer.schedule(async () => "first");
    const second = pacer
      .schedule(async () => {
        throw new Error("boom");
      })
      .catch((err: Error) => err.message);
    const third = pacer.schedule(async () => "third");

    const results = await Promise.all([first, second, third]);
    expect(results).toEqual(["first", "boom", "third"]);
    expect(sleepCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("resolves comma-separated Gemini keys and fails over across keys on 429/403", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_FLASH_MODEL;

    expect(getGeminiFlashModel()).toBe("gemini-3.5-flash-lite");
    process.env.GEMINI_FLASH_MODEL = "gemini-3-flash-preview";
    expect(getGeminiFlashModel()).toBe("gemini-3-flash-preview");

    process.env.GEMINI_API_KEY = " key-a , key-b\nkey-a ";
    process.env.GEMINI_API_KEYS = "key-c,key-b";
    expect(resolveGeminiApiKeys()).toEqual(["key-a", "key-b", "key-c"]);

    const attemptedKeys: string[] = [];
    const schema = z.object({ ok: z.boolean() });
    const parsed = await generateStructuredJson({
      contents: "Ping",
      schema,
      apiKey: "key-1,key-2,key-3",
      createClient: (key) => ({
        models: {
          embedContent: vi.fn(),
          generateContent: vi.fn(async () => {
            attemptedKeys.push(key);
            if (attemptedKeys.length === 1) {
              throw Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 });
            }
            if (attemptedKeys.length === 2) {
              throw Object.assign(new Error("403 PERMISSION_DENIED"), { status: 403 });
            }
            return { text: '{"ok": true}' };
          }),
        },
      }),
    });

    expect(parsed).toEqual({ ok: true });
    expect(attemptedKeys).toHaveLength(3);
    expect(new Set(attemptedKeys).size).toBe(3);

    const embedKeys: string[] = [];
    const vectors = await embedTexts(["Software Engineer Jakarta"], {
      taskType: "RETRIEVAL_QUERY",
      apiKey: "emb-1,emb-2",
      createClient: (key) => ({
        models: {
          embedContent: vi.fn(async () => {
            embedKeys.push(key);
            if (embedKeys.length === 1) {
              throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
            }
            return { embeddings: [{ values: makeUnnormalizedVector(1) }] };
          }),
          generateContent: vi.fn(),
        },
      }),
    });

    expect(embedKeys).toHaveLength(2);
    expect(new Set(embedKeys).size).toBe(2);
    expect(vectorL2Norm(vectors[0] ?? [])).toBeCloseTo(1.0, 6);
  });

  it("does NOT fail over across keys on TimeoutError or AbortError", async () => {
    expect(
      isTimeoutOrAbortError(Object.assign(new Error("timed out"), { name: "TimeoutError" })),
    ).toBe(true);
    expect(isTimeoutOrAbortError(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(
      true,
    );
    expect(
      isTimeoutOrAbortError(Object.assign(new Error("socket timeout"), { code: "ETIMEDOUT" })),
    ).toBe(true);
    expect(isTimeoutOrAbortError(Object.assign(new Error("429"), { status: 429 }))).toBe(false);

    const attemptedKeysOnTimeout: string[] = [];
    await expect(
      executeWithGeminiClient(
        {
          apiKey: "tkey-1,tkey-2,tkey-3,tkey-4",
          createClient: (key) => ({
            models: {
              embedContent: vi.fn(),
              generateContent: vi.fn(async () => {
                attemptedKeysOnTimeout.push(key);
                throw Object.assign(new Error("Request timed out"), { name: "TimeoutError" });
              }),
            },
          }),
        },
        (client) =>
          client.models.generateContent({
            model: GEMINI_FLASH_MODEL,
            contents: "Ping",
          }),
      ),
    ).rejects.toThrow(/timed out/i);

    expect(attemptedKeysOnTimeout).toHaveLength(1);

    const attemptedKeysOnAbort: string[] = [];
    await expect(
      executeWithGeminiClient(
        {
          apiKey: "akey-1,akey-2,akey-3",
          createClient: (key) => ({
            models: {
              embedContent: vi.fn(),
              generateContent: vi.fn(async () => {
                attemptedKeysOnAbort.push(key);
                throw Object.assign(new Error("Aborted"), { name: "AbortError" });
              }),
            },
          }),
        },
        (client) =>
          client.models.generateContent({
            model: GEMINI_FLASH_MODEL,
            contents: "Ping",
          }),
      ),
    ).rejects.toThrow(/Aborted/i);

    expect(attemptedKeysOnAbort).toHaveLength(1);
  });

  it("enforces maxKeyFailovers default (3) and explicit maxKeyFailovers limit", async () => {
    const defaultAttempted: string[] = [];
    await expect(
      executeWithGeminiClient(
        {
          apiKey: "m1,m2,m3,m4,m5",
          maxRetries: 0,
          createClient: (key) => ({
            models: {
              embedContent: vi.fn(),
              generateContent: vi.fn(async () => {
                defaultAttempted.push(key);
                throw Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 });
              }),
            },
          }),
        },
        (client) =>
          client.models.generateContent({
            model: GEMINI_FLASH_MODEL,
            contents: "Ping",
          }),
      ),
    ).rejects.toThrow(/429/);

    expect(defaultAttempted).toHaveLength(3);

    const boundedAttempted: string[] = [];
    await expect(
      executeWithGeminiClient(
        {
          apiKey: "b1,b2,b3,b4,b5",
          maxRetries: 0,
          maxKeyFailovers: 2,
          createClient: (key) => ({
            models: {
              embedContent: vi.fn(),
              generateContent: vi.fn(async () => {
                boundedAttempted.push(key);
                throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
              }),
            },
          }),
        },
        (client) =>
          client.models.generateContent({
            model: GEMINI_FLASH_MODEL,
            contents: "Ping",
          }),
      ),
    ).rejects.toThrow(/503/);

    expect(boundedAttempted).toHaveLength(2);
  });

  it("cools down 401/403 invalid keys on subsequent calls and falls back to full pool if all cooled down", async () => {
    expect(isAuthKeyError(Object.assign(new Error("unauthorized"), { status: 401 }))).toBe(true);
    expect(isAuthKeyError(Object.assign(new Error("forbidden"), { status: 403 }))).toBe(true);
    expect(isAuthKeyError(new Error("API_KEY_INVALID"))).toBe(true);
    expect(isAuthKeyError(Object.assign(new Error("rate limit"), { status: 429 }))).toBe(false);

    resetGeminiKeyCooldownsForTests();
    const firstCallKeys: string[] = [];
    const schema = z.object({ ok: z.boolean() });

    const res1 = await generateStructuredJson({
      contents: "Ping",
      schema,
      apiKey: "cool-bad-1,cool-good-2,cool-good-3",
      createClient: (key) => ({
        models: {
          embedContent: vi.fn(),
          generateContent: vi.fn(async () => {
            firstCallKeys.push(key);
            if (key === "cool-bad-1") {
              throw Object.assign(new Error("403 PERMISSION_DENIED"), { status: 403 });
            }
            return { text: '{"ok": true}' };
          }),
        },
      }),
    });

    expect(res1).toEqual({ ok: true });
    expect(firstCallKeys).toEqual(["cool-bad-1", "cool-good-2"]);

    // Subsequent calls must skip cool-bad-1 while it is in cooldown
    const secondCallKeys: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await generateStructuredJson({
        contents: "Ping",
        schema,
        apiKey: "cool-bad-1,cool-good-2,cool-good-3",
        createClient: (key) => ({
          models: {
            embedContent: vi.fn(),
            generateContent: vi.fn(async () => {
              secondCallKeys.push(key);
              return { text: '{"ok": true}' };
            }),
          },
        }),
      });
    }
    expect(secondCallKeys).not.toContain("cool-bad-1");
    expect(secondCallKeys.length).toBe(4);

    // If ALL keys get cooled down, fallback to full pool instead of hard failing
    resetGeminiKeyCooldownsForTests();
    await expect(
      executeWithGeminiClient(
        {
          apiKey: "all-bad-1,all-bad-2",
          maxRetries: 0,
          createClient: (key) => ({
            models: {
              embedContent: vi.fn(),
              generateContent: vi.fn(async () => {
                throw Object.assign(new Error(`401 UNAUTHENTICATED for ${key}`), { status: 401 });
              }),
            },
          }),
        },
        (client) =>
          client.models.generateContent({
            model: GEMINI_FLASH_MODEL,
            contents: "Ping",
          }),
      ),
    ).rejects.toThrow(/401/);

    const fallbackPoolKeys: string[] = [];
    const recovered = await generateStructuredJson({
      contents: "Ping",
      schema,
      apiKey: "all-bad-1,all-bad-2",
      createClient: (key) => ({
        models: {
          embedContent: vi.fn(),
          generateContent: vi.fn(async () => {
            fallbackPoolKeys.push(key);
            return { text: '{"ok": true}' };
          }),
        },
      }),
    });
    expect(recovered).toEqual({ ok: true });
    expect(fallbackPoolKeys).toHaveLength(1);
  });

  it("redacts API keys, Bearer tokens, headers, and DB URLs in sanitizeErrorMessage and generateStructuredJson errors", async () => {
    const fakeKey1 = ["AIza", "SyDummy", "SecretKey", "1234567890"].join("");
    const fakeKey2 = ["AIza", "SyAnother", "SecretKey", "987654321"].join("");
    const fakeJwt = ["eyJhbGciOiJIUzI1NiJ9", "payload", "sig"].join(".");
    const fakeDbUrl = [
      "postgres://",
      "app:supersecret",
      "@db.internal:5432/lamarin?sslmode=require",
    ].join("");
    const raw = `Failed calling https://generativelanguage.googleapis.com/v1?key=${fakeKey1} with Bearer ${fakeJwt} x-goog-api-key: ${fakeKey2} and ${fakeDbUrl}`;

    const sanitized = sanitizeErrorMessage(new Error(raw));
    expect(sanitized).not.toContain(fakeKey1);
    expect(sanitized).not.toContain(fakeJwt);
    expect(sanitized).not.toContain(fakeKey2);
    expect(sanitized).not.toContain("supersecret@db.internal");
    expect(sanitized).toContain("[REDACTED]");

    const fakeKey3 = ["AIza", "SyLeakyKey", "12345678901234"].join("");
    const fakeBearer = ["tok", "secret", "123"].join("_");
    const fakePgUrl = ["postgresql://", "user:pass", "@localhost:5432/db"].join("");

    const schema = z.object({ ok: z.boolean() });
    const leakyJsonClient: GeminiClientLike = {
      models: {
        embedContent: vi.fn(),
        generateContent: vi.fn(async () => {
          throw new Error(
            `Upstream failure at ${fakePgUrl} with Bearer ${fakeBearer} and ?key=${fakeKey3}`,
          );
        }),
      },
    };

    await expect(
      generateStructuredJson({
        contents: "test",
        schema,
        client: leakyJsonClient,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return (
        !msg.includes("user:pass@localhost") && !msg.includes(fakeBearer) && !msg.includes(fakeKey3)
      );
    });
  });

  it("does not sleep-retry daily quota 429 errors on the same key while failing over immediately to other keys", async () => {
    resetGeminiKeyCooldownsForTests();

    const dailyQuotaFn = vi.fn(async () => {
      throw Object.assign(
        new Error(
          '429 RESOURCE_EXHAUSTED: Embed content requests per day limit exceeded. Please retry in 14h51m. {"retryDelay":"53508s"}',
        ),
        { status: 429 },
      );
    });

    await expect(
      withRetry(dailyQuotaFn, {
        maxRetries: 3,
        sleepFn: async () => {
          throw new Error("Should not sleep on daily quota exhaustion");
        },
      }),
    ).rejects.toThrow(/per day/);
    expect(dailyQuotaFn).toHaveBeenCalledTimes(1);

    const triedKeys: string[] = [];
    const vecs = await embedTexts(["software engineer"], {
      taskType: "RETRIEVAL_DOCUMENT",
      apiKey: "daily-exhausted-key,healthy-key",
      maxKeyFailovers: 2,
      maxRetries: 2,
      createClient: (key) => ({
        models: {
          embedContent: vi.fn(async () => {
            triedKeys.push(key);
            if (triedKeys.length === 1) {
              throw Object.assign(
                new Error(
                  "429 RESOURCE_EXHAUSTED: embed_content_free_tier_requests per day exceeded",
                ),
                { status: 429 },
              );
            }
            return { embeddings: [{ values: makeUnnormalizedVector(9) }] };
          }),
          generateContent: vi.fn(),
        },
      }),
    });

    expect(triedKeys).toHaveLength(2);
    expect(vecs).toHaveLength(1);
    expect(vectorL2Norm(vecs[0] ?? [])).toBeCloseTo(1.0, 6);

    // Subsequent calls must skip the daily-quota-exhausted key while it is in cooldown
    const nextTriedKeys: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      await embedTexts(["backend developer"], {
        taskType: "RETRIEVAL_DOCUMENT",
        apiKey: "daily-exhausted-key,healthy-key",
        createClient: (key) => ({
          models: {
            embedContent: vi.fn(async () => {
              nextTriedKeys.push(key);
              return { embeddings: [{ values: makeUnnormalizedVector(9) }] };
            }),
            generateContent: vi.fn(),
          },
        }),
      });
    }
    expect(nextTriedKeys).toEqual(["healthy-key", "healthy-key", "healthy-key"]);

    // New Google AI Studio AQ.* keys must also be redacted
    const fakeAqKey = ["AQ.", "Ab8RN6DummySecretKeyValue1234567890abcdef"].join("");
    expect(sanitizeErrorMessage(new Error(`Request failed with ${fakeAqKey}`))).not.toContain(
      fakeAqKey,
    );
  });

  it("emits sha8-only key telemetry events on failover/success and returns safe pool fingerprints", async () => {
    resetGeminiKeyCooldownsForTests();
    const events: GeminiKeyEventPayload[] = [];
    setGeminiKeyEventReporter(async (ev) => {
      events.push(ev);
    });

    const key1 = "secret-key-alpha-1";
    const key2 = "secret-key-beta-2";
    process.env.GEMINI_API_KEY = `${key1},${key2}`;
    const fingerprints = getGeminiKeyPoolFingerprints();
    expect(fingerprints).toHaveLength(2);
    for (const fp of fingerprints) {
      expect(fp).toMatch(/^[0-9a-f]{8}$/);
      expect(fp).not.toContain("secret");
    }

    let attempt = 0;
    await embedTexts(["software engineer"], {
      taskType: "RETRIEVAL_QUERY",
      maxKeyFailovers: 2,
      maxRetries: 0,
      createClient: () => ({
        models: {
          embedContent: vi.fn(async () => {
            attempt += 1;
            if (attempt === 1) {
              throw Object.assign(
                new Error("429 RESOURCE_EXHAUSTED: free_tier_requests per day exceeded"),
                { status: 429 },
              );
            }
            return { embeddings: [{ values: makeUnnormalizedVector(5) }] };
          }),
          generateContent: vi.fn(),
        },
      }),
    });

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      keySha8: fingerprints[0],
      eventType: "429_daily",
      model: GEMINI_EMBEDDING_MODEL,
      operation: "embed",
      httpStatus: 429,
      errorMessage: "429 RESOURCE_EXHAUSTED: free_tier_requests per day exceeded",
    });
    expect(events[1]).toMatchObject({
      keySha8: fingerprints[1],
      eventType: "ok",
      model: GEMINI_EMBEDDING_MODEL,
      operation: "embed",
      httpStatus: 200,
    });
    expect(events[1]?.errorMessage).toBeUndefined();

    // Broken reporter must never break Gemini execution
    setGeminiKeyEventReporter(async () => {
      throw new Error("telemetry insert failed");
    });
    const vecs = await embedTexts(["data analyst"], {
      taskType: "RETRIEVAL_QUERY",
      apiKey: "resilient-key",
      createClient: () => ({
        models: {
          embedContent: vi.fn(async () => ({
            embeddings: [{ values: makeUnnormalizedVector(2) }],
          })),
          generateContent: vi.fn(),
        },
      }),
    });
    expect(vecs).toHaveLength(1);
  });

  it("extractSafeErrorDetails redacts credentials while keeping httpStatus, errorCode, and causeMessage", () => {
    const inner = Object.assign(new Error("503 UNAVAILABLE for ?key=AIzaFakeSecretKey1234567890"), {
      status: 503,
      code: "UNAVAILABLE",
    });
    const outer = new Error("Upstream Gemini call failed with Bearer secret-jwt-token", {
      cause: inner,
    });

    const details = extractSafeErrorDetails(outer);
    expect(details.errorMessage).toBe("Upstream Gemini call failed with Bearer [REDACTED]");
    expect(details.errorName).toBe("Error");
    expect(details.httpStatus).toBe(503);
    expect(details.errorCode).toBe("UNAVAILABLE");
    expect(details.causeMessage).toBe("503 UNAVAILABLE for ?key=[REDACTED]");
  });
});
