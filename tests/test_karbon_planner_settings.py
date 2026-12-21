"""Isolated policy/settings tests, using actual function bodies, no Karbon requests."""
import ast
import json
import os
import unittest
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import Mock, MagicMock, patch

class HTTPException(Exception):
    def __init__(self, status, detail=''):
        super().__init__(detail); self.status_code=status
class IntegrityError(Exception): pass
class StaleDataError(Exception): pass

def get_funcs(names, env):
    path=Path(__file__).resolve().parents[1]/'backend/main.py'
    tree=ast.parse(path.read_text())
    functions=[]
    for fn in tree.body:
        if isinstance(fn,ast.FunctionDef) and fn.name in names:
            fn.decorator_list=[]
            for arg in fn.args.args: arg.annotation=None
            fn.args.defaults=[d for d in fn.args.defaults if isinstance(d,ast.Constant)]
            functions.append(fn)
    exec(compile(ast.Module(body=functions,type_ignores=[]),str(path),'exec'),env)
    return env

def row(enabled=True, ids=None, binding='bound', version=2):
    return NS(value=json.dumps({'enabled':enabled,'member_ids':ids if ids is not None else ['m1'],'credential_binding':binding}),version=version)

def settings_view(**overrides):
    return dict(ready=True, members=[{'id':'m1'},{'id':'m2'}],
                allow_status_changes=False, allow_submit_close=False,
                record_completion_notes=False, native_automations_enabled=True,
                ) | overrides

