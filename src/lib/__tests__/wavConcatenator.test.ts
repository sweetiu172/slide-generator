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

  it("rejects a non-RIFF blob", async () => {
    const bogus = new Blob([new Uint8Array(50)], { type: "audio/wav" });
    const valid = makeWavBlob([1, 2]);
    await expect(concatenateWavBlobs([bogus, valid])).rejects.toThrow(/RIFF/);
  });

  it("rejects a blob too small to contain a WAV header", async () => {
    const tiny = new Blob([new Uint8Array(10)], { type: "audio/wav" });
    const valid = makeWavBlob([1, 2]);
    await expect(concatenateWavBlobs([tiny, valid])).rejects.toThrow();
  });

  it("inserts the requested silence between two blobs", async () => {
    const a = makeWavBlob([10, 20, 30, 40]); // 4 bytes PCM
    const b = makeWavBlob([50, 60, 70, 80]); // 4 bytes PCM
    // 24kHz mono 16-bit → 48 bytes/ms, 100ms → 4800 bytes of silence
    const result = await concatenateWavBlobs([a, b], 100);
    expect(result.size).toBe(44 + 4 + 4800 + 4);
    const view = await readBlob(result);
    // First chunk's PCM
    expect(view.getUint8(44)).toBe(10);
    expect(view.getUint8(47)).toBe(40);
    // Silence is zero-filled
    expect(view.getUint8(48)).toBe(0);
    expect(view.getUint8(48 + 4799)).toBe(0);
    // Second chunk's PCM picks up after the silence
    expect(view.getUint8(48 + 4800)).toBe(50);
    expect(view.getUint8(48 + 4800 + 3)).toBe(80);
    // data chunk size patched to include silence
    expect(view.getUint32(40, true)).toBe(4 + 4800 + 4);
  });

  it("inserts N-1 silence gaps for N blobs", async () => {
    const a = makeWavBlob([1, 2]);
    const b = makeWavBlob([3, 4]);
    const c = makeWavBlob([5, 6]);
    // 100ms = 4800 bytes silence; expect 2 gaps for 3 blobs
    const result = await concatenateWavBlobs([a, b, c], 100);
    expect(result.size).toBe(44 + 2 + 4800 + 2 + 4800 + 2);
  });

  it("does not add silence when silenceMs is 0 (default)", async () => {
    const a = makeWavBlob([1, 2]);
    const b = makeWavBlob([3, 4]);
    const result = await concatenateWavBlobs([a, b]);
    expect(result.size).toBe(44 + 2 + 2);
  });

  it("does not insert silence for a single blob even with silenceMs > 0", async () => {
    const a = makeWavBlob([1, 2]);
    const result = await concatenateWavBlobs([a], 300);
    expect(result).toBe(a);
  });

  it("handles WAVs with extra subchunks before the data chunk", async () => {
    // Build a WAV with a LIST/INFO chunk wedged between fmt and data, so the
    // PCM data does NOT start at the canonical offset 44.
    function makeWavWithListChunk(pcmBytes: number[]): Blob {
      const listPayload = 8; // 4 bytes "INFO" + 4 bytes padding
      const listChunkSize = 8 + listPayload;
      const total = 36 + listChunkSize + 8 + pcmBytes.length;
      const buf = new ArrayBuffer(total);
      const view = new DataView(buf);
      const str = (off: number, s: string) =>
        [...s].forEach((c, i) => view.setUint8(off + i, c.charCodeAt(0)));
      str(0, "RIFF");
      view.setUint32(4, total - 8, true);
      str(8, "WAVE");
      str(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, 24000, true);
      view.setUint32(28, 48000, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      str(36, "LIST");
      view.setUint32(40, listPayload, true);
      str(44, "INFO");
      // 4 bytes padding at 48–51
      str(52, "data");
      view.setUint32(56, pcmBytes.length, true);
      pcmBytes.forEach((b, i) => view.setUint8(60 + i, b));
      return new Blob([buf], { type: "audio/wav" });
    }

    const a = makeWavWithListChunk([10, 20, 30, 40]);
    const b = makeWavBlob([50, 60]);
    const result = await concatenateWavBlobs([a, b]);
    const view = await readBlob(result);
    // First blob's header is preserved, so PCM starts at offset 60
    expect(view.getUint8(60)).toBe(10);
    expect(view.getUint8(63)).toBe(40);
    expect(view.getUint8(64)).toBe(50);
    expect(view.getUint8(65)).toBe(60);
    // data chunk size patched (located at headerSize - 4 = 56)
    expect(view.getUint32(56, true)).toBe(6);
  });
});
