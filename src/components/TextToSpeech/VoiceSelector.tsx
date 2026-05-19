"use client";

import { useMemo } from "react";
import type { TTSVoice } from "@/lib/types";

interface VoiceSelectorProps {
  voices: TTSVoice[];
  selectedVoice: string;
  onChange: (voiceId: string) => void;
  isLoading: boolean;
}

const genderSymbol = (gender?: string): string => {
  const g = (gender ?? "").toLowerCase();
  if (g === "female" || g === "f") return "♀";
  if (g === "male" || g === "m") return "♂";
  return "";
};

const formatLanguage = (language: string): string =>
  language.replace(/_/g, "-");

export default function VoiceSelector({
  voices,
  selectedVoice,
  onChange,
  isLoading,
}: VoiceSelectorProps) {
  const grouped = useMemo(() => {
    const byLang = new Map<string, TTSVoice[]>();
    for (const v of voices) {
      const key = formatLanguage(v.language);
      const bucket = byLang.get(key) ?? [];
      bucket.push(v);
      byLang.set(key, bucket);
    }
    return Array.from(byLang.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([lang, vs]) => ({
        lang,
        voices: vs.sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [voices]);

  const disabled = isLoading || voices.length === 0;

  return (
    <div className="min-w-[16rem]">
      <label
        htmlFor="voice-selector"
        className="block text-sm font-medium text-gray-700 mb-2"
      >
        Voice
        {!isLoading && voices.length > 0 && (
          <span className="ml-2 text-xs font-normal text-gray-400">
            {voices.length} available
          </span>
        )}
      </label>
      <div className="relative">
        <select
          id="voice-selector"
          value={selectedVoice}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full appearance-none pl-3 pr-9 py-2 border border-gray-200 rounded-md text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isLoading ? (
            <option>Loading voices…</option>
          ) : voices.length === 0 ? (
            <option>No voices available</option>
          ) : (
            grouped.map(({ lang, voices: vs }) => (
              <optgroup key={lang} label={lang}>
                {vs.map((voice) => {
                  const symbol = genderSymbol(voice.gender);
                  return (
                    <option key={voice.id} value={voice.id}>
                      {symbol ? `${symbol} ` : ""}
                      {voice.name}
                    </option>
                  );
                })}
              </optgroup>
            ))
          )}
        </select>
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
        </svg>
      </div>
    </div>
  );
}
