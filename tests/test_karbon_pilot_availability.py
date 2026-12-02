"""Availability gate: existing session, explicit pilot membership, no timer mutation."""
import json
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import database
import main
import models
from test_single_active_instance import _seed_user


def test_karbon_pilot_availability(monkeypatch):
    db = database.SessionLocal()
    try:
        db.info['skip_tenant_scope'] = True
        tenant, user, member = _seed_user(db, 'karbon_pilot')
        other_tenant, other_user, other_member = _seed_user(db, 'karbon_other')
        now = datetime.utcnow()
        db.add_all([
            models.Session(tenant_id=tenant.id, token='pilot-test-token', user_id=user.id,
                           member_id=member.id, instance_id='pilot-instance', last_seen_at=now),
            models.Session(tenant_id=other_tenant.id, token='pilot-other-token', user_id=other_user.id,
                           member_id=other_member.id, instance_id='pilot-other-instance', last_seen_at=now),
        ])
        db.commit()
        allowlist = f'{tenant.id}:{member.id}'
        monkeypatch.delenv('CLOCKBOOK_KARBON_PILOT_ENABLED', raising=False)
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST', allowlist)
        client = TestClient(main.app)
        path = '/api/auth/karbon-pilot-availability'
        headers = {'Authorization': 'Bearer pilot-test-token', 'X-ClockBook-Instance': 'pilot-instance'}
        assert client.get(path).status_code == 401
        assert client.get(path, headers=headers).json() == {'protocol': 1, 'available': False, 'reason': 'pilot_disabled'}
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED', '1')
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST', '')
        assert client.get(path, headers=headers).json()['reason'] == 'not_authorised'
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST', allowlist)
        assert client.get(path, headers={'Authorization':'Bearer pilot-other-token',
            'X-ClockBook-Instance':'pilot-other-instance'}).json()['available'] is False
        assert client.get(path, headers={'Authorization':'Bearer pilot-test-token'}).json()['available'] is False
        assert client.get(path, headers={**headers, 'X-ClockBook-Instance':'wrong'}).status_code == 401
        response = client.get(path, headers=headers)
        assert response.json() == {'protocol': 1, 'available': True, 'reason': 'available'}
        assert response.headers['cache-control'] == 'no-store'
        db.expire_all()
        session = db.get(models.Session, 'pilot-test-token')
        assert session.last_seen_at == now  # no renewal by the extension
        session.last_seen_at = datetime.utcnow() - timedelta(seconds=80)
        db.commit()
        assert client.get(path, headers=headers).json()['reason'] == 'stale_heartbeat'
        session.last_seen_at = datetime.utcnow() + timedelta(seconds=30)
        db.commit()
        assert client.get(path, headers=headers).json()['available'] is False
        session.last_seen_at = datetime.utcnow()
        session.instance_id = None
        db.commit()
        assert client.get(path, headers=headers).json()['available'] is False
        session.instance_id = 'pilot-instance'
        db.commit()
        assert client.get(path, headers=headers).json()['available'] is True
        assert client.get(path, headers=headers).json()['available'] is True
        assert client.get(path, headers=headers).status_code == 429
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','0')
        assert client.get(path, headers=headers).json()['available'] is False
        db.delete(session); db.commit()
        assert client.get(path, headers=headers).status_code == 401
    finally:
        db.close()
