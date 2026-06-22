import { describe, it, expect } from "vitest";
import { splitIntoTTSChunks } from "../ttsChunker";

describe("splitIntoTTSChunks", () => {
  it("returns empty array for empty string", () => {
    expect(splitIntoTTSChunks("")).toEqual([]);
  });

  it("returns empty array for whitespace-only input", () => {
    expect(splitIntoTTSChunks("   \n\n  ")).toEqual([]);
  });

  it("returns single chunk for text within limit", () => {
    const text = "Hello world. This is a short text.";
    expect(splitIntoTTSChunks(text)).toEqual([text]);
  });

  it("returns single chunk when text is exactly at the default limit", () => {
    // Matches MAX_CHARS_PER_CHUNK in ttsChunker.ts.
    const text = "A".repeat(500);
    expect(splitIntoTTSChunks(text)).toEqual([text]);
  });

  it("splits long single-paragraph text into multiple chunks", () => {
    // 4 sentences of ~300 chars each → 2 chunks
    const sentences = [
      "A".repeat(295) + ".",
      "B".repeat(295) + ".",
      "C".repeat(295) + ".",
      "D".repeat(295) + ".",
    ];
    const text = sentences.join(" ");
    const result = splitIntoTTSChunks(text);
    expect(result.length).toBeGreaterThan(1);
  });

  it("each chunk is at or under maxChars (for normal sentence lengths)", () => {
    const sentences = Array.from({ length: 20 }, (_, i) => `Sentence number ${i} has some reasonable length content here.`);
    const text = sentences.join(" ");
    const result = splitIntoTTSChunks(text, 300);
    for (const chunk of result) {
      expect(chunk.length).toBeLessThanOrEqual(300);
    }
  });

  it("does not split mid-sentence", () => {
    const sentences = Array.from(
      { length: 30 },
      (_, i) => `This is sentence number ${i} with some content.`
    );
    const text = sentences.join(" ");
    const result = splitIntoTTSChunks(text, 300);
    for (const chunk of result) {
      expect(chunk.trim()).toMatch(/[.!?]$/);
    }
  });

  it("splits at paragraph boundaries when possible", () => {
    const para1 = "First paragraph sentence one. First paragraph sentence two.";
    const para2 = "Second paragraph sentence one. Second paragraph sentence two.";
    const text = para1 + "\n\n" + para2;
    // Each paragraph fits in one chunk, so they should be separate
    const result = splitIntoTTSChunks(text, 80);
    expect(result.length).toBeGreaterThan(1);
  });

  it("accumulates short paragraphs into the same chunk", () => {
    const para1 = "Short one.";
    const para2 = "Short two.";
    const para3 = "Short three.";
    const text = [para1, para2, para3].join("\n\n");
    const result = splitIntoTTSChunks(text, 1000);
    expect(result).toHaveLength(1);
    expect(result[0]).toContain("Short one.");
    expect(result[0]).toContain("Short three.");
  });

  it("does not produce empty chunks", () => {
    const text = Array.from({ length: 50 }, (_, i) => `Word ${i}.`).join(" ");
    const result = splitIntoTTSChunks(text, 100);
    for (const chunk of result) {
      expect(chunk.trim().length).toBeGreaterThan(0);
    }
  });

  it("preserves all text content across chunks", () => {
    const sentences = Array.from({ length: 20 }, (_, i) => `Sentence ${i}.`);
    const text = sentences.join(" ");
    const result = splitIntoTTSChunks(text, 100);
    const rejoined = result.join(" ");
    for (const sentence of sentences) {
      expect(rejoined).toContain(sentence);
    }
  });

  it("respects custom maxChars parameter", () => {
    const text = Array.from({ length: 10 }, (_, i) => `Sentence ${i}.`).join(" ");
    const small = splitIntoTTSChunks(text, 50);
    const large = splitIntoTTSChunks(text, 500);
    expect(small.length).toBeGreaterThan(large.length);
  });

  it("hard-splits a single sentence longer than maxChars", () => {
    // A 2000-char "sentence" with no internal punctuation — the pathological
    // case that would otherwise be sent as one oversized request to Kokoro.
    const text = "A".repeat(2000) + ".";
    const result = splitIntoTTSChunks(text, 1000);
    expect(result.length).toBeGreaterThan(1);
    for (const chunk of result) {
      expect(chunk.length).toBeLessThanOrEqual(1000);
    }
  });

  it("hard-splits at word boundaries when possible inside a long sentence", () => {
    const word = "word";
    // Repeated short words, no terminators, longer than maxChars
    const text = Array(400).fill(word).join(" ");
    const result = splitIntoTTSChunks(text, 100);
    for (const chunk of result) {
      expect(chunk.length).toBeLessThanOrEqual(100);
      // Chunks built from word boundaries shouldn't start or end mid-word
      expect(chunk.startsWith(word)).toBe(true);
      expect(chunk.endsWith(word)).toBe(true);
    }
  });

  it("falls back to character splitting for a single word longer than maxChars", () => {
    const text = "X".repeat(2500);
    const result = splitIntoTTSChunks(text, 1000);
    expect(result.length).toBe(3);
    expect(result[0].length).toBe(1000);
    expect(result[1].length).toBe(1000);
    expect(result[2].length).toBe(500);
  });
});
