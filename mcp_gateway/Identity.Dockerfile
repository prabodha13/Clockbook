FROM python:3.12-slim
WORKDIR /app
ENV CLOCKBOOK_DB_POOL_SIZE=2 CLOCKBOOK_DB_MAX_OVERFLOW=1 CLOCKBOOK_DB_POOL_TIMEOUT_SECONDS=5
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/database.py backend/models.py backend/mcp_phase1_identity.py backend/mcp_phase1_grants.py backend/mcp_phase1_policy.py backend/mcp_phase1_preflight.py ./
RUN useradd --create-home --uid 10001 mcpidentity
USER mcpidentity
CMD ["sh", "-c", "uvicorn mcp_phase1_identity:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log --limit-concurrency 16 --timeout-keep-alive 5"]
