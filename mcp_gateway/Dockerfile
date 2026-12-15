FROM python:3.12-slim
WORKDIR /app
COPY mcp_gateway/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY mcp_gateway/server.py mcp_gateway/verification.py mcp_gateway/live_smoke.py ./
RUN useradd --create-home --uid 10001 mcp
USER mcp
CMD ["python", "server.py"]
