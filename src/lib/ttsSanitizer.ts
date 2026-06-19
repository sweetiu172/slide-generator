// Strips formatting characters that the TTS model would otherwise voice
// literally (e.g. reading "###" as "hash hash hash").
export function sanitizeForTTS(text: string): string {
  // Markdown heading markers: 1–6 leading "#" followed by whitespace at the
  // start of a line. Requiring whitespace preserves things like "C#" or
  // "#tag" that the user may have written intentionally.
  return text.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");
}
