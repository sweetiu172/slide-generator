from __future__ import annotations

import io
import logging
import os
import struct
import subprocess
from pathlib import Path

import numpy as np
from flask import Flask, jsonify, request, send_file
from kokoro_onnx import Kokoro

app = Flask(__name__)
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

MODELS_DIR = os.environ.get("KOKORO_MODELS_DIR", "/app/models")
MODEL_FILENAME = "kokoro-v1.0.onnx"
VOICES_FILENAME = "voices-v1.0.bin"

DEFAULT_VOICE = "af_bella"

# Curated subset surfaced by /api/voices. Kokoro bundles ~50 voices; we expose
# the top-10 English voices by published quality grade, balanced across accent
# (US/UK) and gender. Synthesis still accepts any valid voice ID.
VOICE_ALLOWLIST: tuple[str, ...] = (
    "af_heart",       # US female, grade A
    "af_bella",       # US female, grade A-
    "af_nicole",      # US female, grade B-
    "bf_emma",        # UK female, grade B-
    "bf_isabella",    # UK female, grade C
    "am_michael",     # US male,   grade C+
    "am_fenrir",      # US male,   grade C+
    "am_puck",        # US male,   grade C+
    "bm_george",      # UK male,   grade C
    "bm_fable",       # UK male,   grade C
)

# Kokoro voice IDs follow `<lang><gender>_<name>` where:
#   lang  : a=en-us, b=en-gb, j=ja, z=zh, e=es, f=fr-fr, h=hi, i=it, p=pt-br
#   gender: f=female, m=male
_LANG_MAP: dict[str, tuple[str, str]] = {
    "a": ("en-us", "English (US)"),
    "b": ("en-gb", "English (UK)"),
    "j": ("ja", "Japanese"),
    "z": ("cmn", "Mandarin Chinese"),
    "e": ("es", "Spanish"),
    "f": ("fr-fr", "French"),
    "h": ("hi", "Hindi"),
    "i": ("it", "Italian"),
    "p": ("pt-br", "Portuguese (BR)"),
}

_kokoro: Kokoro | None = None


def get_kokoro() -> Kokoro:
    """Load the Kokoro model on first use, cache thereafter."""
    global _kokoro
    if _kokoro is None:
        model_path = Path(MODELS_DIR) / MODEL_FILENAME
        voices_path = Path(MODELS_DIR) / VOICES_FILENAME
        if not model_path.exists() or not voices_path.exists():
            raise FileNotFoundError(
                f"Kokoro model files not found in {MODELS_DIR}. "
                "Run download_voices.py."
            )
        logger.info(f"Loading Kokoro from {model_path}")
        _kokoro = Kokoro(str(model_path), str(voices_path))
    return _kokoro


def parse_voice_metadata(voice_id: str) -> dict:
    """Derive language/gender metadata from a Kokoro voice ID."""
    lang_code, language_label = _LANG_MAP.get(
        voice_id[:1], ("unknown", "Unknown")
    )
    gender = {"f": "female", "m": "male"}.get(voice_id[1:2], "unknown")
    speaker = voice_id.split("_", 1)[1] if "_" in voice_id else voice_id
    return {
        "id": voice_id,
        "name": f"{speaker.capitalize()} ({language_label}, {gender})",
        "language": lang_code,
        "gender": gender,
    }


def list_available_voices() -> list[dict]:
    """Return metadata for every voice in the loaded voice bundle."""
    try:
        kokoro = get_kokoro()
    except FileNotFoundError as e:
        logger.warning(str(e))
        return []
    available = set(kokoro.get_voices())
    return [
        parse_voice_metadata(vid)
        for vid in VOICE_ALLOWLIST
        if vid in available
    ]


def lang_for_voice(voice_id: str) -> str:
    return _LANG_MAP.get(voice_id[:1], ("en-us", ""))[0]


def float_audio_to_wav(audio: np.ndarray, sample_rate: int) -> bytes:
    """Encode a float32 mono numpy array to a 16-bit PCM WAV in memory."""
    clipped = np.clip(audio, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16).tobytes()
    buf = io.BytesIO()
    buf.write(b"RIFF")
    buf.write(struct.pack("<I", 36 + len(pcm)))
    buf.write(b"WAVE")
    buf.write(b"fmt ")
    buf.write(struct.pack("<IHHIIHH", 16, 1, 1, sample_rate, sample_rate * 2, 2, 16))
    buf.write(b"data")
    buf.write(struct.pack("<I", len(pcm)))
    buf.write(pcm)
    return buf.getvalue()


def wav_to_mp3(wav_bytes: bytes, bitrate: str = "192k") -> bytes:
    """Convert WAV audio to MP3 using ffmpeg."""
    result = subprocess.run(
        [
            "ffmpeg", "-i", "pipe:0",
            "-codec:a", "libmp3lame",
            "-b:a", bitrate,
            "-f", "mp3",
            "pipe:1",
        ],
        input=wav_bytes,
        capture_output=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg error: {result.stderr.decode()}")
    return result.stdout


@app.route("/api/tts", methods=["POST"])
def synthesize():
    data = request.get_json()
    if not data or "text" not in data:
        return jsonify({"error": "Missing 'text' field"}), 400

    text = data["text"].strip()
    if not text:
        return jsonify({"error": "Text cannot be empty"}), 400

    voice_id = data.get("voice", DEFAULT_VOICE)
    speed = float(data.get("speed", 1.0))
    output_format = data.get("format", "wav")
    lang = data.get("lang") or lang_for_voice(voice_id)

    try:
        kokoro = get_kokoro()
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 503

    try:
        audio, sample_rate = kokoro.create(text, voice=voice_id, speed=speed, lang=lang)
    except Exception as e:
        logger.exception("Synthesis failed")
        msg = str(e)
        # Kokoro raises with "voice" or "not found" wording when the ID is bogus.
        if "voice" in msg.lower() or "not found" in msg.lower():
            return jsonify({"error": f"Unknown voice: {voice_id}"}), 404
        return jsonify({"error": "Synthesis failed"}), 500

    wav_bytes = float_audio_to_wav(audio, sample_rate)

    if output_format == "mp3":
        try:
            mp3_bytes = wav_to_mp3(wav_bytes)
            return send_file(
                io.BytesIO(mp3_bytes),
                mimetype="audio/mpeg",
                download_name="speech.mp3",
            )
        except RuntimeError as e:
            logger.error(f"MP3 conversion failed: {e}")
            return jsonify({"error": "MP3 conversion failed"}), 500

    return send_file(
        io.BytesIO(wav_bytes),
        mimetype="audio/wav",
        download_name="speech.wav",
    )


@app.route("/api/voices", methods=["GET"])
def voices():
    return jsonify(list_available_voices())


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    try:
        available = list_available_voices()
        logger.info(f"Loaded {len(available)} voices")
    except Exception as e:
        logger.error(f"Failed to enumerate voices on startup: {e}")

    app.run(host="0.0.0.0", port=5000)
