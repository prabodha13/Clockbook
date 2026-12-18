"""Exercise the real Sidebar JSX and CSS with synthetic navigation in Chromium."""
from pathlib import Path
import os
import subprocess
from playwright.sync_api import sync_playwright

frontend=Path(__file__).resolve().parents[1]
app=(frontend/'src'/'App.jsx').read_text()
sidebar=app[app.index('function Sidebar('):app.index('function WorkspaceLogo(')]
assert len(sidebar)>150
entry="""import React, {useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {Clock,LayoutDashboard,Calendar as CalendarIcon,CalendarDays,Workflow,ListTree,Building2,BarChart3,FileSpreadsheet,CheckCircle2,GraduationCap,Users,HeartHandshake,Settings,PanelLeftClose,PanelLeftOpen} from 'lucide-react';
import {readNavigation,saveNavigation} from './src/navigationMemory.js';
const SeasonalLogoHat=()=>null;
"""+sidebar+"""
function Harness(){
  const staff=new URLSearchParams(location.search).get('staff')==='1';
  const scope=staff?'test-staff':'test-admin';
  const [view,setView]=useState('workweek');
  return <div className="cb-root"><div className="cb-shell">
    <Sidebar pageScope={scope} now={Date.now()} timezoneName="UTC" view={view} setView={setView} isAdmin={!staff} canViewReports={!staff} alwaysShowSettings={false} karbonConnected={!staff}/>
    <main className="cb-main"><div className="cb-topbar">ClockBook test</div><div className="cb-content"><div data-view={view} className="cb-page"><h2>{view==='workweek'?'Planner':view}</h2><p>Representative main content</p></div></div></main>
  </div></div>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
"""
js=subprocess.run(['node','-e',"""const esbuild=require('esbuild'),fs=require('fs');
const r=esbuild.buildSync({stdin:{contents:fs.readFileSync(0,'utf8'),resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'\"production\"'}});
process.stdout.write(r.outputFiles[0].text);"""], input=entry,text=True,cwd=frontend,capture_output=True,check=True).stdout
css=(frontend/'src'/'styles.css').read_text()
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
    collapse.wait_for()
    assert get_width(bar)==208
    assert page.locator('.cb-nav-label').count()==13
    brand=page.locator('.cb-brand-name').bounding_box()
    toggle=collapse.bounding_box()
    assert brand['x']+brand['width']<=toggle['x']+1,(brand,toggle)
    old_main=get_width(main)
    collapse.click()
    assert get_width(bar)==64 and get_width(main)==old_main+144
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
    if os.getenv('CLOCKBOOK_SIDEBAR_SCREENSHOT'):
        page.get_by_role('button',name='Planner',exact=True).hover()
        page.screenshot(path=os.environ['CLOCKBOOK_SIDEBAR_SCREENSHOT'])
    page.reload()
    expand.wait_for()
    assert get_width(bar)==64
    expand.click();assert get_width(bar)==208
    assert page.locator('.cb-nav-label').count()==13
    # At a short desktop height, the authorised nav remains scrollable and its
    # tooltip escapes the scroll container via the portal.
    page.set_viewport_size({'width':1024,'height':460})
    collapse.click()
    page.get_by_role('button',name='Settings').scroll_into_view_if_needed()
    page.get_by_role('button',name='Settings').hover()
    assert page.locator('.cb-sidebar-tooltip').inner_text()=='Settings'
    assert page.locator('.cb-nav').evaluate('(e)=>e.scrollHeight>e.clientHeight')
    # Narrow displays retain the existing horizontal navigation, with an
    # accessible manual toggle rather than a 64px page-wide column.
    page.set_viewport_size({'width':390,'height':844})
    assert get_width(bar)==390
    assert page.locator('.cb-shell').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
    expand.click()
    assert page.locator('.cb-nav-label').count()==13
    # New member scope defaults expanded; no admin-only entries leak on collapse.
    page.goto(url+'?staff=1')
    collapse.wait_for()
    for label in ['Automations','Reports','Settings','Karbon Check']:
        assert page.get_by_role('button',name=label,exact=True).count()==0
    collapse.click()
    for label in ['Automations','Reports','Settings','Karbon Check']:
        assert page.get_by_role('button',name=label,exact=True).count()==0
    browser.close()
print('PASS: actual sidebar desktop/mobile layout, hover/focus labels, navigation, refresh, short-screen scrolling, scope and permissions')
