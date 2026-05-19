FROM python:3.12-slim

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

ENV KOKORO_MODELS_DIR=/app/models

COPY server.py download_voices.py ./

# Pre-download model files into the image so first request doesn't stall.
# The volume mount in docker-compose still wins at runtime; this just
# guarantees a working baseline if the volume is empty.
RUN python download_voices.py

EXPOSE 5000

CMD ["python", "server.py"]
