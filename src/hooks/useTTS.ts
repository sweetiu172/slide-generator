"use client";

import { useReducer, useCallback, useEffect, useRef } from "react";
import type { TTSVoice, TTSSettings } from "@/lib/types";
import { splitIntoTTSChunks } from "@/lib/ttsChunker";
import { concatenateWavBlobs } from "@/lib/wavConcatenator";
import { sanitizeForTTS } from "@/lib/ttsSanitizer";

interface State {
  text: string;
  settings: TTSSettings;
  voices: TTSVoice[];
  isLoadingVoices: boolean;
  isGenerating: boolean;
  progress: { current: number; total: number } | null;
  audioUrl: string | null;
  audioBlob: Blob | null;
  error: string | null;
}

type Action =
  | { type: "SET_TEXT"; text: string }
  | { type: "SET_VOICE"; voice: string }
  | { type: "SET_SPEED"; value: number }
  | { type: "SET_VOICES"; voices: TTSVoice[] }
  | { type: "SET_VOICES_ERROR"; error: string }
  | { type: "GENERATE_START" }
  | { type: "GENERATE_PROGRESS"; current: number; total: number }
  | { type: "GENERATE_SUCCESS"; audioUrl: string; audioBlob: Blob }
  | { type: "GENERATE_ERROR"; error: string }
  | { type: "RESET" };

const defaultSettings: TTSSettings = {
  voice: "af_bella",
  speed: 1.0,
};

const initialState: State = {
  text: "",
  settings: defaultSettings,
  voices: [],
  isLoadingVoices: true,
  isGenerating: false,
  progress: null,
  audioUrl: null,
  audioBlob: null,
  error: null,
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_TEXT":
      return { ...state, text: action.text };

    case "SET_VOICE":
      return {
        ...state,
        settings: { ...state.settings, voice: action.voice },
      };

    case "SET_SPEED":
      return {
        ...state,
        settings: { ...state.settings, speed: action.value },
      };

    case "SET_VOICES":
      return {
        ...state,
        voices: action.voices,
        isLoadingVoices: false,
        settings:
          action.voices.length > 0 &&
          !action.voices.some((v) => v.id === state.settings.voice)
            ? { ...state.settings, voice: action.voices[0].id }
            : state.settings,
      };

    case "SET_VOICES_ERROR":
      return {
        ...state,
        isLoadingVoices: false,
        error: action.error,
      };

    case "GENERATE_START":
      return { ...state, isGenerating: true, progress: null, error: null };

    case "GENERATE_PROGRESS":
      return {
        ...state,
        progress: { current: action.current, total: action.total },
      };

    case "GENERATE_SUCCESS":
      return {
        ...state,
        isGenerating: false,
        progress: null,
        audioUrl: action.audioUrl,
        audioBlob: action.audioBlob,
        error: null,
      };

    case "GENERATE_ERROR":
      return {
        ...state,
        isGenerating: false,
        progress: null,
        error: action.error,
      };

    case "RESET":
      return initialState;

    default:
      return state;
  }
}

// Long requests over the Cloudflare tunnel (esp. US -> VN) can drop mid-flight
// ("Failed to fetch") or hit a transient 5xx/proxy timeout. Retrying the chunk
// recovers from those without restarting the whole generation.
const MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 1000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ChunkRequest {
  text: string;
  voice: string;
  speed: number;
  format: "wav" | "mp3";
}

