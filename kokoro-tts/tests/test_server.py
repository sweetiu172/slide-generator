"""Tests for kokoro-tts server."""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import numpy as np
import pytest

import server


class TestParseVoiceMetadata:
    def test_american_female(self):
        meta = server.parse_voice_metadata("af_bella")
        assert meta["id"] == "af_bella"
        assert meta["language"] == "en-us"
        assert meta["gender"] == "female"
        assert "Bella" in meta["name"]

    def test_british_male(self):
        meta = server.parse_voice_metadata("bm_george")
        assert meta["language"] == "en-gb"
        assert meta["gender"] == "male"

    def test_japanese(self):
        meta = server.parse_voice_metadata("jf_alpha")
        assert meta["language"] == "ja"

    def test_unknown_prefix(self):
        meta = server.parse_voice_metadata("xx_what")
        assert meta["language"] == "unknown"
        assert meta["gender"] == "unknown"

    def test_no_underscore_in_id(self):
        meta = server.parse_voice_metadata("af")
        assert meta["id"] == "af"
        # Should not crash; speaker falls back to the full id.
        assert "name" in meta


class TestLangForVoice:
    def test_known_prefix(self):
        assert server.lang_for_voice("af_bella") == "en-us"
        assert server.lang_for_voice("bf_emma") == "en-gb"
        assert server.lang_for_voice("zf_xiaoxiao") == "cmn"

    def test_unknown_defaults_to_en_us(self):
        assert server.lang_for_voice("xx_what") == "en-us"


class TestGetKokoro:
    def test_raises_when_models_missing(self, tmp_models_dir):
        with pytest.raises(FileNotFoundError, match="Kokoro model files not found"):
            server.get_kokoro()

    def test_loads_and_caches(self, models_present, monkeypatch):
        fake_instance = MagicMock()
        fake_class = MagicMock(return_value=fake_instance)
        monkeypatch.setattr(server, "Kokoro", fake_class)

        first = server.get_kokoro()
        second = server.get_kokoro()

        assert first is fake_instance
        assert second is fake_instance
        fake_class.assert_called_once()


class TestListAvailableVoices:
    def test_returns_voice_metadata(self, fake_kokoro):
        voices = server.list_available_voices()
        ids = [v["id"] for v in voices]
        assert ids == list(server.VOICE_ALLOWLIST)
        assert all("language" in v and "gender" in v for v in voices)

    def test_empty_when_models_missing(self, tmp_models_dir):
        assert server.list_available_voices() == []

    def test_filters_out_non_allowlisted_voices(self, fake_kokoro):
        fake_kokoro.get_voices.return_value = [
            *server.VOICE_ALLOWLIST,
            "af_alloy",   # not in allowlist
            "am_adam",    # not in allowlist
            "jf_alpha",   # not in allowlist
        ]
        ids = [v["id"] for v in server.list_available_voices()]
        assert ids == list(server.VOICE_ALLOWLIST)

    def test_skips_allowlisted_voices_not_in_bundle(self, fake_kokoro):
        fake_kokoro.get_voices.return_value = ["af_bella", "bf_emma"]
        ids = [v["id"] for v in server.list_available_voices()]
        assert ids == ["af_bella", "bf_emma"]


class TestFloatAudioToWav:
    def test_produces_valid_wav_header(self):
        audio = np.array([0.0, 0.5, -0.5, 1.0, -1.0], dtype=np.float32)
        wav = server.float_audio_to_wav(audio, 24000)
        assert wav[:4] == b"RIFF"
        assert wav[8:12] == b"WAVE"
        assert wav[12:16] == b"fmt "
        # 5 samples * 2 bytes = 10 bytes of PCM data
        assert wav[-10:] != b""

    def test_clips_out_of_range_samples(self):
        audio = np.array([2.0, -2.0], dtype=np.float32)
        wav = server.float_audio_to_wav(audio, 24000)
        # Final 4 bytes are 2 int16 samples clipped to +/-32767
        pcm = wav[-4:]
        assert pcm == np.array([32767, -32767], dtype=np.int16).tobytes()


