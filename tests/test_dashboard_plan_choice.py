from datetime import datetime
import main, schemas, models
from test_unsubmitted_task_client_correction import setup_correction

def test_dashboard_planning_choice_and_legacy(setup_correction):
    db, staff, admin, sa, client, *_ = setup_correction
    staff.timezone_name = 'Asia/Colombo'
    db.commit()
    def create(**kw):
        return main.create_task(schemas.TaskCreate(client_id=client.id,name='Planning choice',**kw),staff,db)
    legacy = create()
    immediate = create(plan_for_later=False)
    later = create(plan_for_later=True)
    assert legacy.execution_date is None and legacy.plan_for_later is False
    assert immediate.execution_date == main._utc_naive_to_local(datetime.utcnow(),staff).date()
    assert immediate.plan_for_later is False
    assert later.execution_date is None and later.plan_for_later is True
    assert all(t.status == 'todo' and t.segments == [] for t in (legacy,immediate,later))
    assert schemas.TaskOut.model_validate(later).plan_for_later is True
    main.move_workweek(schemas.WorkweekMove(task_ids=[later.id],expected_owner_id=staff.id,execution_date=immediate.execution_date),staff,db)
    assert later.execution_date == immediate.execution_date and later.segments == []
    assert later.plan_for_later is False
