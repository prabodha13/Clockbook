"""The weekly board exposes the existing group return action, not a task delete."""
import database
import models
from test_karbon_planner_combined import kp


def test_board_key_returns_whole_group(kp):
    created = kp.plan([kp.template_task, kp.template_task2], day=kp.future)
    assert created.status_code == 201, created.text
    ids = {t['id'] for t in created.json()}
    board = kp.api.get('/api/planner', headers=kp.headers).json()
    group = next(w for w in board['work_items'] if w.get('source') == 'karbon')
    assert group['karbon_work_key'] == kp.work
    assert {t['task_id'] for t in group['tasks']} == ids
    returned = kp.api.post('/api/integrations/karbon/planner-return', headers=kp.headers,
                           json={'work_key': group['karbon_work_key']})
    assert returned.status_code == 200, returned.text
    assert set(returned.json()['returned_task_ids']) == ids
    assert kp.counts() == (0, 0, 0)
    assert kp.row['PrimaryStatus'] == 'Ready To Start'
    assert not kp.preview().json()['items'][0]['already_planned']


def test_board_key_withheld_after_reassignment(kp):
    created = kp.plan([kp.template_task, kp.template_task2])
    assert created.status_code == 201, created.text
    with database.SessionLocal() as db:
        db.info['tenant_id'] = kp.tenant
        other = models.Member(tenant_id=kp.tenant, name='Other owner', email='other-owner@example.com', role='member')
        db.add(other); db.flush()
        task = db.get(models.TaskInstance, created.json()[0]['id'])
        task.owner_id = other.id
        db.commit()
    board = kp.api.get('/api/planner', headers=kp.headers).json()
    group = next(w for w in board['work_items'] if w.get('source') == 'karbon')
    assert group['karbon_work_key'] is None
    returned = kp.api.post('/api/integrations/karbon/planner-return', headers=kp.headers, json={'work_key': kp.work})
    assert returned.status_code == 409
    assert kp.counts() == (2, 2, 1)