class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.member=NS(id='m1',tenant_id='t1',role='super_admin',pod_id=None)
        self.db=Mock(); self.saved=Mock(return_value=row())
        self.public=Mock(return_value=True); self.binding=Mock(return_value='bound')
        self.permission=Mock();self.view=Mock(return_value=settings_view())
        self.planner=Mock();self.snapshot_model=MagicMock()
        self.env=get_funcs({'_karbon_planner_policy','_karbon_planner_preview_enabled','_require_karbon_planner_manager','_require_karbon_planner_settings_manager','save_karbon_planner_settings'},dict(os=os,json=json,HTTPException=HTTPException,IntegrityError=IntegrityError,StaleDataError=StaleDataError,PERMISSION_MANAGE_INTEGRATIONS='manage_integrations',PERMISSION_MANAGE_KARBON_PLANNER='manage_karbon_planner',KARBON_PLANNER_POLICY_KEY='karbon_planner_policy',_karbon_planner_policy_row=self.saved,_karbon_pilot_dynamic_mode=self.public,_karbon_planner_credential_binding=self.binding,_require_delegated_admin_permission=self.permission,_karbon_planner_settings_view=self.view,models=NS(TenantSetting=NS,KarbonPlannerSnapshot=self.snapshot_model),planner=self.planner,JSONResponse=lambda data,headers:data))
        self.enabled=self.env['_karbon_planner_preview_enabled'];self.save=self.env['save_karbon_planner_settings']
        self.switch=patch.dict(os.environ,{'CLOCKBOOK_KARBON_PILOT_ENABLED':'1','CLOCKBOOK_KARBON_PLANNER_PREVIEW_TENANTS':'ignored'});self.switch.start();self.addCleanup(self.switch.stop)
    def test_missing_policy_defaults_off(self):
        self.saved.return_value=None; self.assertFalse(self.enabled(self.member,self.db))
    def test_enabled_for_selected_employee(self):
        self.assertTrue(self.enabled(self.member,self.db));self.saved.assert_called_with(self.db,'t1')
    def test_unselected_employee_denied(self):
        self.member.id='m3';self.assertFalse(self.enabled(self.member,self.db))
    def test_disabled_policy_denied(self):
        self.saved.return_value=row(enabled=False);self.assertFalse(self.enabled(self.member,self.db))
    def test_legacy_preview_env_cannot_enable(self):
        os.environ['CLOCKBOOK_KARBON_PLANNER_PREVIEW_TENANTS']='t1';self.saved.return_value=None;self.assertFalse(self.enabled(self.member,self.db))
    def test_missing_public_approval_denied(self):
        self.public.return_value=False;self.assertFalse(self.enabled(self.member,self.db))
    def test_kill_switch_denied(self):
        os.environ['CLOCKBOOK_KARBON_PILOT_ENABLED']='0';self.assertFalse(self.enabled(self.member,self.db))
    def test_rotated_credentials_denied(self):
        self.binding.return_value='new';self.assertFalse(self.enabled(self.member,self.db))
    def test_disconnected_denied(self):
        self.binding.side_effect=HTTPException(503);self.assertFalse(self.enabled(self.member,self.db))
    def test_malformed_policy_denied(self):
        self.saved.return_value=NS(value='{"enabled":true,"member_ids":"m1"}');self.assertFalse(self.enabled(self.member,self.db))
    def test_pod_admin_cannot_disable_workspace(self):
        self.member.role='admin';self.member.pod_id='p1'
        with self.assertRaises(HTTPException) as e:self.save({'enabled':False,'member_ids':[],'version':2},self.member,self.db)
        self.assertEqual(e.exception.status_code,403);self.db.commit.assert_not_called()
    def test_settings_uses_separate_permission(self):
        self.env['_require_karbon_planner_settings_manager'](self.member)
        self.permission.assert_called_once_with(self.member,'manage_karbon_planner')
    def test_unrestricted_delegate_can_save(self):
        self.member.role='admin'
        self.save({'enabled':True,'member_ids':['m1','m2'],'version':2,'allow_status_changes':True},self.member,self.db)
        self.assertTrue(json.loads(self.saved.return_value.value)['allow_status_changes'])
    def test_delegate_cannot_change_native_automations(self):
        self.member.role='admin'
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['m1'],'version':2,'native_automations_enabled':False},self.member,self.db)
        self.assertEqual(e.exception.status_code,403);self.db.commit.assert_not_called()
    def test_pod_membership_preserves_other_pods_and_super_admin(self):
        self.member.role='admin';self.member.pod_id='p1';self.saved.return_value=row(ids=['m1','other-pod','super'])
        self.save({'enabled':True,'member_ids':['m2'],'version':2},self.member,self.db)
        data=json.loads(self.saved.return_value.value)
        self.assertEqual(data['member_ids'],['m2','other-pod','super']);self.assertEqual(data['credential_binding'],'bound')
        self.snapshot_model.member_id.in_.assert_called_once_with({'m1'})
    def test_pod_cannot_change_write_permissions(self):
        self.member.role='admin';self.member.pod_id='p1'
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['m1'],'version':2,'allow_status_changes':True},self.member,self.db)
        self.assertEqual(e.exception.status_code,403);self.db.commit.assert_not_called()
    def test_pod_cannot_reapprove_rotated_credentials(self):
        self.member.role='admin';self.member.pod_id='p1';self.binding.return_value='rotated'
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['m1','m2'],'version':2},self.member,self.db)
        self.assertEqual(e.exception.status_code,409);self.db.commit.assert_not_called()
    def test_pod_cannot_add_outside_scope(self):
        self.member.role='admin';self.member.pod_id='p1'
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['other-pod'],'version':2},self.member,self.db)
        self.assertEqual(e.exception.status_code,403);self.db.commit.assert_not_called()

    def test_demo_admin_with_no_pod_can_save_workspace_settings(self):
        self.save({'enabled':True,'member_ids':['m2'],'version':2,'allow_status_changes':True},self.member,self.db,demo_admin=True)
        self.assertTrue(json.loads(self.saved.return_value.value)['allow_status_changes'])
        self.view.assert_called_with(self.db,self.member,True)

    def test_demo_admin_cannot_change_native_automations(self):
        with self.assertRaises(HTTPException) as e:
            self.save({'enabled':True,'member_ids':['m1'],'version':2,'native_automations_enabled':False},self.member,self.db,demo_admin=True)
        self.assertEqual(e.exception.status_code,403)
        self.db.commit.assert_not_called()

    def test_demo_pod_admin_cannot_change_workspace_policy(self):
        self.member.pod_id='p1'
        with self.assertRaises(HTTPException) as e:
            self.save({'enabled':False,'member_ids':[],'version':2},self.member,self.db,demo_admin=True)
        self.assertEqual(e.exception.status_code,403)
        self.db.commit.assert_not_called()

    def test_demo_pod_admin_preserves_other_memberships(self):
        self.member.pod_id='p1'
        self.saved.return_value=row(ids=['m1','other-pod','owner'])
        self.save({'enabled':True,'member_ids':['m2'],'version':2},self.member,self.db,demo_admin=True)
        self.assertEqual(json.loads(self.saved.return_value.value)['member_ids'],['m2','other-pod','owner'])

    def test_demo_scope_matches_ordinary_admin_and_hides_owner(self):
        members=[NS(id='m1',name='Employee 1',role='member',pod_id='p1'),
                 NS(id='m2',name='Employee 2',role='admin',pod_id='p2'),
                 NS(id='owner',name='Owner',role='super_admin',pod_id='p1')]
        self.saved.return_value=row(ids=['m1','m2','owner'])
        self.db.query.return_value.filter.return_value.order_by.return_value.all.return_value=members
        view=get_funcs({'_karbon_planner_settings_view'},dict(
            self.env,models=NS(Member=MagicMock())))['_karbon_planner_settings_view']
        owner=view(self.db,self.member)
        self.assertTrue(owner['can_manage_native_automations'])
        self.assertEqual(owner['member_ids'],['m1','m2','owner'])
        for pod,expected in [(None,['m1','m2']),('p1',['m1'])]:
            self.member.pod_id=pod
            demo=view(self.db,self.member,True)
            admin=view(self.db,NS(role='admin',pod_id=pod,tenant_id='t1'))
            self.assertEqual(demo,admin)
            self.assertEqual(demo['member_ids'],expected)
            self.assertEqual([m['id'] for m in demo['members']],expected)
            self.assertFalse(demo['can_manage_native_automations'])
            self.assertEqual(demo['can_manage_workspace_policy'],pod is None)

    def test_out_of_scope_member_denied(self):
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['other-tenant'],'version':2},self.member,self.db)
        self.assertEqual(e.exception.status_code,403);self.db.commit.assert_not_called()
    def test_stale_settings_denied(self):
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['m1'],'version':1},self.member,self.db)
        self.assertEqual(e.exception.status_code,409);self.db.commit.assert_not_called()
    def test_enable_requires_ready(self):
        self.view.return_value=settings_view(ready=False,members=[{'id':'m1'}])
        with self.assertRaises(HTTPException) as e:self.save({'enabled':True,'member_ids':['m1'],'version':2},self.member,self.db)
        self.assertEqual(e.exception.status_code,409);self.db.commit.assert_not_called()
    def test_save_policy(self):
        self.save({'enabled':True,'member_ids':['m2','m1'],'version':2},self.member,self.db)
        self.assertEqual(json.loads(self.saved.return_value.value),{'enabled':True,'member_ids':['m1','m2'],'credential_binding':'bound','allow_status_changes':False,'allow_submit_close':False,'record_completion_notes':False,'native_automations_enabled':True});self.db.commit.assert_called_once()
        self.planner.lock_native_policy.assert_called_once_with(self.db,'t1')
        self.db.query.return_value.filter_by.assert_called_once_with(tenant_id='t1')
        self.db.query.return_value.filter_by.return_value.filter.return_value.delete.assert_called_once_with(synchronize_session=False)
    def test_disable_without_karbon_access(self):
        self.view.return_value=settings_view(ready=False,members=[{'id':'m1'}])
        self.save({'enabled':False,'member_ids':['m1'],'version':2},self.member,self.db)
        self.assertFalse(json.loads(self.saved.return_value.value)['enabled']);self.db.commit.assert_called_once()
    def test_new_row_tenant_scoped(self):
        self.saved.return_value=None; self.save({'enabled':True,'member_ids':['m1'],'version':0},self.member,self.db)
        self.assertEqual(self.db.add.call_args.args[0].tenant_id,'t1')
    def test_delegated_admin_cannot_modify_super_admin_policy(self):
        self.member.role='admin';self.saved.return_value=row(ids=['super']);
        with self.assertRaises(HTTPException) as e:self.save({'enabled':False,'member_ids':[],'version':2},self.member,self.db)
        self.assertEqual(e.exception.status_code,403)

    def test_existing_write_and_native_settings_preserved(self):
        self.view.return_value=settings_view(allow_status_changes=True,allow_submit_close=True,record_completion_notes=True,native_automations_enabled=False)
        self.save({'enabled':True,'member_ids':['m1'],'version':2},self.member,self.db)
        data=json.loads(self.saved.return_value.value)
        self.assertTrue(data['allow_status_changes'])
        self.assertTrue(data['allow_submit_close'])
        self.assertTrue(data['record_completion_notes'])
        self.assertFalse(data['native_automations_enabled'])

    def test_invalid_native_setting_denied(self):
        with self.assertRaises(HTTPException) as e:
            self.save({'enabled':True,'member_ids':['m1'],'version':2,'native_automations_enabled':'false'},self.member,self.db)
        self.assertEqual(e.exception.status_code,422)
        self.db.commit.assert_not_called()

if __name__=='__main__': unittest.main()
