"""Tests for download_voices.py."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import download_voices


class TestDownload:
    def test_skips_when_file_exists(self, tmp_path):
        dest = tmp_path / "kokoro-v1.0.onnx"
        dest.write_bytes(b"already-here")
        with patch.object(download_voices.urllib.request, "urlretrieve") as m:
            download_voices.download("http://example/x", dest)
            m.assert_not_called()

    def test_downloads_when_missing(self, tmp_path):
        dest = tmp_path / "model.onnx"

        def fake_urlretrieve(url, target):
            from pathlib import Path
            Path(target).write_bytes(b"contents")

        with patch.object(
            download_voices.urllib.request,
            "urlretrieve",
            side_effect=fake_urlretrieve,
        ) as m:
            download_voices.download("http://example/x", dest)
            m.assert_called_once()
        assert dest.exists()


class TestMain:
    def test_creates_models_dir_and_downloads_both_files(self, tmp_path, monkeypatch):
        models_dir = tmp_path / "models"
        monkeypatch.setattr(download_voices, "MODELS_DIR", str(models_dir))

        mock_download = MagicMock()
        with patch.object(download_voices, "download", mock_download):
            download_voices.main()

        assert models_dir.exists()
        assert mock_download.call_count == 2
        called_dests = [str(call.args[1].name) for call in mock_download.call_args_list]
        assert "kokoro-v1.0.onnx" in called_dests
        assert "voices-v1.0.bin" in called_dests
