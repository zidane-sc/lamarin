import { EMBEDDING_DIMENSIONS } from "@lamarin/db";

export const MIN_L2_NORM = 1e-12;

export class InvalidEmbeddingVectorError extends Error {
  readonly code = "INVALID_EMBEDDING_VECTOR" as const;

  constructor(message: string) {
    super(message);
    this.name = "InvalidEmbeddingVectorError";
    Object.setPrototypeOf(this, InvalidEmbeddingVectorError.prototype);
  }
}

function assertFiniteVector(values: readonly number[], label = "Embedding vector"): void {
  if (!Array.isArray(values)) {
    throw new InvalidEmbeddingVectorError(`${label} must be an array of numbers`);
  }

  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new InvalidEmbeddingVectorError(
        `${label} contains non-finite value at index ${i}: ${String(value)}`,
      );
    }
  }
}

export function vectorL2Norm(values: readonly number[]): number {
  assertFiniteVector(values);

  if (values.length === 0) {
    return 0;
  }

  let maxAbs = 0;
  for (let i = 0; i < values.length; i++) {
    const absValue = Math.abs(values[i] ?? 0);
    if (absValue > maxAbs) {
      maxAbs = absValue;
    }
  }

  if (maxAbs === 0) {
    return 0;
  }

  let scaledSumSquares = 0;
  for (let i = 0; i < values.length; i++) {
    const scaled = (values[i] ?? 0) / maxAbs;
    scaledSumSquares += scaled * scaled;
  }

  const norm = maxAbs * Math.sqrt(scaledSumSquares);
  if (!Number.isFinite(norm)) {
    throw new InvalidEmbeddingVectorError("Embedding vector L2 norm overflowed finite bounds");
  }

  return norm;
}

export function normalizeEmbeddingVector(
  values: readonly number[],
  expectedDimensions: number = EMBEDDING_DIMENSIONS,
): number[] {
  if (!Number.isInteger(expectedDimensions) || expectedDimensions <= 0) {
    throw new InvalidEmbeddingVectorError(
      `Expected dimensions must be a positive integer, got ${expectedDimensions}`,
    );
  }

  assertFiniteVector(values);

  if (values.length !== expectedDimensions) {
    throw new InvalidEmbeddingVectorError(
      `Invalid embedding vector dimensions: expected ${expectedDimensions}, got ${values.length}`,
    );
  }

  const norm = vectorL2Norm(values);
  if (!Number.isFinite(norm) || norm <= MIN_L2_NORM) {
    throw new InvalidEmbeddingVectorError("Cannot normalize zero or near-zero embedding vector");
  }

  const normalized = new Array<number>(expectedDimensions);
  for (let i = 0; i < expectedDimensions; i++) {
    const scaled = (values[i] ?? 0) / norm;
    if (!Number.isFinite(scaled)) {
      throw new InvalidEmbeddingVectorError(
        `Normalized embedding produced non-finite value at index ${i}`,
      );
    }
    normalized[i] = scaled;
  }

  return normalized;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  assertFiniteVector(a, "Vector a");
  assertFiniteVector(b, "Vector b");

  if (a.length === 0 || b.length === 0) {
    throw new InvalidEmbeddingVectorError("Cannot compute cosine similarity for empty vectors");
  }

  if (a.length !== b.length) {
    throw new InvalidEmbeddingVectorError(`Vector dimension mismatch: ${a.length} vs ${b.length}`);
  }

  const normA = vectorL2Norm(a);
  const normB = vectorL2Norm(b);

  if (normA <= MIN_L2_NORM || normB <= MIN_L2_NORM) {
    throw new InvalidEmbeddingVectorError(
      "Cannot compute cosine similarity for zero or near-zero vector",
    );
  }

  let normalizedDot = 0;
  for (let i = 0; i < a.length; i++) {
    normalizedDot += ((a[i] ?? 0) / normA) * ((b[i] ?? 0) / normB);
  }

  if (!Number.isFinite(normalizedDot)) {
    throw new InvalidEmbeddingVectorError(
      "Cosine similarity calculation produced non-finite value",
    );
  }

  return Math.max(-1, Math.min(1, normalizedDot));
}
