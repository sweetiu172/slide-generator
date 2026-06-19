import { describe, it, expect } from "vitest";
import { concatenateWavBlobs } from "../wavConcatenator";

function makeWavBlob(pcmBytes: number[]): Blob {
  const buf = new ArrayBuffer(44 + pcmBytes.length);
  const view = new DataView(buf);
  const str = (offset: number, s: string) =>
    [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));

  str(0, "RIFF");
  view.setUint32(4, 36 + pcmBytes.length, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);   // PCM
  view.setUint16(22, 1, true);   // mono
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, pcmBytes.length, true);
  pcmBytes.forEach((b, i) => view.setUint8(44 + i, b));

  return new Blob([buf], { type: "audio/wav" });
}

async function readBlob(blob: Blob): Promise<DataView> {
  return new DataView(await blob.arrayBuffer());
}

describe("concatenateWavBlobs", () => {
  it("returns the single blob unchanged", async () => {
    const blob = makeWavBlob([1, 2, 3, 4]);
    const result = await concatenateWavBlobs([blob]);
    expect(result).toBe(blob);
  });

  it("output has correct MIME type", async () => {
    const a = makeWavBlob([1, 2]);
    const b = makeWavBlob([3, 4]);
    const result = await concatenateWavBlobs([a, b]);
    expect(result.type).toBe("audio/wav");
  });

  it("total size is sum of both PCM lengths plus one header", async () => {
    const a = makeWavBlob([1, 2, 3, 4]);   // 4 bytes PCM
    const b = makeWavBlob([5, 6, 7, 8]);   // 4 bytes PCM
    const result = await concatenateWavBlobs([a, b]);
    // 44 header + 4 + 4 = 52
    expect(result.size).toBe(52);
  });

  it("RIFF chunk size field is correct", async () => {
    const a = makeWavBlob([1, 2, 3, 4]);
    const b = makeWavBlob([5, 6]);
    const result = await concatenateWavBlobs([a, b]);
    const view = await readBlob(result);
    // RIFF chunk size = 36 + total PCM (4 + 2 = 6)
    expect(view.getUint32(4, true)).toBe(36 + 6);
  });

  it("data chunk size field is correct", async () => {
    const a = makeWavBlob([1, 2, 3, 4]);
    const b = makeWavBlob([5, 6]);
    const result = await concatenateWavBlobs([a, b]);
    const view = await readBlob(result);
    expect(view.getUint32(40, true)).toBe(6);
  });

  it("PCM from first blob comes before PCM from second blob", async () => {
    const a = makeWavBlob([10, 20, 30]);
    const b = makeWavBlob([40, 50, 60]);
    const result = await concatenateWavBlobs([a, b]);
    const view = await readBlob(result);
    expect(view.getUint8(44)).toBe(10);
    expect(view.getUint8(45)).toBe(20);
    expect(view.getUint8(46)).toBe(30);
    expect(view.getUint8(47)).toBe(40);
    expect(view.getUint8(48)).toBe(50);
    expect(view.getUint8(49)).toBe(60);
  });

  it("header format fields are preserved from first blob", async () => {
    const a = makeWavBlob([1, 2]);
    const b = makeWavBlob([3, 4]);
    const result = await concatenateWavBlobs([a, b]);
    const view = await readBlob(result);
    expect(view.getUint16(20, true)).toBe(1);     // PCM format
    expect(view.getUint16(22, true)).toBe(1);     // mono
    expect(view.getUint32(24, true)).toBe(24000); // sample rate
    expect(view.getUint16(34, true)).toBe(16);    // bits per sample
  });

  it("concatenates three blobs correctly", async () => {
    const a = makeWavBlob([1, 2]);
    const b = makeWavBlob([3, 4]);
    const c = makeWavBlob([5, 6]);
    const result = await concatenateWavBlobs([a, b, c]);
    expect(result.size).toBe(44 + 6);
    const view = await readBlob(result);
    expect(view.getUint32(40, true)).toBe(6);
    expect(view.getUint8(44)).toBe(1);
    expect(view.getUint8(46)).toBe(3);
    expect(view.getUint8(48)).toBe(5);
  });
});
