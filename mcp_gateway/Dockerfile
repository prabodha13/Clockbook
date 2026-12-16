FROM python:3.12-slim
WORKDIR /app
COPY mcp_gateway/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY mcp_gateway/server.py mcp_gateway/verification.py mcp_gateway/identity_endpoint.py mcp_gateway/live_smoke.py mcp_gateway/read_transport.py mcp_gateway/read_tools.py ./
COPY backend/mcp_phase2_contracts.py backend/mcp_write_contracts.py ./
COPY mcp_gateway/proposal_tools.py mcp_gateway/proposal_transport.py ./
RUN useradd --create-home --uid 10001 mcp
USER mcp
CMD ["python", "server.py"]
