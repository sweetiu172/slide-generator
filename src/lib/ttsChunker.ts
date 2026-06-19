const MAX_CHARS_PER_CHUNK = 1000;

export function splitIntoTTSChunks(text: string, maxChars = MAX_CHARS_PER_CHUNK): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const chunks: string[] = [];
  const paragraphs = trimmed.split(/\n\n+/).filter((p) => p.trim());
  let current = "";

  function flush() {
    if (current) {
      chunks.push(current);
      current = "";
    }
  }

  for (const paragraph of paragraphs) {
    const p = paragraph.trim();

    if (p.length > maxChars) {
      flush();
      const sentences = p.split(/(?<=[.!?])\s+/);
      for (const sentence of sentences) {
        if (!sentence.trim()) continue;
        if (current.length + sentence.length + 1 > maxChars && current) {
          flush();
        }
        current = current ? current + " " + sentence : sentence;
      }
    } else if (current.length + p.length + 2 > maxChars && current) {
      flush();
      current = p;
    } else {
      current = current ? current + "\n\n" + p : p;
    }
  }

  flush();
  return chunks;
}
