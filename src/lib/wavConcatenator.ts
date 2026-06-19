function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

interface WavInfo {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  pcmOffset: number;
}

// Walks RIFF subchunks to locate "fmt " (audio format) and "data" (PCM start).
// Tolerates non-canonical 44-byte headers (extra LIST/INFO/bext chunks, fmt
// extensions, etc.) instead of silently corrupting.
function parseWav(buf: ArrayBuffer): WavInfo {
  if (buf.byteLength < 44) {
    throw new Error("WAV too small to contain a header");
  }
  const view = new DataView(buf);
  if (readFourCC(view, 0) !== "RIFF" || readFourCC(view, 8) !== "WAVE") {
    throw new Error("Not a RIFF/WAVE file");
  }

  let fmtOffset = -1;
  let pcmOffset = -1;
  let offset = 12;
  while (offset + 8 <= buf.byteLength) {
    const id = readFourCC(view, offset);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt ") fmtOffset = offset + 8;
    if (id === "data") {
      pcmOffset = offset + 8;
      break;
    }
    // Chunk sizes are padded to an even byte boundary
    offset += 8 + size + (size & 1);
  }
  if (fmtOffset === -1) throw new Error('WAV missing "fmt " chunk');
  if (pcmOffset === -1) throw new Error('WAV missing "data" chunk');

  return {
    channels: view.getUint16(fmtOffset + 2, true),
    sampleRate: view.getUint32(fmtOffset + 4, true),
    bitsPerSample: view.getUint16(fmtOffset + 14, true),
    pcmOffset,
  };
}

// Zero-filled PCM = silence for signed PCM, which is what Kokoro emits (16-bit).
function makeSilence(info: WavInfo, ms: number): Uint8Array {
  const blockAlign = info.channels * (info.bitsPerSample / 8);
  const sampleCount = Math.round((ms / 1000) * info.sampleRate);
  return new Uint8Array(sampleCount * blockAlign);
}

export async function concatenateWavBlobs(
  blobs: Blob[],
  silenceMs = 0,
): Promise<Blob> {
  if (blobs.length === 1) return blobs[0];

  const arrayBuffers = await Promise.all(blobs.map((b) => b.arrayBuffer()));

  const parsed = arrayBuffers.map(parseWav);
  const pcmChunks = arrayBuffers.map((ab, i) => new Uint8Array(ab, parsed[i].pcmOffset));

  const silence = silenceMs > 0 ? makeSilence(parsed[0], silenceMs) : null;
  const silenceTotalBytes = silence ? silence.byteLength * (blobs.length - 1) : 0;
  const totalPcmLength =
    pcmChunks.reduce((sum, c) => sum + c.byteLength, 0) + silenceTotalBytes;

  // Clone the first file's header (everything up to and including the "data"
  // marker + size) and patch the RIFF and data size fields.
  const headerSize = parsed[0].pcmOffset;
  const header = new Uint8Array(arrayBuffers[0].slice(0, headerSize));
  const view = new DataView(header.buffer);
  view.setUint32(4, headerSize - 8 + totalPcmLength, true); // RIFF chunk size
  view.setUint32(headerSize - 4, totalPcmLength, true);     // data chunk size

  const interleaved = silence
    ? pcmChunks.flatMap((c, i) => (i < pcmChunks.length - 1 ? [c, silence] : [c]))
    : pcmChunks;

  // Cast: the `new Uint8Array(ab, byteOffset)` overload returns
  // Uint8Array<ArrayBufferLike>, but ab is a real ArrayBuffer at runtime.
  return new Blob([header, ...interleaved] as BlobPart[], { type: "audio/wav" });
}
