const TTS_URL = process.env.TTS_URL || "http://localhost:5000";

export async function POST(request: Request): Promise<Response> {
  const body = await request.json();
  const textLen = typeof body?.text === "string" ? body.text.length : 0;
  const { voice, speed, format } = body ?? {};
  const started = Date.now();
  console.log(
    `[tts] request: ${textLen} chars, voice=${voice}, speed=${speed}, format=${format ?? "wav"}`,
  );

  let response: Response;
  try {
    response = await fetch(`${TTS_URL}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    // Upstream unreachable (TTS container down, network reset). 502 so the
    // client treats it as a transient/retryable failure.
    const ms = Date.now() - started;
    console.error(
      `[tts] upstream unreachable after ${ms}ms (${textLen} chars):`,
      e instanceof Error ? e.message : e,
    );
    return Response.json({ error: "TTS service unreachable" }, { status: 502 });
  }

  // fetch() resolves once headers arrive; for Kokoro (Flask) that's after
  // generation, so this duration is effectively the per-chunk generation time.
  const ms = Date.now() - started;

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: "TTS generation failed" }));
    console.error(
      `[tts] upstream ${response.status} after ${ms}ms (${textLen} chars):`,
      error?.error ?? error,
    );
    return Response.json(error, { status: response.status });
  }

  console.log(`[tts] upstream ok in ${ms}ms (${textLen} chars)`);

  const contentType = response.headers.get("Content-Type") || "audio/wav";
  const isMP3 = contentType.includes("mpeg");

  return new Response(response.body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="speech.${isMP3 ? "mp3" : "wav"}"`,
    },
  });
}
