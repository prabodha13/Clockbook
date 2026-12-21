FROM python:3.12-slim
WORKDIR /app
ENV CLOCKBOOK_DB_POOL_SIZE=2 CLOCKBOOK_DB_MAX_OVERFLOW=1 CLOCKBOOK_DB_POOL_TIMEOUT_SECONDS=5
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
# The gated MCP read/write adapters import shared ClockBook backend helpers.
# Keep all top-level Python modules together so new helper imports cannot be
# omitted from this image. Do not copy frontend builds, local databases,
# credentials, migrations or other backend artifacts.
COPY backend/*.py ./
RUN useradd --create-home --uid 10001 mcpidentity
USER mcpidentity
CMD ["sh", "-c", "uvicorn mcp_phase1_identity:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log --limit-concurrency 16 --timeout-keep-alive 5"]
