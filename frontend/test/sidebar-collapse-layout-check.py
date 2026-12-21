"""Exercise actual Sidebar JSX/CSS and representative page layouts in Chromium."""
from pathlib import Path
import os
import subprocess
from playwright.sync_api import sync_playwright

frontend=Path(__file__).resolve().parents[1]
app=(frontend/'src'/'App.jsx').read_text()
sidebar=app[app.index('function Sidebar('):app.index('function WorkspaceLogo(')]
assert len(sidebar)>150
seasonal=(frontend/'src'/'SeasonalCelebrations.jsx').read_text()
hat=seasonal[seasonal.index('export function SeasonalLogoHat('):seasonal.index('const storageKey =')].replace('export function','function',1)
assert 'className="cb-content" data-view={view}' in app
for selector in ['cb-learning-library-filters','cb-learning-report-filters','cb-settings-page','cb-settings-setup','cb-settings-inline-form']:
    assert f'className="{selector}"' in app
entry="""import React, {useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {Clock,LayoutDashboard,Calendar as CalendarIcon,CalendarDays,Workflow,ListTree,Building2,BarChart3,FileSpreadsheet,CheckCircle2,GraduationCap,Users,HeartHandshake,Settings,PanelLeftClose,PanelLeftOpen} from 'lucide-react';
import {readNavigation,saveNavigation} from './src/navigationMemory.js';
const userLocalClock=(date)=>({month:date.getUTCMonth()+1});
"""+hat+sidebar+"""
function Harness(){
  const staff=new URLSearchParams(location.search).get('staff')==='1';
  const scope=staff?'test-staff':'test-admin';
  const [view,setView]=useState('workweek');
  return <div className="cb-root"><div className="cb-shell">
    <Sidebar pageScope={scope} now={Date.UTC(2026,11,18,12)} timezoneName="UTC" view={view} setView={setView} isAdmin={!staff} canViewReports={!staff} alwaysShowSettings={false} karbonConnected={!staff}/>
    <main className="cb-main"><div className="cb-topbar"><span id="top-label">ClockBook test</span></div><div className="cb-content" data-view={view}><div className={'cb-page'+(view==='insights'?' cb-insights-content':'')}>
      <div className="cb-page-head"><div className="cb-page-title cb-serif">{view==='workweek'?'Planner':view==='dashboard'?'Good evening, Prabodha':view}</div><button id="page-action" className="cb-btn cb-btn-primary">New task</button></div>
      {view==='dashboard' && <><div className="cb-personal-utilisation"><div className="cb-personal-heading"><strong>My utilisation</strong><button className="cb-btn cb-btn-sm">Today</button></div><div className="cb-personal-grid">{['Overall utilisation','Billable utilisation'].map(label=><div className="cb-personal-metric" key={label}><div className="cb-personal-metric-line"><strong>{label}</strong><span>Target: 100%</span></div><div className="cb-personal-track"><div className="cb-personal-fill" style={{width:'73%'}}><strong className="cb-personal-value cb-mono">73.2% of target</strong></div></div></div>)}</div></div>
      <div style={{maxWidth:460,marginBottom:18}}><input id="task-search" className="cb-input" placeholder="Search client or task"/></div>
      <div className="cb-flat-list"><div className="cb-row cb-task-row"><div className="cb-row-main"><div className="cb-row-task">Bookkeeping review</div><div className="cb-row-meta">Bookkeeper · Billable: Bookkeeping & VAT</div></div><span className="cb-badge">Paused</span><span className="cb-row-time">13m</span><div className="cb-row-actions"><button className="cb-icon-btn cb-task-action-timer">▶</button><button id="complete-task" className="cb-btn cb-btn-sm cb-task-action-complete">Complete</button></div></div></div></>}
      {view==='templates' && <><form className="cb-tmpl-card" style={{padding:16}}><div className="cb-field-row"><div className="cb-field"><label className="cb-label">Field</label><input className="cb-input"/></div><div className="cb-field"><label className="cb-label">Template name</label><input className="cb-input"/></div></div></form><div className="cb-tmpl-card" id="template-list"><div className="cb-tmpl-head"><span>Standard bookkeeping</span><span>8 tasks</span></div><div className="cb-tmpl-task-block"><div className="cb-tmpl-task-row"><input className="cb-input" defaultValue="Bank reconciliation"/><select className="cb-select"><option>Bookkeeper</option></select><select className="cb-select"><option>Bookkeeping & VAT</option></select><button className="cb-icon-btn">+</button></div></div></div></>}
      {view==='learning' && <><div style={{padding:14,border:'1px solid var(--line)',marginBottom:14}}><div className="cb-learning-library-filters"><div><label className="cb-label">Keyword search</label><input className="cb-input" placeholder="Search topic or what was learned"/></div><div><label className="cb-label">Major Category</label><select className="cb-select"><option>All categories</option></select></div></div></div><div style={{padding:14,border:'1px solid var(--line)',marginBottom:14}}><div className="cb-learning-report-filters">{['From','To','Person','Category','Keyword'].map(label=><div key={label}><label className="cb-label">{label}</label><input className="cb-input"/></div>)}</div></div><div className="cb-table-wrap" id="learning-list"><table className="cb-table" style={{tableLayout:'fixed',minWidth:1430,width:'100%'}}><thead><tr>{['Person','Date','Duration','Category','Topic','What I learned','TDM references','Article references'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody><tr><td>Example employee</td><td>18 Dec</td><td>1h</td><td>Bookkeeping</td><td>Reconciliation</td><td>Learning record</td><td>-</td><td>-</td></tr></tbody></table></div></>}
      {view==='settings' && <div className="cb-settings-page">
        <div className="cb-tmpl-card" id="settings-card"><div className="cb-tmpl-head">Workspace settings</div><div style={{padding:'12px 16px'}}>
          <div className="cb-field" style={{maxWidth:460}}><label className="cb-label">Example settings field</label><input className="cb-input" id="settings-field"/></div>
          <form className="cb-settings-form-row cb-settings-workspace-form" style={{maxWidth:820}}>{['Workspace name','Slug'].map(label=><div key={label}><label className="cb-label">{label}</label><input className="cb-input"/></div>)}<button className="cb-btn" type="button">Create workspace</button></form>
        </div></div>
        <div className="cb-tmpl-card"><div className="cb-settings-setup" style={{padding:'12px 16px'}}>{['Roles','Task types','Tracked numbers'].map((label,i)=><div key={label} className={'cb-settings-setup-column'+(i===1?' cb-settings-task-types':'')}><div className="cb-label">{label}</div><div className="cb-client-account-row"><div>Long example setting with a lengthy readable description</div><button className="cb-btn cb-btn-sm" type="button">Period settings</button></div><form className="cb-settings-inline-form"><input className="cb-input"/><button className="cb-btn cb-btn-sm" type="button">Add</button></form></div>)}</div></div>
      </div>}
    </div></div></main>
  </div></div>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
"""
js=subprocess.run(['node','-e',"""const esbuild=require('esbuild'),fs=require('fs');
const r=esbuild.buildSync({stdin:{contents:fs.readFileSync(0,'utf8'),resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'\"production\"'}});
process.stdout.write(r.outputFiles[0].text);"""], input=entry,text=True,cwd=frontend,capture_output=True,check=True).stdout
css='\n'.join((frontend/'src'/name).read_text() for name in ['styles.css','personalUtilisation.css','workweek.css','workweekCalendar.css','seasonalCelebrations.css'])
html='<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><div id="root"></div><script>'+js.replace('</script','<\\/script')+'</script>'
url='http://clockbook.test/'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CLOCKBOOK_CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':900},device_scale_factor=1)
    page.route(url+'**',lambda r:r.fulfill(content_type='text/html',body=html))
    page.goto(url)
    collapse=page.get_by_role('button',name='Collapse sidebar')
    expand=page.get_by_role('button',name='Expand sidebar')
    bar=page.locator('.cb-sidebar')
    main=page.locator('.cb-main')
    get_width=lambda x:x.bounding_box()['width']
    # Fresh navigation scope starts compact (one manual expansion only).
    expand.wait_for()
    assert get_width(bar)==64
    assert page.locator('.cb-nav-label').count()==0
    assert expand.bounding_box()['y']>page.locator('.cb-nav').bounding_box()['y']
    assert expand.bounding_box()['y']+expand.bounding_box()['height']>=880-1
    expand.click()
    collapse.wait_for()
    assert get_width(bar)==208
    color=lambda selector,property:page.locator(selector).first.evaluate('(e,p)=>getComputedStyle(e)[p]',property)
    assert color('.cb-sidebar','backgroundColor')=='rgb(255, 255, 255)'
    assert color('.cb-brand-mark','backgroundColor')=='rgb(36, 92, 67)'
    assert page.locator('.cb-nav-label').count()==13
    brand=page.locator('.cb-brand-name').bounding_box()
    toggle=collapse.bounding_box()
    nav=page.locator('.cb-nav').bounding_box()
    assert brand['y']+brand['height']<toggle['y'] and nav['y']+nav['height']<=toggle['y'],(brand,toggle,nav)
    assert toggle['y']+toggle['height']>=879
    old_main=get_width(main)
    collapse.click()
    assert get_width(bar)==64 and get_width(main)==old_main+144
    assert expand.bounding_box()['y']+expand.bounding_box()['height']>=879
    assert color('.cb-sidebar','backgroundColor')=='rgb(36, 92, 67)'
    assert color('.cb-brand-mark','backgroundColor')=='rgb(255, 255, 255)'
    assert color('.cb-brand-mark','color')=='rgb(36, 92, 67)'
    logo=page.locator('.cb-brand-mark').bounding_box()
    hat_rect=page.locator('.cb-season-logo-hat').bounding_box()
    assert hat_rect['y']>=0 and hat_rect['y']<logo['y'] and hat_rect['width']>20
    assert logo['x']>=0 and logo['width']==26 and logo['height']==26
    assert color('.cb-season-logo-hat','pointerEvents')=='none'
    assert color('.cb-nav-item:not(.active)','color')=='rgb(228, 238, 231)'
    assert color('.cb-nav-item.active','backgroundColor')=='rgb(228, 238, 231)'
    assert color('.cb-nav-item.active','color')=='rgb(36, 92, 67)'
    assert color('.cb-sidebar-toggle','color')=='rgb(255, 255, 255)' 
    assert page.locator('.cb-nav-label').count()==0
    assert expand.get_attribute('aria-expanded')=='false'
    assert page.get_by_role('button',name='Planner',exact=True).get_attribute('aria-current')=='page'
    for label in ['Planner','Automations','Calendar','Insights','Learning & Development','Settings']:
        button=page.get_by_role('button',name=label,exact=True)
        button.hover()
        tooltip=page.locator('.cb-sidebar-tooltip')
        assert tooltip.inner_text()==label
        rect=tooltip.bounding_box(); button_rect=button.bounding_box()
        assert rect['x']>=button_rect['x']+button_rect['width'] and rect['x']+rect['width']<1440
    # Keyboard-accessible label and dismiss; clickable navigation and active marker.
    page.mouse.move(500,100)
    dashboard=page.get_by_role('button',name='Dashboard')
    dashboard.focus()
    assert page.locator('.cb-sidebar-tooltip').inner_text()=='Dashboard'
    page.keyboard.press('Escape')
    assert page.locator('.cb-sidebar-tooltip').count()==0
    dashboard.click()
    assert dashboard.get_attribute('aria-current')=='page'
    assert get_width(bar)==64 and page.locator('[data-view=dashboard]').count()==1
    page.reload()
    expand.wait_for()
    assert get_width(bar)==64
    expand.click();assert get_width(bar)==208
    assert page.locator('.cb-nav-label').count()==13
    page.reload()
    collapse.wait_for()
    assert get_width(bar)==208  # explicit expansion survives refresh
    # Test the widening behavior using the actual root view attribute and CSS.
    # Button dimensions, font sizes, search width and fixed row actions cannot
    # scale up just because the monitor is larger.
    dashboard.click()
    def dimensions(selector):
        node=page.locator(selector).first
        rect=node.bounding_box()
        return (rect['width'],rect['height'],node.evaluate("e=>getComputedStyle(e).fontSize"))
    controls={selector:dimensions(selector) for selector in ['#page-action','#task-search','#complete-task']}
    title_size=page.locator('.cb-page-title').evaluate('e=>getComputedStyle(e).fontSize')
    small_bar=get_width(page.locator('.cb-personal-track').first)
    assert get_width(page.locator('.cb-nav-item svg').first)==16
    for width in [1920,2560,3840]:
        page.set_viewport_size({'width':width,'height':1080})
        for collapsed in [False,True]:
            if collapsed: collapse.click()
            content=page.locator('.cb-content')
            main_width=get_width(main)
            assert get_width(content)==min(main_width,2400),(width,collapsed,get_width(content),main_width)
            assert get_width(page.locator('.cb-personal-track').first)>small_bar
            assert page.locator('.cb-page-title').evaluate('e=>getComputedStyle(e).fontSize')==title_size
            for selector,expected in controls.items():
                assert dimensions(selector)==expected,(width,collapsed,selector,dimensions(selector),expected)
            assert get_width(page.locator('.cb-nav-item svg').first)==(19 if collapsed else 16)
            assert content.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            if main_width<=2400:
                # Content title aligns with the topbar's regular 26px inset.
                assert abs(page.locator('.cb-page-title').bounding_box()['x']-page.locator('#top-label').bounding_box()['x'])<=1
            if collapsed and width==1920 and os.getenv('CLOCKBOOK_SIDEBAR_SCREENSHOT'):
                page.mouse.move(900,500)
                page.screenshot(path=os.environ['CLOCKBOOK_SIDEBAR_SCREENSHOT'])
            if collapsed: expand.click()
    page.set_viewport_size({'width':1920,'height':1080})
    collapse.click()
    for label in ['Planner','Calendar','Automations','Clients','Reports','Export','Staff','Karbon Check']:
        page.get_by_role('button',name=label,exact=True).click()
        assert get_width(page.locator('.cb-content'))==get_width(main),label
    # Templates and Learning & Development widen like the other workspaces,
    # but not their editor fields and search/filter panels.
    for width in (1920,2560,3840):
        page.set_viewport_size({'width':width,'height':1080})
        for collapsed in (True,False):
            if not collapsed: expand.click()
            for label,view_name,listing,limits in [
              ('Templates','templates','#template-list',{'form.cb-tmpl-card':1508,'.cb-tmpl-task-row':1508}),
              ('Learning & Development','learning','#learning-list',{'.cb-learning-library-filters':1000,'.cb-learning-report-filters':1350})]:
                page.get_by_role('button',name=label,exact=True).click()
                content=page.locator('.cb-content')
                assert content.get_attribute('data-view')==view_name
                assert get_width(content)==min(get_width(main),2400)
                assert get_width(page.locator(listing))==get_width(content)-52
                assert content.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
                for selector,max_width in limits.items():
                    assert get_width(page.locator(selector))==max_width,(width,collapsed,selector,get_width(page.locator(selector)))
                assert color('.cb-page-title','fontSize')==title_size
                assert dimensions('#page-action')==controls['#page-action']
            if not collapsed: collapse.click()
    page.set_viewport_size({'width':2560,'height':1080})
    page.get_by_role('button',name='Insights',exact=True).click()
    assert get_width(page.locator('.cb-content'))==1952
    assert get_width(page.locator('.cb-insights-content'))==1900
    page.get_by_role('button',name='Settings',exact=True).click()
    assert get_width(page.locator('.cb-content'))==min(get_width(main),2400)
    assert get_width(page.locator('#settings-field'))==460
    expand.click()
    assert get_width(page.locator('.cb-content'))==min(get_width(main),2400)
    assert get_width(page.locator('#settings-field'))==460
    # Cards follow the workspace while editable fields remain bounded.
    for width in (1920, 1024, 800, 390):
        page.set_viewport_size({'width':width,'height':900})
        assert page.locator('#settings-card').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert page.locator('.cb-settings-setup').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert page.locator('.cb-settings-page').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert get_width(page.locator('#settings-field'))<=460
        columns=page.locator('.cb-settings-setup-column')
        if width==1920:
            assert abs(columns.nth(0).bounding_box()['y']-columns.nth(2).bounding_box()['y'])<=1
        if width==390:
            assert columns.nth(2).bounding_box()['y']>columns.nth(0).bounding_box()['y']
    page.set_viewport_size({'width':2560,'height':1080})
    assert color('.cb-sidebar','backgroundColor')=='rgb(255, 255, 255)'
    assert color('.cb-brand-mark','backgroundColor')=='rgb(36, 92, 67)'
    # At a short desktop height, the authorised nav remains scrollable and its
    # tooltip escapes the scroll container via the portal.
    page.set_viewport_size({'width':1024,'height':460})
    collapse.click()
    page.get_by_role('button',name='Settings').scroll_into_view_if_needed()
    page.get_by_role('button',name='Settings').hover()
    assert page.locator('.cb-sidebar-tooltip').inner_text()=='Settings'
    assert page.locator('.cb-nav').evaluate('(e)=>e.scrollHeight>e.clientHeight')
    footer=page.locator('.cb-sidebar-footer').bounding_box()
    assert footer['y']+footer['height']<=460 and page.locator('.cb-nav').bounding_box()['y']+page.locator('.cb-nav').bounding_box()['height']<=footer['y']+1
    # Narrow displays retain the existing horizontal navigation, with an
    # accessible manual toggle rather than a 64px page-wide column.
    page.set_viewport_size({'width':390,'height':844})
    assert get_width(bar)==390
    assert page.locator('.cb-shell').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
    expand.click()
    assert page.locator('.cb-nav-label').count()==13
    # New member scope defaults collapsed; no admin-only entries leak on expansion.
    page.goto(url+'?staff=1')
    expand.wait_for()
    for label in ['Automations','Reports','Settings','Karbon Check']:
        assert page.get_by_role('button',name=label,exact=True).count()==0
    expand.click()
    for label in ['Automations','Reports','Settings','Karbon Check']:
        assert page.get_by_role('button',name=label,exact=True).count()==0
    browser.close()
print('PASS: actual sidebar desktop/mobile layout, hover/focus labels, navigation, refresh, short-screen scrolling, scope, permissions, adaptive page widths incl. Templates/L&D, unchanged control sizes, and contrasting rail, default compact state and separate bottom toggle (1920/2560/3840px)')
