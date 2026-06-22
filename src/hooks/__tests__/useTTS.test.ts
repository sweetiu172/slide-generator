import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useTTS } from "../useTTS";

// Minimum valid WAV blob for concatenation tests (44-byte header + PCM)
function makeWavBlob(pcmBytes: number[] = [0, 0, 0, 0]): Blob {
  const buf = new ArrayBuffer(44 + pcmBytes.length);
  const view = new DataView(buf);
  const str = (offset: number, s: string) =>
    [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  str(0, "RIFF");
  view.setUint32(4, 36 + pcmBytes.length, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, pcmBytes.length, true);
  pcmBytes.forEach((b, i) => view.setUint8(44 + i, b));
  return new Blob([buf], { type: "audio/wav" });
}

// Long text that splits into exactly 2 chunks (~1208 chars, 4 sentences)
const longText =
  "A".repeat(295) + ". " +
  "B".repeat(295) + ". " +
  "C".repeat(295) + ". " +
  "D".repeat(295) + ".";

describe("useTTS", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:test-audio-url"),
      revokeObjectURL: vi.fn(),
    });
  });

  it("initializes with default state", () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    })));

    const { result } = renderHook(() => useTTS());
    expect(result.current.text).toBe("");
    expect(result.current.settings.voice).toBe("af_bella");
    expect(result.current.settings.speed).toBe(1.0);
    expect(result.current.isGenerating).toBe(false);
    expect(result.current.audioUrl).toBeNull();
  });

  it("fetches voices on mount", async () => {
    const mockVoices = [
      { id: "en_US-lessac-medium", name: "lessac", language: "en_US" },
      { id: "en_US-ryan-medium", name: "ryan", language: "en_US" },
    ];
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve(mockVoices),
    })));

    const { result } = renderHook(() => useTTS());

    await waitFor(() => {
      expect(result.current.isLoadingVoices).toBe(false);
    });
    expect(result.current.voices).toEqual(mockVoices);
  });

  it("sets error when voice fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("Network error"))));

    const { result } = renderHook(() => useTTS());

    await waitFor(() => {
      expect(result.current.isLoadingVoices).toBe(false);
    });
    expect(result.current.error).toContain("Could not load voices");
  });

  it("auto-selects first voice when default is not in list", async () => {
    const mockVoices = [
      { id: "custom-voice", name: "custom", language: "en" },
    ];
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve(mockVoices),
    })));

    const { result } = renderHook(() => useTTS());

    await waitFor(() => {
      expect(result.current.isLoadingVoices).toBe(false);
    });
    expect(result.current.settings.voice).toBe("custom-voice");
  });

  it("updates text", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    })));

    const { result } = renderHook(() => useTTS());
    act(() => result.current.setText("Hello world"));
    expect(result.current.text).toBe("Hello world");
  });

  it("updates voice setting", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    })));

    const { result } = renderHook(() => useTTS());
    act(() => result.current.setVoice("en_US-ryan-medium"));
    expect(result.current.settings.voice).toBe("en_US-ryan-medium");
  });

  it("updates speed setting", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    })));

    const { result } = renderHook(() => useTTS());
    act(() => result.current.setSpeed(1.5));

    expect(result.current.settings.speed).toBe(1.5);
  });

  it("does not generate when text is empty", async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useTTS());

    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    await act(async () => {
      await result.current.generate();
    });

    // Only the voice fetch call, no TTS call
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("generates audio successfully", async () => {
    const mockBlob = new Blob(["audio"], { type: "audio/wav" });
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) {
        // Voice fetch
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([{ id: "en_US-lessac-medium", name: "lessac", language: "en_US" }]),
        });
      }
      // TTS generate
      return Promise.resolve({
        ok: true,
        blob: () => Promise.resolve(mockBlob),
      });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello world"));

    await act(async () => {
      await result.current.generate();
    });

    expect(result.current.audioUrl).toBe("blob:test-audio-url");
    expect(result.current.isGenerating).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("handles generation error", async () => {
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        });
      }
      return Promise.resolve({
        ok: false,
        json: () => Promise.resolve({ error: "Server error" }),
      });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello"));

    await act(async () => {
      await result.current.generate();
    });

    expect(result.current.error).toBe("Server error");
    expect(result.current.isGenerating).toBe(false);
  });

  it("downloads WAV from existing blob", async () => {
    const mockBlob = new Blob(["audio"], { type: "audio/wav" });
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([{ id: "en_US-lessac-medium", name: "lessac", language: "en_US" }]),
        });
      }
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockBlob) });
    }));

    const mockAnchor = { href: "", download: "", click: vi.fn() };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") return mockAnchor as unknown as HTMLElement;
      return origCreateElement(tag);
    });

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello"));
    await act(async () => await result.current.generate());

    await act(async () => {
      await result.current.downloadAudio("wav");
    });

    expect(mockAnchor.download).toBe("speech.wav");
    expect(mockAnchor.click).toHaveBeenCalled();
  });

  it("downloads MP3 by fetching from server", async () => {
    const mockBlob = new Blob(["audio"], { type: "audio/wav" });
    const mockMp3Blob = new Blob(["mp3"], { type: "audio/mpeg" });
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([{ id: "en_US-lessac-medium", name: "lessac", language: "en_US" }]),
        });
      }
      if (callCount === 2) {
        return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockBlob) });
      }
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockMp3Blob) });
    }));

    const mockAnchor = { href: "", download: "", click: vi.fn() };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") return mockAnchor as unknown as HTMLElement;
      return origCreateElement(tag);
    });

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello"));
    await act(async () => await result.current.generate());

    await act(async () => {
      await result.current.downloadAudio("mp3");
    });

    expect(mockAnchor.download).toBe("speech.mp3");
  });

  it("progress is null initially", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    })));

    const { result } = renderHook(() => useTTS());
    expect(result.current.progress).toBeNull();
  });

  it("progress is null after single-chunk generation completes", async () => {
    const mockWav = makeWavBlob();
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockWav) });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello world"));
    await act(async () => { await result.current.generate(); });

    expect(result.current.progress).toBeNull();
    expect(result.current.isGenerating).toBe(false);
  });

  it("long text triggers multiple TTS requests", async () => {
    const mockWav = makeWavBlob([1, 2, 3, 4]);
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockWav) });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText(longText));
    await act(async () => { await result.current.generate(); });

    // 1 voice fetch + at least 2 TTS requests for the 2 chunks
    expect(callCount).toBeGreaterThanOrEqual(3);
    expect(result.current.audioUrl).toBe("blob:test-audio-url");
    expect(result.current.error).toBeNull();
  });

  it("progress is null after multi-chunk generation completes", async () => {
    const mockWav = makeWavBlob([1, 2, 3, 4]);
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockWav) });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText(longText));
    await act(async () => { await result.current.generate(); });

    expect(result.current.progress).toBeNull();
    expect(result.current.isGenerating).toBe(false);
  });

  it("progress is null after generation error", async () => {
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      return Promise.resolve({ ok: false, json: () => Promise.resolve({ error: "TTS failed" }) });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText(longText));
    await act(async () => { await result.current.generate(); });

    expect(result.current.progress).toBeNull();
    expect(result.current.error).toBe("TTS failed");
  });

  it("retries a chunk after a network failure and eventually succeeds", async () => {
    const mockWav = makeWavBlob();
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      // First TTS attempt drops at the transport layer ("Failed to fetch").
      if (callCount === 2) return Promise.reject(new TypeError("Failed to fetch"));
      // Retry succeeds.
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockWav) });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello world"));
    await act(async () => { await result.current.generate(); });

    expect(result.current.audioUrl).toBe("blob:test-audio-url");
    expect(result.current.error).toBeNull();
    // voice fetch + failed attempt + successful retry
    expect(callCount).toBe(3);
  });

  it("retries a transient 5xx and eventually succeeds", async () => {
    const mockWav = makeWavBlob();
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      if (callCount === 2) {
        return Promise.resolve({
          ok: false,
          status: 504,
          json: () => Promise.resolve({ error: "Gateway timeout" }),
        });
      }
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(mockWav) });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello world"));
    await act(async () => { await result.current.generate(); });

    expect(result.current.audioUrl).toBe("blob:test-audio-url");
    expect(result.current.error).toBeNull();
    expect(callCount).toBe(3);
  });

  it("does not retry a 4xx and fails fast with the server message", async () => {
    let callCount = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      return Promise.resolve({
        ok: false,
        status: 400,
        json: () => Promise.resolve({ error: "Text too long" }),
      });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello"));
    await act(async () => { await result.current.generate(); });

    expect(result.current.error).toBe("Text too long");
    // voice fetch + exactly one TTS attempt (no retry)
    expect(callCount).toBe(2);
  });

  it("gives up after the max attempts on a persistent 5xx", async () => {
    // First call is the voice fetch; every subsequent (TTS) call fails 503.
    let callCount = 0;
    let ttsCalls = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      ttsCalls++;
      return Promise.resolve({
        ok: false,
        status: 503,
        json: () => Promise.resolve({ error: "Service unavailable" }),
      });
    }));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello"));
    await act(async () => { await result.current.generate(); });

    expect(result.current.error).toBe("Service unavailable");
    expect(result.current.isGenerating).toBe(false);
    // 3 attempts for the single chunk
    expect(ttsCalls).toBe(3);
  });

  it("resets state", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([]),
    })));

    const { result } = renderHook(() => useTTS());
    await waitFor(() => expect(result.current.isLoadingVoices).toBe(false));

    act(() => result.current.setText("Hello"));
    act(() => result.current.reset());

    expect(result.current.text).toBe("");
    expect(result.current.audioUrl).toBeNull();
  });
});
