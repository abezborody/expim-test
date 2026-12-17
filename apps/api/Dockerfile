FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.8.10 /uv /usr/local/bin/uv

WORKDIR /app/apps/api
ENV PATH="/app/apps/api/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY apps/api/pyproject.toml apps/api/uv.lock ./
RUN uv sync --locked --no-dev --no-cache

COPY apps/api/app ./app
COPY docs/fixtures/demo.json /app/docs/fixtures/demo.json
RUN useradd --system --no-create-home expim \
    && install -d -o expim -g expim /data

USER expim
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
