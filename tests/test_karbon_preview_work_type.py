from test_karbon_planner_combined import kp


def test_preview_and_cached_snapshot_preserve_work_type(kp):
    first = kp.preview().json()
    assert first['items'][0]['work_type'] == 'Bookkeeping'
    calls = len(kp.calls)
    cached = kp.preview().json()
    assert cached['cached'] and cached['items'][0]['work_type'] == 'Bookkeeping'
    assert len(kp.calls) == calls


def test_work_type_optional_and_not_used_for_eligibility(kp):
    kp.row.pop('WorkType')
    assert kp.preview().json()['items'][0]['work_type'] == ''
    kp.row['WorkType'] = 'x' * 161
    assert kp.preview(refresh=True).json()['items'][0]['work_type'] == ''
