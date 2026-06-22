// Kept small so each request finishes well inside Cloudflare's ~100s edge
// timeout even on CPU-only Kokoro at slow speeds. Splitting still happens on
// paragraph -> sentence boundaries, so 500-char cuts land at natural pauses;
// the 300ms inter-chunk silence in wavConcatenator smooths the joins.
const MAX_CHARS_PER_CHUNK = 500;

export function splitIntoTTSChunks(text: string, maxChars = MAX_CHARS_PER_CHUNK): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const chunks: string[] = [];
  let current = "";

  function flush() {
    if (current) {
      chunks.push(current);
      current = "";
    }
  }

  function appendWithSep(token: string, sep: string) {
    if (current.length + token.length + sep.length > maxChars && current) {
      flush();
    }
    current = current ? current + sep + token : token;
  }

  // Handles a single sentence that exceeds maxChars by splitting on word
  // (and, in pathological cases, character) boundaries.
  function addLongSentence(sentence: string) {
    const words = sentence.split(/\s+/).filter(Boolean);
    for (const word of words) {
      if (word.length > maxChars) {
        flush();
        for (let i = 0; i < word.length; i += maxChars) {
          chunks.push(word.slice(i, i + maxChars));
        }
      } else {
        appendWithSep(word, " ");
      }
    }
  }

  const paragraphs = trimmed.split(/\n\n+/).filter((p) => p.trim());

  for (const paragraph of paragraphs) {
    const p = paragraph.trim();

    if (p.length > maxChars) {
      flush();
      const sentences = p.split(/(?<=[.!?])\s+/);
      for (const sentence of sentences) {
        const s = sentence.trim();
        if (!s) continue;
        if (s.length > maxChars) {
          flush();
          addLongSentence(s);
        } else {
          appendWithSep(s, " ");
        }
      }
    } else {
      appendWithSep(p, "\n\n");
    }
  }

  flush();
  return chunks;
}
