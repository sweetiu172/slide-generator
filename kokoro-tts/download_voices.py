"""Pre-download Kokoro-82M ONNX model + voice bundle.

Usage:
    python download_voices.py
"""
from __future__ import annotations

import os
import urllib.request
from pathlib import Path

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"

MODEL_FILENAME = "kokoro-v1.0.onnx"
VOICES_FILENAME = "voices-v1.0.bin"

MODELS_DIR = os.environ.get(
    "KOKORO_MODELS_DIR", str(Path(__file__).parent / "models")
)


def download(url: str, dest: Path) -> None:
    if dest.exists():
        print(f"  {dest.name} already present ({dest.stat().st_size / 1e6:.1f} MB)")
        return
    print(f"Downloading {dest.name} ...")
    urllib.request.urlretrieve(url, dest)
    print(f"  -> {dest.stat().st_size / 1e6:.1f} MB")


def main() -> None:
    models_dir = Path(MODELS_DIR)
    models_dir.mkdir(parents=True, exist_ok=True)

    download(MODEL_URL, models_dir / MODEL_FILENAME)
    download(VOICES_URL, models_dir / VOICES_FILENAME)

    print(f"\nAll model files in {models_dir}")


if __name__ == "__main__":
    main()
