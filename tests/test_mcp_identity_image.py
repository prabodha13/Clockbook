"""Regression for the MCP identity image's complete backend import closure.

Stage exactly the flat Python COPY directives from the Dockerfile, rather
than importing from the source tree where missing image files are invisible.
"""
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
DOCKERFILE = ROOT / "mcp_gateway" / "Identity.Dockerfile"


def image_python_sources():
    sources = set()
    for line in DOCKERFILE.read_text().splitlines():
        tokens = shlex.split(line, comments=True)
        if not tokens or tokens[0] != "COPY" or tokens[-1] != "./":
            continue
        for pattern in tokens[1:-1]:
            if pattern.startswith("backend/"):
                sources.update(path for path in ROOT.glob(pattern)
                               if path.is_file() and path.suffix == ".py")
    return sources


class ImageLayoutTests(unittest.TestCase):
    def test_all_backend_python_modules_packaged(self):
        expected = set((ROOT / "backend").glob("*.py"))
        actual = image_python_sources()
        self.assertTrue(expected)
        self.assertEqual(actual, expected, f"Missing image modules: {expected - actual}")

    def test_isolated_image_imports_and_routes(self):
        # Explicit test config uses an in-memory DB. No real credentials,
        # network connections, schema setup or core app lifespan is needed.
        with tempfile.TemporaryDirectory() as staged:
            for source in image_python_sources():
                shutil.copy2(source, Path(staged) / source.name)
            env = {k: v for k, v in os.environ.items()
                   if not k.startswith(("CLOCKBOOK_", "GOOGLE_", "KARBON_", "RESEND_", "SLACK_", "PYTHON"))}
            env["DATABASE_URL"] = "sqlite:///:memory:"
            result = subprocess.run(
                [sys.executable, "-I", "-c", """
import os, sys
sys.path.insert(0, os.getcwd())
from mcp_phase1_identity import Config, create_app
cfg = Config('https://issuer.example', 'https://mcp.example/mcp', 'client',
             'https://issuer.example/introspect', 'verifier', 'test-only', 'x'*48)
def paths(app):
    return {route.path for route in app.routes}
base = {'/health/ready', '/internal/mcp/verify'}
assert paths(create_app()) == base
assert 'main' not in sys.modules
assert paths(create_app(cfg)) == base
assert paths(create_app(cfg, read_enabled=True)) == base | {'/internal/mcp/read'}
assert paths(create_app(cfg, read_enabled=True, proposals_enabled=True)) == base | {'/internal/mcp/read', '/internal/mcp/proposal'}
# Also verify helper modules loaded lazily in operational paths are available.
import quick_switch_updates, planner_capacity, work_schedules, task_continuation, mcp_template_setup
assert all(os.path.dirname(module.__file__) == os.getcwd() for module in
           (quick_switch_updates, planner_capacity, work_schedules, task_continuation, mcp_template_setup))
"""], cwd=staged, env=env, capture_output=True, text=True, timeout=60,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
