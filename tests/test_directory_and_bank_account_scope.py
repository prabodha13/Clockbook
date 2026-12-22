"""Least-privilege directory responses and client tenant validation."""
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import TypeAdapter

import database
import main
import models
import schemas
from test_additional_admin_permissions import _tenant, _member


def test_staff_directory_minimal_and_admin_scope():
    with database.SessionLocal() as db:
        tenant = _tenant(db, "directory-minimal")
        p1, p2 = models.Pod(name="A"), models.Pod(name="B")
        db.add_all([p1, p2])
        db.commit()
        staff = _member(db, tenant.id, "directory-staff@example.com", "member", p1.id)
        admin = _member(db, tenant.id, "directory-admin@example.com", "admin", p1.id)
        other = _member(db, tenant.id, "directory-other@example.com", "member", p2.id)
        hidden = _member(db, tenant.id, "directory-hidden@example.com", "super_admin", p1.id)
        foreign_tenant = _tenant(db, "directory-foreign")
        foreign = _member(db, foreign_tenant.id, "directory-foreign@example.com")
        foreign_id = foreign.id
        db.info["tenant_id"] = tenant.id
        db.info["actor_member_id"] = staff.id
        other.slack_email = "private@example.com"
        other.weekly_capacity_hours = 17
        admin.additional_permissions = [main.PERMISSION_ASSIGN_PODS_ACROSS_PODS]
        db.commit()
        adapter = TypeAdapter(list[schemas.MemberOut | schemas.MemberDirectoryOut])
        def rows(actor):
            raw = main.list_members(current_member=actor, db=db)
            return {r["id"]: r for r in adapter.dump_python(adapter.validate_python(raw), mode="json")}
        staff_rows = rows(staff)
        assert set(staff_rows) == {staff.id, admin.id, other.id}
        assert staff_rows[staff.id]["weekly_capacity_hours"] == staff.weekly_capacity_hours
        for colleague in (admin, other):
            limited = staff_rows[colleague.id]
            assert limited["profile_limited"] is True
            assert limited["email"] == colleague.email
            for private in ("additional_permissions", "weekly_capacity_hours", "slack_email", "notification_channel", "timezone_name", "google_calendar_connected"):
                assert private not in limited
        admin_rows = rows(admin)
        assert hidden.id not in admin_rows and foreign_id not in admin_rows
        assert admin_rows[staff.id]["weekly_capacity_hours"] == staff.weekly_capacity_hours
        assert admin_rows[other.id]["profile_limited"] is True
        assert admin_rows[other.id]["version"] == other.version
        assert "weekly_capacity_hours" not in admin_rows[other.id]
        assert set(rows(hidden)) == {staff.id, admin.id, other.id, hidden.id}
        # Cross-pod permission can update assignments without returning private settings.
        updated = main.update_member_pod(other.id, schemas.MemberPodUpdate(pod_id=p2.id, expected_version=other.version), current_member=admin, db=db)
        assert isinstance(updated, schemas.MemberDirectoryOut)
        # Hidden or foreign IDs cannot bypass a colleague selector using the API.
        for target_id in (hidden.id, foreign_id):
            with pytest.raises(HTTPException) as error:
                main._calendar_attendee_emails(SimpleNamespace(attendee_member_ids=[target_id], external_emails=[]), staff, db)
            assert error.value.status_code == 404
            with pytest.raises(HTTPException) as error:
                main.quick_meeting_availability({"attendee_member_ids": [target_id]}, current_member=staff, db=db)
            assert error.value.status_code == 403
        assert main._calendar_attendee_emails(SimpleNamespace(attendee_member_ids=[other.id], external_emails=[]), staff, db) == [other.email]


def test_bank_account_parent_must_belong_to_authenticated_tenant():
    with database.SessionLocal() as db:
        tenant = _tenant(db, "bank-parent-scope")
        staff = _member(db, tenant.id, "bank-parent@example.com")
        client = models.Client(tenant_id=tenant.id, name="Own client", code="OWN")
        db.add(client)
        db.commit()
        other_tenant = _tenant(db, "bank-parent-foreign")
        foreign = models.Client(tenant_id=other_tenant.id, name="Foreign client", code="FOREIGN")
        db.add(foreign)
        db.commit()
        foreign_id = foreign.id
        db.info["tenant_id"] = tenant.id
        db.info["actor_member_id"] = staff.id
        for client_id in (foreign_id, "missing-client"):
            with pytest.raises(HTTPException) as error:
                main.create_bank_account(schemas.BankAccountCreate(client_id=client_id, name="Bank"), current_member=staff, db=db)
            assert error.value.status_code == 404
        assert db.query(models.BankAccount).filter_by(tenant_id=tenant.id).count() == 0
        with pytest.raises(HTTPException) as error:
            main.create_bank_account(schemas.BankAccountCreate(client_id=client.id, name="  "), current_member=staff, db=db)
        assert error.value.status_code == 400
        bank = main.create_bank_account(schemas.BankAccountCreate(client_id=client.id, name=" Bank "), current_member=staff, db=db)
        assert bank.tenant_id == tenant.id and bank.client_id == client.id and bank.name == "Bank"
