"""Isolated capability-gate tests; do not call Karbon or a real database."""
import ast
import json
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

class HTTPException(Exception):
    pass

def response(body, headers=None):
    return SimpleNamespace(body=json.dumps(body).encode(), headers=headers)

class AvailabilityTests(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[1] / 'backend/main.py'
        tree = ast.parse(path.read_text())
        fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'karbon_planner_availability')
        fn.decorator_list = []
        for arg in fn.args.args:
            arg.annotation = None
        fn.args.defaults = []
        self.enabled = Mock(return_value=True)
        self.gate = Mock(return_value=response({'available': True}))
        self.credentials = Mock(return_value=('SECRET', 'SECRET', 'settings'))
        env = {'_karbon_planner_preview_enabled': self.enabled, '_karbon_pilot_availability_gate': self.gate, '_karbon_credentials': self.credentials, 'HTTPException': HTTPException, 'JSONResponse': response, 'json': json}
        exec(compile(ast.Module(body=[fn], type_ignores=[]), str(path), 'exec'), env)
        self.fn = env[fn.name]
    def invoke(self):
        result = self.fn(object(), object())
        self.assertEqual(result.headers, {'Cache-Control': 'no-store'})
        return json.loads(result.body)
    def test_disabled(self):
        self.enabled.return_value = False
        self.assertEqual(self.invoke(), {'available': False})
        self.gate.assert_not_called()
        self.credentials.assert_not_called()
    def test_unauthorised(self):
        self.gate.return_value = response({'available': False})
        self.assertEqual(self.invoke(), {'available': False})
        self.credentials.assert_not_called()
    def test_unconfigured(self):
        self.credentials.side_effect = HTTPException()
        self.assertEqual(self.invoke(), {'available': False})
    def test_enabled_no_secret_returned(self):
        self.assertEqual(self.invoke(), {'available': True})
        self.credentials.assert_called_once()

if __name__ == '__main__':
    unittest.main()
