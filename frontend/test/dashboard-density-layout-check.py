"""Browser layout smoke test for dashboard density and equal gutters.
Uses real styles and representative markup, without a live account or data.
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

src=Path(__file__).resolve().parents[1]/'src'
app=(src/'App.jsx').read_text()
for cls in ['cb-dashboard-header','cb-dashboard-greeting','cb-dashboard-toolbar','cb-dashboard-view-controls','cb-dashboard-person-picker','cb-dashboard-actions','cb-dashboard-stats','cb-dashboard-task-search']:
    assert cls in app, cls
assert 'data-tour="global-meeting" onClick={onQuickMeeting}' in app
assert 'data-tour="ad-hoc-meeting" onClick={onAdHocMeeting}' in app
css='\n'.join((src/name).read_text() for name in ['styles.css','dashboardEnhancements.css','personalUtilisation.css'])
button=lambda name,extra='':f'<button class="cb-btn {extra}">{name}</button>'
small=lambda name,extra='':button(name,'cb-btn-sm '+extra)
metric=lambda name,value: f'''<div class="cb-personal-metric"><div class="cb-personal-metric-line"><strong>{name}</strong><span>Target: 100.0%</span></div><div class="cb-personal-track"><div class="cb-personal-fill" style="width:{value}%"><strong class="cb-personal-value cb-mono">{value}% of target</strong></div></div><div class="cb-personal-metric-line cb-hint"><span>6h 09m / 8h 00m</span><span>Variance: −1h 51m</span></div><div class="cb-hint cb-utilisation-actual">Actual utilisation: {value}%</div></div>'''
body=f'''<div class="cb-root"><div class="cb-shell"><aside class="cb-sidebar cb-sidebar-collapsed"></aside><main class="cb-main">
<div class="cb-topbar" style="gap:16px;min-height:70px;padding-block:10px"><div class="cb-tracking" style="min-height:48px;padding:7px 10px;border-radius:10px;flex:1 1 360px;max-width:760px"><div class="cb-tracking-dot"></div><div class="cb-tracking-text" style="min-width:0;flex:1"><div class="cb-tracking-label" style="margin-bottom:2px;font-size:11.5px">Now tracking</div><div class="cb-tracking-name" style="line-height:1.25;overflow:hidden;text-overflow:ellipsis">Internal Admin (2026): Clockbook Update</div></div><div class="cb-tracking-time cb-mono" style="font-size:14px;font-weight:750;padding:0 4px">3:32:20</div><div class="cb-tracking-actions" style="gap:6px"><button class="cb-btn cb-btn-sm" style="min-width:94px;justify-content:center">Pause</button>{small('Complete','cb-btn-primary cb-btn-complete')}</div></div>
<div class="cb-user-menu" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end"><button class="cb-btn cb-btn-sm" style="min-height:34px;min-width:170px">Around Finance ▾</button><button class="cb-btn cb-btn-sm" id="meeting">Meeting</button>{small('Tour')}<button class="cb-user-btn" style="font:inherit"><span class="cb-avatar" style="background:#245c43">PM</span>Prabodha Madusanka <span class="cb-role-badge">Super Admin</span></button>{small('Log out','cb-btn-ghost')}</div></div>
<div class="cb-content" data-view="dashboard"><div class="cb-dashboard" style="position:relative"><div class="cb-page-head cb-dashboard-header"><div class="cb-dashboard-greeting"><div class="cb-page-title cb-serif">Good evening, Prabodha 🌙</div><div class="cb-page-sub">Friday, 18 December 2026</div></div><div class="cb-dashboard-toolbar"><div class="cb-dashboard-view-controls"><div class="cb-tabs cb-tabs-plain" style="margin:0"><button class="cb-tab cb-tab-plain">Everyone</button><button class="cb-tab cb-tab-plain active">Just me</button><button class="cb-tab cb-tab-plain">Team View</button></div><div class="cb-dashboard-person-picker"><input class="cb-input" placeholder="Or pick someone..."/></div></div><div class="cb-dashboard-actions"><button class="cb-btn" id="ad-hoc">Ad hoc meeting</button>{button('Learning & Development')}{button('Helper')}{button('＋ New task','cb-btn-primary')}</div></div></div>
<section class="cb-perspective is-compact"><div class="cb-perspective-line"><div class="cb-perspective-icon">☀</div><div class="cb-perspective-message"><strong>Today's Perspective</strong><span>Thoughtful preparation creates space for calm decisions later.</span></div><button class="cb-perspective-expand" aria-label="Expand today's perspective">⌄</button></div></section>
<div class="cb-stats cb-dashboard-stats">{''.join(f'<div class="cb-stat"><div class="cb-stat-num">{n}</div><div class="cb-stat-label">{label}</div></div>' for n,label in [('6h 11m','Tracked today (Prabodha)'),('6','Your tasks in progress'),('5','Submitted today'),('5','Active right now')])}</div>
<section class="cb-personal-utilisation"><div class="cb-personal-heading"><strong class="cb-personal-heading-title">⌁ My utilisation</strong><div class="cb-personal-period">{small('Today','cb-btn-primary')}{small('Week to date')}</div></div><div class="cb-personal-grid">{metric('Overall utilisation',77)}{metric('Billable utilisation',0)}</div><div class="cb-hint">Consistent utilisation and accurate time recording are expected. Unexplained gaps in working time may be subject to management review.</div></section>
<div class="cb-dashboard-task-search"><input class="cb-input" placeholder="Search client or task..."/></div>
<div class="cb-group cb-todo-grouped" id="work-list"><div class="cb-group-head cb-todo-head"><div class="cb-group-title">In progress</div><div class="cb-group-count">6</div><div class="cb-todo-controls">{small('Expand all')}{small('Collapse all')}</div></div><div class="cb-flat-list"><button class="cb-todo-disclosure cb-todo-client-head"><span class="cb-todo-disclosure-name">Abundant AI Limited</span><span class="cb-todo-count">1 task</span></button><div class="cb-todo-client-body"><div class="cb-row cb-task-row"><div class="cb-row-main"><div class="cb-row-task">Tax Registrations - Review</div><div class="cb-row-meta">Compliance Accountant · Billable: Review</div></div><span class="cb-badge">Paused</span><div class="cb-row-time">13m</div><div class="cb-row-actions">{small('▶','cb-task-action-timer')}{small('Complete','cb-task-action-complete')}</div></div></div></div></div>
</div></div></main></div></div>'''
html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style>'+body
# The pre-refinement spacing, for a like-for-like density comparison.
old_spacing='''
.cb-dashboard .cb-dashboard-header { align-items:flex-start; gap:18px; margin-bottom:18px; padding-bottom:16px; }
.cb-dashboard .cb-perspective {margin-bottom:17px;}
.cb-dashboard .cb-perspective.is-compact {padding-block:13px;}
.cb-dashboard .cb-dashboard-stats {margin:2px 0 18px;padding:12px 0;}
.cb-dashboard .cb-personal-utilisation {padding-block:12px;margin-bottom:18px;gap:8px;}
.cb-dashboard .cb-personal-heading {padding-bottom:8px;}
.cb-dashboard .cb-personal-metric {gap:5px;}
.cb-dashboard .cb-dashboard-task-search {margin:2px 0 18px;}
'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CLOCKBOOK_CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1920,'height':1080},device_scale_factor=1)
    page.set_content(html)
    size=lambda selector:page.locator(selector).first.evaluate('e=>getComputedStyle(e).fontSize')
    bounds=lambda selector:page.locator(selector).first.bounding_box()
    y=lambda selector:bounds(selector)['y']
    sizes={s:size(s) for s in ['.cb-page-title','#meeting','#ad-hoc','.cb-perspective-message','.cb-personal-value','.cb-row-task','.cb-dashboard-task-search input']}
    dims={s:(bounds(s)['width'],bounds(s)['height']) for s in ['#meeting','#ad-hoc','.cb-dashboard-task-search input','.cb-row-task']}
    after=y('#work-list')
    old=page.add_style_tag(content=old_spacing)
    page.wait_for_timeout(450)
    before=y('#work-list')
    assert before-after>=45,(before,after)
    assert all(size(s)==v for s,v in sizes.items())
    old.evaluate('e=>e.remove()')
    page.wait_for_timeout(450)
    assert abs(y('#work-list')-after)<=1
    assert all((bounds(s)['width'],bounds(s)['height'])==v for s,v in dims.items())
    print(f'Dashboard task list starts {before-after:.0f}px earlier with original font/control sizes')
    # Simulate typical viewport widths at desktop browser zoom levels, both rail states,
    # as well as narrow/mobile widths. No horizontal clipping of page actions or timer.
    for width,height in [(1920,1080),(1536,864),(1280,720),(1024,768),(760,900),(390,844)]:
        page.set_viewport_size({'width':width,'height':height})
        for collapsed in (True,False):
            page.locator('.cb-sidebar').evaluate('(e,c)=>e.classList.toggle("cb-sidebar-collapsed",c)',collapsed)
            content=bounds('.cb-content'); perspective=bounds('.cb-perspective'); top=bounds('.cb-topbar')
            gutter=26 if width>760 else 16
            assert abs(perspective['x']-content['x']-gutter)<=1,(width,collapsed,'left')
            assert abs((content['x']+content['width'])-(perspective['x']+perspective['width'])-gutter)<=1,(width,collapsed,'right')
            for selector in ['.cb-content','.cb-topbar']:
                assert page.locator(selector).evaluate('e=>e.scrollWidth<=e.clientWidth+1'),(width,collapsed,selector)
            for selector,frame in [('#meeting',top),('#ad-hoc',content)]:
                r=bounds(selector)
                assert r['x']>=frame['x']+gutter-1 and r['x']+r['width']<=frame['x']+frame['width']-gutter+1,(width,collapsed,selector,r,frame)
                assert size(selector)==sizes[selector]
    # Expanded Perspective keeps its original treatment (same font/padding/min height).
    page.set_viewport_size({'width':1536,'height':864})
    page.locator('.cb-perspective').evaluate('e=>{e.classList.remove("is-compact");e.classList.add("is-expanded")}')
    page.wait_for_timeout(450)
    assert page.locator('.cb-perspective').evaluate('e=>getComputedStyle(e).paddingTop')=='18px'
    assert page.locator('.cb-perspective').evaluate('e=>getComputedStyle(e).minHeight')=='116px'
    browser.close()
print('PASS: equal left/right gutters, responsive header, unchanged Meeting and Ad hoc meeting, compact density, original expanded Perspective')