class TestWavToMp3:
    def test_success(self):
        mock_result = MagicMock()
        mock_result.returncode = 0
        mock_result.stdout = b"mp3-data"
        with patch.object(server.subprocess, "run", return_value=mock_result) as mock_run:
            assert server.wav_to_mp3(b"wav-data") == b"mp3-data"
            args = mock_run.call_args[0][0]
            assert "ffmpeg" in args

    def test_failure(self):
        mock_result = MagicMock()
        mock_result.returncode = 1
        mock_result.stderr = b"boom"
        with patch.object(server.subprocess, "run", return_value=mock_result):
            with pytest.raises(RuntimeError, match="ffmpeg error"):
                server.wav_to_mp3(b"wav-data")


class TestSynthesizeEndpoint:
    def test_missing_text(self, client):
        response = client.post("/api/tts", json={})
        assert response.status_code == 400
        assert b"Missing" in response.data

    def test_empty_text(self, client):
        response = client.post("/api/tts", json={"text": "   "})
        assert response.status_code == 400

    def test_models_missing_returns_503(self, client, tmp_models_dir):
        response = client.post("/api/tts", json={"text": "Hello"})
        assert response.status_code == 503

    def test_wav_success(self, client, fake_kokoro):
        response = client.post(
            "/api/tts",
            json={"text": "Hello world", "voice": "af_bella"},
        )
        assert response.status_code == 200
        assert response.content_type == "audio/wav"
        assert response.data[:4] == b"RIFF"
        assert response.data[8:12] == b"WAVE"
        fake_kokoro.create.assert_called_once()
        kwargs = fake_kokoro.create.call_args.kwargs
        assert kwargs["voice"] == "af_bella"
        assert kwargs["speed"] == 1.0
        assert kwargs["lang"] == "en-us"

    def test_speed_passthrough(self, client, fake_kokoro):
        response = client.post(
            "/api/tts",
            json={"text": "Hi", "voice": "af_bella", "speed": 1.25},
        )
        assert response.status_code == 200
        assert fake_kokoro.create.call_args.kwargs["speed"] == 1.25

    def test_lang_derived_from_voice_prefix(self, client, fake_kokoro):
        client.post("/api/tts", json={"text": "Hi", "voice": "bf_emma"})
        assert fake_kokoro.create.call_args.kwargs["lang"] == "en-gb"

    def test_explicit_lang_overrides_prefix(self, client, fake_kokoro):
        client.post(
            "/api/tts",
            json={"text": "Hi", "voice": "af_bella", "lang": "en-gb"},
        )
        assert fake_kokoro.create.call_args.kwargs["lang"] == "en-gb"

    def test_unknown_voice_returns_404(self, client, fake_kokoro):
        fake_kokoro.create.side_effect = RuntimeError("Voice not found: xx")
        response = client.post("/api/tts", json={"text": "Hi", "voice": "xx_what"})
        assert response.status_code == 404

    def test_other_synthesis_error_returns_500(self, client, fake_kokoro):
        fake_kokoro.create.side_effect = RuntimeError("ONNX runtime exploded")
        response = client.post("/api/tts", json={"text": "Hi"})
        assert response.status_code == 500

    def test_mp3_success(self, client, fake_kokoro):
        with patch.object(server, "wav_to_mp3", return_value=b"mp3-data") as m:
            response = client.post(
                "/api/tts",
                json={"text": "Hi", "format": "mp3"},
            )
        assert response.status_code == 200
        assert response.content_type == "audio/mpeg"
        m.assert_called_once()

    def test_mp3_conversion_failure(self, client, fake_kokoro):
        with patch.object(server, "wav_to_mp3", side_effect=RuntimeError("ffmpeg failed")):
            response = client.post(
                "/api/tts",
                json={"text": "Hi", "format": "mp3"},
            )
        assert response.status_code == 500
        assert b"MP3 conversion failed" in response.data


class TestVoicesEndpoint:
    def test_returns_voice_list(self, client, fake_kokoro):
        response = client.get("/api/voices")
        assert response.status_code == 200
        data = json.loads(response.data)
        assert {v["id"] for v in data} == set(server.VOICE_ALLOWLIST)

    def test_empty_when_models_missing(self, client, tmp_models_dir):
        response = client.get("/api/voices")
        assert response.status_code == 200
        assert json.loads(response.data) == []


class TestHealthEndpoint:
    def test_returns_ok(self, client):
        response = client.get("/health")
        assert response.status_code == 200
        assert json.loads(response.data) == {"status": "ok"}
