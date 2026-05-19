import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import VoiceSelector from "../VoiceSelector";
import type { TTSVoice } from "@/lib/types";

const mockVoices: TTSVoice[] = [
  { id: "voice-1", name: "lessac", language: "en_US", gender: "female" },
  { id: "voice-2", name: "ryan", language: "en_US", gender: "male" },
  { id: "voice-3", name: "kenji", language: "ja_JP", gender: "male" },
];

describe("VoiceSelector", () => {
  it("renders voice options grouped by language", () => {
    render(
      <VoiceSelector
        voices={mockVoices}
        selectedVoice="voice-1"
        onChange={vi.fn()}
        isLoading={false}
      />
    );
    expect(screen.getByRole("group", { name: "en-US" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "ja-JP" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "♀ lessac" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "♂ ryan" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "♂ kenji" })).toBeInTheDocument();
  });

  it("shows voice count when voices are loaded", () => {
    render(
      <VoiceSelector
        voices={mockVoices}
        selectedVoice="voice-1"
        onChange={vi.fn()}
        isLoading={false}
      />
    );
    expect(screen.getByText("3 available")).toBeInTheDocument();
  });

  it("shows loading state", () => {
    render(
      <VoiceSelector
        voices={[]}
        selectedVoice=""
        onChange={vi.fn()}
        isLoading={true}
      />
    );
    expect(screen.getByText("Loading voices…")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeDisabled();
  });

  it("shows no voices message", () => {
    render(
      <VoiceSelector
        voices={[]}
        selectedVoice=""
        onChange={vi.fn()}
        isLoading={false}
      />
    );
    expect(screen.getByText("No voices available")).toBeInTheDocument();
  });

  it("calls onChange on selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <VoiceSelector
        voices={mockVoices}
        selectedVoice="voice-1"
        onChange={onChange}
        isLoading={false}
      />
    );

    await user.selectOptions(screen.getByRole("combobox"), "voice-2");
    expect(onChange).toHaveBeenCalledWith("voice-2");
  });
});
