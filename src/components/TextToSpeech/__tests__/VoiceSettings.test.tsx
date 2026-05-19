import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import VoiceSettings from "../VoiceSettings";

const defaultProps = {
  speed: 1.0,
  onSpeedChange: vi.fn(),
};

describe("VoiceSettings", () => {
  it("renders collapsed by default", () => {
    render(<VoiceSettings {...defaultProps} />);
    expect(screen.getByText("Voice Settings")).toBeInTheDocument();
    expect(screen.queryByText("Speed")).not.toBeInTheDocument();
  });

  it("expands when toggle button clicked", async () => {
    const user = userEvent.setup();
    render(<VoiceSettings {...defaultProps} />);

    await user.click(screen.getByText("Voice Settings"));
    expect(screen.getByText("Speed")).toBeInTheDocument();
  });

  it("shows the current speed value", async () => {
    const user = userEvent.setup();
    render(<VoiceSettings {...defaultProps} speed={1.25} />);
    await user.click(screen.getByText("Voice Settings"));
    expect(screen.getByText("1.25x")).toBeInTheDocument();
  });

  it("calls onSpeedChange when slider changes", async () => {
    const user = userEvent.setup();
    const onSpeedChange = vi.fn();
    render(<VoiceSettings {...defaultProps} onSpeedChange={onSpeedChange} />);
    await user.click(screen.getByText("Voice Settings"));

    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "1.5" } });
    expect(onSpeedChange).toHaveBeenCalledWith(1.5);
  });

  it("collapses when toggle clicked again", async () => {
    const user = userEvent.setup();
    render(<VoiceSettings {...defaultProps} />);

    await user.click(screen.getByText("Voice Settings"));
    expect(screen.getByText("Speed")).toBeInTheDocument();

    await user.click(screen.getByText("Voice Settings"));
    expect(screen.queryByText("Speed")).not.toBeInTheDocument();
  });
});
