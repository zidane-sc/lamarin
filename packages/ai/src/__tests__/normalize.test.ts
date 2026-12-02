import { EMBEDDING_DIMENSIONS } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import {
  cosineSimilarity,
  InvalidEmbeddingVectorError,
  normalizeEmbeddingVector,
  vectorL2Norm,
} from "../embedding/normalize";

function createUniformVector(length: number, value: number): number[] {
  return Array.from({ length }, () => value);
}

describe("embedding vector normalization", () => {
  it("normalizes a 768-dimensional vector to unit L2 norm without mutating input", () => {
    const raw = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i % 5) + 1);
    const snapshot = [...raw];

    const normalized = normalizeEmbeddingVector(raw);

    expect(normalized).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(raw).toEqual(snapshot);
    expect(normalized).not.toBe(raw);
    expect(vectorL2Norm(normalized)).toBeCloseTo(1.0, 6);
    expect(cosineSimilarity(raw, normalized)).toBeCloseTo(1.0, 6);
  });

  it("supports custom expectedDimensions when explicitly passed", () => {
    const normalized = normalizeEmbeddingVector([3, 4], 2);

    expect(normalized[0]).toBeCloseTo(0.6, 8);
    expect(normalized[1]).toBeCloseTo(0.8, 8);
    expect(vectorL2Norm(normalized)).toBeCloseTo(1.0, 8);
  });

  it("throws InvalidEmbeddingVectorError on wrong dimension lengths (767, 3072, 0)", () => {
    expect(() => normalizeEmbeddingVector(createUniformVector(767, 1))).toThrow(
      InvalidEmbeddingVectorError,
    );
    expect(() => normalizeEmbeddingVector(createUniformVector(3072, 1))).toThrow(
      InvalidEmbeddingVectorError,
    );
    expect(() => normalizeEmbeddingVector([])).toThrow(InvalidEmbeddingVectorError);
  });

  it("throws InvalidEmbeddingVectorError on NaN, Infinity, and -Infinity", () => {
    const withNaN = createUniformVector(EMBEDDING_DIMENSIONS, 1);
    withNaN[10] = Number.NaN;
    expect(() => normalizeEmbeddingVector(withNaN)).toThrow(InvalidEmbeddingVectorError);

    const withInfinity = createUniformVector(EMBEDDING_DIMENSIONS, 1);
    withInfinity[25] = Number.POSITIVE_INFINITY;
    expect(() => normalizeEmbeddingVector(withInfinity)).toThrow(InvalidEmbeddingVectorError);

    const withNegInfinity = createUniformVector(EMBEDDING_DIMENSIONS, 1);
    withNegInfinity[42] = Number.NEGATIVE_INFINITY;
    expect(() => vectorL2Norm(withNegInfinity)).toThrow(InvalidEmbeddingVectorError);
  });

  it("throws InvalidEmbeddingVectorError on zero-vector and near-zero vector", () => {
    const zeroVector = createUniformVector(EMBEDDING_DIMENSIONS, 0);
    expect(() => normalizeEmbeddingVector(zeroVector)).toThrow(InvalidEmbeddingVectorError);

    const nearZeroVector = createUniformVector(EMBEDDING_DIMENSIONS, 1e-16);
    expect(() => normalizeEmbeddingVector(nearZeroVector)).toThrow(InvalidEmbeddingVectorError);
  });

  it("computes cosineSimilarity accurately and rejects mismatched or zero vectors", () => {
    const a = normalizeEmbeddingVector([3, 4, 0], 3);
    const b = [6, 8, 0];
    const orthogonal = [0, 0, 5];
    const opposite = [-3, -4, 0];

    expect(cosineSimilarity(a, b)).toBeCloseTo(1.0, 8);
    expect(cosineSimilarity(a, orthogonal)).toBeCloseTo(0.0, 8);
    expect(cosineSimilarity(a, opposite)).toBeCloseTo(-1.0, 8);

    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(InvalidEmbeddingVectorError);
    expect(() => cosineSimilarity([0, 0, 0], [1, 2, 3])).toThrow(InvalidEmbeddingVectorError);
    expect(() => cosineSimilarity([], [])).toThrow(InvalidEmbeddingVectorError);
  });
});