async function postChunkWithRetry(body: ChunkRequest): Promise<Blob> {
  let lastError = new Error("Generation failed");

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      // Network-level failure (connection reset, "Failed to fetch") — retryable.
      lastError = e instanceof Error ? e : new Error("Network error");
      if (attempt < MAX_ATTEMPTS) {
        const wait = RETRY_BASE_MS * attempt;
        console.warn(
          `[tts] chunk attempt ${attempt}/${MAX_ATTEMPTS} failed (network: ${lastError.message}); retrying in ${wait}ms`,
        );
        await delay(wait);
        continue;
      }
      console.error(
        `[tts] chunk gave up after ${MAX_ATTEMPTS} attempts (network: ${lastError.message})`,
      );
      throw lastError;
    }

    if (res.ok) return res.blob();

    const err = await res.json().catch(() => ({ error: "Generation failed" }));
    const message: string = err.error || "Generation failed";

    // Only genuine 5xx (502/503/504/524, etc.) are transient and worth a
    // retry. 4xx (and responses with no status) are definitive — fail fast.
    if (!res.status || res.status < 500) {
      console.error(
        `[tts] chunk failed (${res.status || "no status"}), not retrying: ${message}`,
      );
      throw new Error(message);
    }

    lastError = new Error(message);
    if (attempt < MAX_ATTEMPTS) {
      const wait = RETRY_BASE_MS * attempt;
      console.warn(
        `[tts] chunk attempt ${attempt}/${MAX_ATTEMPTS} failed (${res.status}: ${message}); retrying in ${wait}ms`,
      );
      await delay(wait);
      continue;
    }
    console.error(
      `[tts] chunk gave up after ${MAX_ATTEMPTS} attempts (${res.status}: ${message})`,
    );
    throw lastError;
  }

  throw lastError;
}

export function useTTS() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const audioUrlRef = useRef<string | null>(null);

  const revokeAudioUrl = useCallback(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    async function fetchVoices() {
      try {
        const res = await fetch("/api/tts/voices");
        if (!res.ok) throw new Error("Failed to fetch voices");
        const voices: TTSVoice[] = await res.json();
        dispatch({ type: "SET_VOICES", voices });
      } catch {
        dispatch({
          type: "SET_VOICES_ERROR",
          error: "Could not load voices. Is the TTS service running?",
        });
      }
    }
    fetchVoices();
  }, []);

  const setText = useCallback(
    (text: string) => dispatch({ type: "SET_TEXT", text }),
    [],
  );

  const setVoice = useCallback(
    (voice: string) => dispatch({ type: "SET_VOICE", voice }),
    [],
  );

  const setSpeed = useCallback(
    (value: number) => dispatch({ type: "SET_SPEED", value }),
    [],
  );

  const fetchChunks = useCallback(
    async (chunks: string[], format: "wav" | "mp3"): Promise<Blob[]> => {
      const blobs: Blob[] = [];
      for (let i = 0; i < chunks.length; i++) {
        if (chunks.length > 1) {
          dispatch({ type: "GENERATE_PROGRESS", current: i + 1, total: chunks.length });
        }
        blobs.push(
          await postChunkWithRetry({
            text: chunks[i],
            voice: state.settings.voice,
            speed: state.settings.speed,
            format,
          }),
        );
      }
      return blobs;
    },
    [state.settings],
  );

  const generate = useCallback(async () => {
    if (!state.text.trim()) return;

    dispatch({ type: "GENERATE_START" });
    revokeAudioUrl();

    try {
      const chunks = splitIntoTTSChunks(sanitizeForTTS(state.text));
      const blobs = await fetchChunks(chunks, "wav");
      const blob = await concatenateWavBlobs(blobs, 300);
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      dispatch({ type: "GENERATE_SUCCESS", audioUrl: url, audioBlob: blob });
    } catch (e) {
      dispatch({
        type: "GENERATE_ERROR",
        error: e instanceof Error ? e.message : "Generation failed",
      });
    }
  }, [state.text, state.settings, revokeAudioUrl, fetchChunks]);

  const downloadAudio = useCallback(
    async (format: "wav" | "mp3" = "wav") => {
      if (format === "wav" && state.audioBlob) {
        const url = URL.createObjectURL(state.audioBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "speech.wav";
        a.click();
        URL.revokeObjectURL(url);
        return;
      }

      if (format === "mp3") {
        try {
          const chunks = splitIntoTTSChunks(sanitizeForTTS(state.text));
          const blobs = await fetchChunks(chunks, "mp3");
          const blob = new Blob(blobs, { type: "audio/mpeg" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "speech.mp3";
          a.click();
          URL.revokeObjectURL(url);
        } catch (e) {
          dispatch({
            type: "GENERATE_ERROR",
            error: e instanceof Error ? e.message : "Download failed",
          });
        }
      }
    },
    [state.audioBlob, state.text, fetchChunks],
  );

  const reset = useCallback(() => {
    revokeAudioUrl();
    dispatch({ type: "RESET" });
  }, [revokeAudioUrl]);

  return {
    ...state,
    setText,
    setVoice,
    setSpeed,
    generate,
    downloadAudio,
    reset,
  };
}
