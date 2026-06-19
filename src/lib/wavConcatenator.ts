function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

// Returns the byte offset where PCM data begins (just past the "data" id +
// size fields). Walks subchunks so we tolerate non-44-byte headers (extra
// LIST/INFO/bext chunks, fmt extensions, etc.) instead of silently corrupting.
function findPcmOffset(buf: ArrayBuffer): number {
  if (buf.byteLength < 44) {
    throw new Error("WAV too small to contain a header");
  }
  const view = new DataView(buf);
  if (readFourCC(view, 0) !== "RIFF" || readFourCC(view, 8) !== "WAVE") {
    throw new Error("Not a RIFF/WAVE file");
  }

  let offset = 12;
  while (offset + 8 <= buf.byteLength) {
    const id = readFourCC(view, offset);
    const size = view.getUint32(offset + 4, true);
    if (id === "data") return offset + 8;
    // Chunk sizes are padded to an even byte boundary
    offset += 8 + size + (size & 1);
  }
  throw new Error('WAV missing "data" chunk');
}

export async function concatenateWavBlobs(blobs: Blob[]): Promise<Blob> {
  if (blobs.length === 1) return blobs[0];

  const arrayBuffers = await Promise.all(blobs.map((b) => b.arrayBuffer()));

  const pcmOffsets = arrayBuffers.map(findPcmOffset);
  const pcmChunks = arrayBuffers.map((ab, i) => new Uint8Array(ab, pcmOffsets[i]));
  const totalPcmLength = pcmChunks.reduce((sum, c) => sum + c.byteLength, 0);

  // Clone the first file's header (everything up to and including the "data"
  // marker + size) and patch the RIFF and data size fields.
  const headerSize = pcmOffsets[0];
  const header = new Uint8Array(arrayBuffers[0].slice(0, headerSize));
  const view = new DataView(header.buffer);
  view.setUint32(4, headerSize - 8 + totalPcmLength, true); // RIFF chunk size
  view.setUint32(headerSize - 4, totalPcmLength, true);     // data chunk size

  return new Blob([header, ...pcmChunks], { type: "audio/wav" });
}
