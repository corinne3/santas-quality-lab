# Santa's Quality Lab — game + LangGraph elves in one small image.
# Ollama runs outside the container (on the host or as a compose service);
# without it the elves fall back to the deterministic fake model, so the game always works.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 PORT=8000 \
    OLLAMA_HOST=http://host.docker.internal:11434 \
    SQL_CHECKPOINTS=/data/checkpoints.sqlite

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY lab ./lab
COPY web ./web

RUN useradd --create-home elf && mkdir -p /data && chown elf /data
USER elf
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["python", "-m", "lab.server"]
