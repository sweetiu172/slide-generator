// Standard RIFF WAV header is 44 bytes: 12 RIFF + 24 fmt + 8 data marker
const WAV_HEADER_SIZE = 44;

export async function concatenateWavBlobs(blobs: Blob[]): Promise<Blob> {
  if (blobs.length === 1) return blobs[0];

  const arrayBuffers = await Promise.all(blobs.map((b) => b.arrayBuffer()));

  const pcmChunks = arrayBuffers.map((ab) =>
    new Uint8Array(ab, WAV_HEADER_SIZE)
  );
  const totalPcmLength = pcmChunks.reduce((sum, c) => sum + c.byteLength, 0);

  // Clone the first file's header and patch the two size fields
  const header = new Uint8Array(arrayBuffers[0].slice(0, WAV_HEADER_SIZE));
  const view = new DataView(header.buffer);
  view.setUint32(4, 36 + totalPcmLength, true);  // RIFF chunk size
  view.setUint32(40, totalPcmLength, true);        // data chunk size

  return new Blob([header, ...pcmChunks], { type: "audio/wav" });
}
