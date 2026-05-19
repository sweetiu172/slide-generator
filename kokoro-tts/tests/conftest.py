"""Test fixtures for kokoro-tts server tests.

Pre-mocks `kokoro_onnx` so server.py can be imported without the real
package or its 350MB of model files.
"""
from __future__ import annotations

import sys
from unittest.mock import MagicMock

import pytest

mock_kokoro_module = MagicMock()
mock_kokoro_module.Kokoro = MagicMock()
sys.modules["kokoro_onnx"] = mock_kokoro_module

import server  # noqa: E402


@pytest.fixture
def app():
    server.app.config["TESTING"] = True
    return server.app


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def tmp_models_dir(tmp_path, monkeypatch):
    """Point server.MODELS_DIR at an empty temp dir."""
    monkeypatch.setattr(server, "MODELS_DIR", str(tmp_path))
    return tmp_path


@pytest.fixture(autouse=True)
def clear_kokoro_cache(monkeypatch):
    """Reset the cached Kokoro instance between tests."""
    monkeypatch.setattr(server, "_kokoro", None)
    yield
    monkeypatch.setattr(server, "_kokoro", None)


def _write_model_files(models_dir):
    (models_dir / server.MODEL_FILENAME).touch()
    (models_dir / server.VOICES_FILENAME).touch()


@pytest.fixture
def models_present(tmp_models_dir):
    """Create empty model + voices files so the existence check passes."""
    _write_model_files(tmp_models_dir)
    return tmp_models_dir


@pytest.fixture
def fake_kokoro(monkeypatch, models_present):
    """Install a fake Kokoro instance into the module cache."""
    import numpy as np

    fake = MagicMock()
    fake.get_voices.return_value = list(server.VOICE_ALLOWLIST)
    # Default: 0.5s of silence at 24kHz.
    fake.create.return_value = (np.zeros(12000, dtype=np.float32), 24000)
    monkeypatch.setattr(server, "_kokoro", fake)
    return fake
