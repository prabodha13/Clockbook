"""Exercise the real Dashboard, grouped task list and task rows with isolated test data."""
import os
from pathlib import Path
import subprocess
import tempfile
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
app = (root / "src/App.jsx").read_text()
def extract(start, end):
    i = app.index(start)
    return app[i:app.index(end, i)]

entry = '''
import React, {useState,useEffect,useLayoutEffect,useRef,Fragment} from "react";
import {createRoot} from "react-dom/client";
import {createPortal} from "react-dom";
import {Building2,Play,Pause,RotateCcw,Edit3,Trash2,Search,X,Video,GraduationCap,HeartHandshake,Plus,ChevronDown,ChevronRight,Users,UserRound,ListTodo,LayoutGrid} from "lucide-react";
import {clientGroupKey,collapsedGroupTasks,groupQueuedTasks,indexQueuedPlannerWork,matchesDashboardSearch,queueWorkProgress,readQueueExpansion,saveQueueExpansion} from "./src/dashboardTodoGroups.js";
import {visibleToday} from "./src/workweekDates.js";
import {dashboardDemoScope,resolveFocusedDashboardMember} from "./src/dashboardDemoScope.js";
import {readNavigation,saveNavigation,clearNavigation,navigationScope} from "./src/navigationMemory.js";
const isAdminRole = r => ["admin","super_admin"].includes(r);
const hasAdditionalPermission=()=>false, ACCESS_PERMISSION={};
const elapsedSeconds=t=>t.status==="paused"?780:t.status==="running"?120:0;
const elapsedSecondsToday=elapsedSeconds, formatHM=s=>Math.floor(s/60)+"m", formatDate=s=>s;
const taskClientLabel=t=>t.client_name;
const taskHeading=(n,b)=>[n,b].filter(Boolean).join(" - ");
const taskDisplayHeading=t=>taskHeading(t.name,t.bank_account_name);
const taskPeriodContext=()=>null;
const StatusBadge=({status})=><span className="cb-badge">{status}</span>;
const api={getPlanner:async()=>({work_items:[{id:"work1",client_id:"met",name:"November monthly ledger",tasks:[{task_id:"t",owner_id:"me",status:"todo"}]}]})}, getToken=()=>"test";
const userLocalClock=()=>({dayKey:"2026-12-18",date:"Friday, 18 December 2026",year:2026,month:12,day:18,hour:12});
const isToday=d=>String(d||"").startsWith("2026-12-18");
const useBirthday=()=>({isBirthday:false,birthdayOpen:false});
const greetingForHour=()=>"Good afternoon", useTeamUtilisation=()=>null;
const PerspectiveCard=()=><div className="cb-perspective">Today's Perspective</div>;
const SeasonalExperience=()=>null, BirthdayCelebration=()=>null, HolidayAnnouncement=()=>null;
const PersonalUtilisation=()=><div className="cb-personal-utilisation">My utilisation</div>;
const SuggestedTasksSection=()=><div id="suggestions">Suggested tasks</div>;
const TeamUtilisationSkeleton=()=>null, TeamUtilisationBars=()=>null, ChangeTaskClientModal=()=>null;
'''
entry += extract("function SearchableSelect(", "function TaskTypePeriodSettings(")
entry += extract("function TaskRow(", "// If the person picked a specific account")
entry += extract("function DashboardTodoGroups(", "const PAY_PERIOD_LIMITS")
entry += '''
const staff=location.search.includes("staff");
const demo=location.search.includes("demo");
const podScoped=location.search.includes("pod");
const me={id:"me",name:"Test Employee",role:staff?"member":"admin",pod_id:podScoped?"A":null};
const other={id:"other",name:"Colleague",role:"member",pod_id:"B"};
const members=demo?[{...me,role:"super_admin"},other,{id:"same",name:"Same pod employee",role:"member",pod_id:"A"},{id:"hidden",name:"Hidden account",role:"super_admin",pod_id:"A"}]:[me,other];
const task=(id,name,status,owner_id="me",execution_date="2026-12-18")=>({id,name,status,owner_id,execution_date,client_id:owner_id+id,client_name:owner_id==="me"?"My "+id:"Other "+id,role:"Bookkeeper",task_type:"Bookkeeping",submitted_at:status==="submitted"?"2026-12-18T10:00:00":null});
const tasks=[task("p","Paused review","paused"),task("r","Running review","running"),task("t","Process Dext invoices","todo"),task("s","Submitted review","submitted"),task("f","Future invoices","todo","me","2026-12-21"),task("u","Unplanned invoices","todo","me",null),task("x","Other employee task","todo","other"),task("y","Other employee paused","paused","other"),task("z","Other submitted","submitted","other")];
if(demo) {
  tasks.push(task("other-running","Other pod running","running","other"),
    task("same-running","Same pod running","running","same"),
    task("same-todo","Same pod todo","todo","same"),
    {...task("same-old","Different historical pod","submitted","same"),submitted_pod_id:"B"},
    {...task("same-sub","Same pod submitted","submitted","same"),submitted_pod_id:"A"},
    task("hidden-running","Hidden timer","running","hidden"));
}
window.actions=[];
function Harness(){
  const [tourOpen,setTourOpen]=useState(false);
  const [pending,setPending]=useState(null);
  const scope=navigationScope(me,"test-workspace");
  return <div className="cb-root"><div className="cb-shell"><main className="cb-main"><div id="global-bar" className="cb-topbar"><button onClick={()=>setTourOpen(true)}>Replay tour</button><button onClick={()=>{clearNavigation();location.reload();}}>Fresh login</button><button onClick={()=>setPending(v=>v?null:{taskId:"r",action:"pause"})}>Toggle timer pending</button><button>Meeting</button><span>Now tracking</span></div><div className="cb-content" data-view="dashboard"><Dashboard demoAdmin={demo} pageScope={scope} tasks={tasks} now={Date.now()} currentUser={me} members={members} isAdmin={!staff} tourOpen={tourOpen} timerActionPending={pending} onStart={t=>window.actions.push(["start",t.id])} onPause={id=>window.actions.push(["pause",id])} onComplete={t=>window.actions.push(["complete",t.id])} onDelete={id=>window.actions.push(["delete",id])} onReassign={()=>{}} onReset={()=>{}} /></div></main></div></div>;
}
createRoot(document.getElementById("root")).render(<Harness/>);
'''
with tempfile.TemporaryDirectory() as temp:
    # esbuild resolves stdin imports from the actual frontend root.
    bundle = Path(temp) / "bundle.js"
    subprocess.run([str(root/"node_modules/.bin/esbuild"), "--bundle", "--loader=jsx", "--sourcefile=dashboard-test.jsx", "--outfile="+str(bundle)], input=entry, text=True, cwd=root, check=True)
    css=(root/"src/styles.css").read_text()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv("CLOCKBOOK_CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
        for staff in (False,True):
            page=browser.new_page(viewport={"width":1536,"height":864})
            errors=[]
            page.on("pageerror", lambda e: errors.append(str(e)))
            # Serve a harmless local document via Playwright routing, enabling localStorage.
            page.route("http://clockbook.test/**",lambda route:route.fulfill(status=200,content_type="text/html",body='<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'))
            page.goto("http://clockbook.test/"+("?staff=1" if staff else ""))
            def load_dashboard():
                page.add_style_tag(content=css)
                page.add_script_tag(path=str(bundle))
            load_dashboard()
            my=page.get_by_role("button",name="My tasks",exact=True)
            just=page.get_by_role("button",name="Just me",exact=True)
            expect(just).to_have_attribute("aria-pressed","true")
            expect(page.locator(".cb-dashboard-stats")).to_be_visible()
            position=just.bounding_box()
            my.click()
            expect(my).to_have_attribute("aria-pressed","true")
            assert just.bounding_box()==position,(position,just.bounding_box())
            page.reload()
            load_dashboard()
            expect(my).to_have_attribute("aria-pressed","true")
            expect(page.locator(".cb-group-title")).to_have_text(["In progress","To do today"])
            for s in [".cb-perspective",".cb-dashboard-stats",".cb-personal-utilisation","#suggestions",".cb-dashboard-actions"]:
                expect(page.locator(s)).to_have_count(0)
            expect(page.locator(".cb-dashboard-person-picker")).to_have_count(0 if staff else 1)
            rows=page.locator(".cb-task-row")
            expect(rows).to_have_count(3)
            assert set(rows.locator(".cb-row-task > span").all_text_contents())=={"Paused review","Running review","Process Dext invoices"}
            todo=rows.filter(has_text="Process Dext invoices")
            paused=rows.filter(has_text="Paused review")
            running=rows.filter(has_text="Running review")
            expect(todo.locator(".cb-row-task > span")).to_have_attribute("title","Process Dext invoices")
            start=todo.locator(".cb-task-action-timer")
            expect(start).to_have_attribute("title","Start")
            todo.scroll_into_view_if_needed()
            page.wait_for_timeout(350)
            before=todo.bounding_box()
            todo.hover()
            expect(todo).to_have_css("background-color","rgb(234, 243, 236)")
            start.hover()
            expect(todo).to_have_css("background-color","rgb(234, 243, 236)")
            assert todo.bounding_box()==before,(before,todo.bounding_box())
            assert page.evaluate("window.actions")==[]
            start.click()
            paused.locator(".cb-task-action-timer").click()
            running.locator(".cb-task-action-timer").click()
            paused.get_by_role("button",name="Complete").click()
            assert page.evaluate("window.actions")==[["start","t"],["start","p"],["pause","r"],["complete","p"]]
            search=page.get_by_role("searchbox",name="Search client or task")
            page.keyboard.press("Control+k")
            expect(search).to_be_focused()
            expect(page.locator(".cb-quick-task-shortcut")).to_be_visible()
            search.fill("Dext")
            expect(rows).to_have_count(1)
            expect(todo).to_be_visible()
            page.get_by_role("button",name="Clear task search").click()
            expect(rows).to_have_count(3)
            results=page.get_by_role("region",name="Matching active tasks")
            search.fill("November monthly ledger")
            expect(results.get_by_role("button",name="Start Process Dext invoices")).to_be_visible()
            expect(rows).to_have_count(1)
            results.get_by_role("button",name="Start Process Dext invoices").click()
            expect(results).to_have_count(0)
            expect(search).to_have_value("")
            search.fill("Paused review")
            expect(results.get_by_role("button",name="Resume Paused review")).to_be_visible()
            results.get_by_role("button",name="Resume Paused review").click()
            search.fill("Running review")
            expect(results.get_by_role("button",name="Pause Running review")).to_be_visible()
            results.get_by_role("button",name="Pause Running review").click()
            assert page.evaluate("window.actions")[-3:]==[["start","t"],["start","p"],["pause","r"]]
            search.fill("Dext")
            previous=page.evaluate("window.actions.length")
            results.get_by_role("button",name="Process Dext invoices My t").click()
            expect(results).to_have_count(0)
            expect(todo).to_be_focused()
            assert page.evaluate("window.actions.length")==previous
            search.click()
            expect(results).to_be_visible()
            search.press("Escape")
            expect(results).to_have_count(0)
            search.fill("Future invoices")
            expect(results.get_by_text("No matching in-progress or to-do tasks.")).to_be_visible()
            search.fill("Submitted review")
            expect(results.get_by_text("No matching in-progress or to-do tasks.")).to_be_visible()
            search.fill("Other employee")
            expect(results.get_by_text("No matching in-progress or to-do tasks.")).to_be_visible()
            search.fill("Dext")
            page.get_by_role("button",name="Toggle timer pending").click()
            search.click()
            expect(results.get_by_role("button",name="Start Process Dext invoices")).to_be_disabled()
            page.get_by_role("button",name="Toggle timer pending").click()
            page.get_by_role("button",name="Clear task search").click()
            # Exercise actual sticky layout in a constrained scrolling container.
            page.locator(".cb-dashboard").evaluate("e=>e.style.minHeight='2000px'")
            content=page.locator(".cb-content")
            content.evaluate("e=>e.scrollTop=550")
            header=page.locator(".cb-dashboard-sticky")
            assert abs(header.bounding_box()["y"]-content.bounding_box()["y"])<=1,(header.bounding_box(),content.bounding_box(),content.evaluate("e=>[e.scrollTop,e.clientHeight,e.scrollHeight,getComputedStyle(e).overflow]"))
            expect(search).to_be_in_viewport()
            expect(my).to_be_in_viewport()
            search.fill("review")
            expect(results.get_by_role("button",name="Pause Running review")).to_be_in_viewport()
            search.press("Escape")
            page.get_by_role("button",name="Clear task search").click()
            content.evaluate("e=>e.scrollTop=0")
            page.locator(".cb-dashboard").evaluate("e=>e.style.minHeight=''")
            todogroup=page.locator(".cb-todo-grouped").filter(has=page.get_by_text("To do today",exact=True))
            todogroup.get_by_role("button",name="Collapse all").click()
            expect(todo).to_have_count(0)
            todogroup.get_by_role("button",name="Expand all").click()
            expect(todo).to_be_visible()
            assert page.get_by_role("button",name="Team View",exact=True).count()==(0 if staff else 1)
            for width in (1920,1280,760,390):
                page.set_viewport_size({"width":width,"height":864})
                assert page.locator(".cb-content").evaluate("e=>e.scrollWidth<=e.clientWidth+1"),width
                page.locator(".cb-dashboard").evaluate("e=>e.style.minHeight='2000px'")
                content.evaluate("e=>e.scrollTop=500")
                assert abs(header.bounding_box()["y"]-content.bounding_box()["y"])<=1,(width,header.bounding_box(),content.bounding_box())
                search.fill("Dext")
                expect(results.get_by_role("button",name="Start Process Dext invoices")).to_be_in_viewport()
                page.get_by_role("button",name="Clear task search").click()
                content.evaluate("e=>e.scrollTop=0")
                page.locator(".cb-dashboard").evaluate("e=>e.style.minHeight=''")
            page.set_viewport_size({"width":1536,"height":864})
            just.click()
            expect(page.locator(".cb-group-title")).to_have_text(["In progress","To do today","Submitted today"])
            expect(page.locator(".cb-dashboard-actions")).to_be_visible()
            expect(page.locator(".cb-personal-utilisation")).to_be_visible()
            if not staff:
                # Real employee picker, not a height-mismatched mock. Switching to Team View
                # hides the search field; My tasks retains the authorised employee picker.
                # The selector buttons must not move, even if scroll height changes.
                team=page.get_by_role("button",name="Team View",exact=True)
                everyone=page.get_by_role("button",name="Everyone",exact=True)
                for width in (1536,1280,760,390):
                    page.set_viewport_size({"width":width,"height":864})
                    content.evaluate("e=>e.scrollTop=0")
                    positions=[button.bounding_box() for button in (everyone,just,my,team)]
                    for choice in (team,just,my,everyone,just):
                        choice.click()
                        expect(choice).to_have_attribute("aria-pressed","true")
                        assert [button.bounding_box() for button in (everyone,just,my,team)]==positions,(width,choice.inner_text(),positions,[button.bounding_box() for button in (everyone,just,my,team)])
                    page.locator(".cb-dashboard").evaluate("e=>e.style.minHeight='2000px'")
                    content.evaluate("e=>e.scrollTop=500")
                    assert [button.bounding_box() for button in (everyone,just,my,team)]==positions
                    team.click()
                    just.click()
                    assert [button.bounding_box() for button in (everyone,just,my,team)]==positions
                    content.evaluate("e=>e.scrollTop=0")
                    page.locator(".cb-dashboard").evaluate("e=>e.style.minHeight=''")
                page.set_viewport_size({"width":1536,"height":864})
                my.click()
                picker=page.locator(".cb-dashboard-person-picker input")
                picker.click()
                page.locator(".cb-searchable-item").filter(has_text="Colleague").click()
                expect(my).to_have_attribute("aria-pressed","true")
                expect(page.locator(".cb-dashboard-focused-member-heading")).to_contain_text("Colleague")
                expect(page.locator(".cb-group-title")).to_have_text(["In progress","To do today","Submitted today"])
                expect(page.locator(".cb-personal-utilisation")).to_have_count(0)
                expect(rows).to_have_count(3)
                expect(page.locator('[data-task-id="x"] .cb-task-action-timer')).to_be_disabled()
                expect(page.locator('[data-task-id="t"]')).to_have_count(0)
                search.fill("Other employee")
                expect(results.locator(".cb-quick-task-row")).to_have_count(2)
                expect(results.locator(".cb-quick-task-row > .cb-btn")).to_have_count(0)
                expect(page.locator(".cb-quick-task-shortcut")).to_have_count(0)
                previous_actions=page.evaluate("window.actions.length")
                page.keyboard.press("Control+k")
                expect(my).to_have_attribute("aria-pressed","true")
                expect(search).to_be_focused()
                expect(search).to_have_value("")
                expect(page.locator(".cb-quick-task-shortcut")).to_be_visible()
                expect(page.locator('[data-task-id="t"]')).to_have_count(1)
                expect(page.locator('[data-task-id="x"]')).to_have_count(0)
                assert page.evaluate("window.actions.length")==previous_actions
                picker.click()
                page.locator(".cb-searchable-item").filter(has_text="Colleague").click()
                picker.click()
                page.locator(".cb-searchable-item").filter(has_text="My own tasks").click()
                expect(rows).to_have_count(3)
                expect(page.locator('[data-task-id="t"]')).to_have_count(1)
                expect(search).to_have_value("")
                picker.click()
                page.locator(".cb-searchable-item").filter(has_text="Colleague").click()
                page.reload()
                load_dashboard()
                expect(my).to_have_attribute("aria-pressed","true")
                expect(page.locator('[data-task-id="t"]')).to_have_count(1)
                expect(page.locator(".cb-dashboard-focused-member-heading")).to_have_count(0)
                team.click()
                page.keyboard.press("Control+k")
                expect(my).to_have_attribute("aria-pressed","true")
                expect(search).to_be_focused()
                everyone.click()
                search.fill("Other employee")
                expect(results.locator(".cb-quick-task-row")).to_have_count(2)
                expect(results.locator(".cb-quick-task-row > .cb-btn")).to_have_count(0)
                page.get_by_role("button",name="Clear task search").click()
                just.click()
            page.reload()
            load_dashboard()
            expect(just).to_have_attribute("aria-pressed","true")
            my.click()
            page.get_by_role("button",name="Fresh login").click()
            load_dashboard()
            expect(just).to_have_attribute("aria-pressed","true")
            my.click()
            page.get_by_role("button",name="Replay tour").click()
            expect(just).to_have_attribute("aria-pressed","true")
            expect(page.get_by_role("button",name="New task",exact=True)).to_be_visible()
            assert not errors,errors
            page.close()
        for scoped in (True, False):
            page=browser.new_page(viewport={"width":1536,"height":864})
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.route("http://clockbook.test/**",lambda route:route.fulfill(status=200,content_type="text/html",body='<div id="root"></div>'))
            page.goto("http://clockbook.test/?demo=1"+("&pod=1" if scoped else ""))
            page.add_style_tag(content=css)
            page.add_script_tag(path=str(bundle))
            page.get_by_role("button",name="Everyone",exact=True).click()
            search=page.get_by_role("searchbox",name="Search client or task")
            results=page.get_by_role("region",name="Matching active tasks")
            search.fill("Other pod running")
            expect(results.locator(".cb-quick-task-row")).to_have_count(0 if scoped else 1)
            search.fill("Same pod running")
            expect(results.locator(".cb-quick-task-row")).to_have_count(1)
            search.fill("Hidden timer")
            expect(results.locator(".cb-quick-task-row")).to_have_count(0)
            search.fill("Different historical pod")
            expect(page.locator('[data-task-id="same-old"]')).to_have_count(0 if scoped else 1)
            page.get_by_role("button",name="Clear task search").click()
            expect(page.locator(".cb-stat").filter(has_text="Active right now").locator(".cb-stat-num")).to_have_text("2" if scoped else "3")
            page.get_by_role("button",name="Active right now").click()
            expect(page.locator('[data-task-id="same-running"]')).to_have_count(1)
            expect(page.locator('[data-task-id="other-running"]')).to_have_count(0 if scoped else 1)
            expect(page.locator('[data-task-id="hidden-running"]')).to_have_count(0)
            page.get_by_role("button",name="Back to dashboard").click()
            page.get_by_role("button",name="My tasks",exact=True).click()
            page.locator(".cb-dashboard-person-picker input").click()
            options=page.locator(".cb-searchable-item")
            expect(options.filter(has_text="Hidden account")).to_have_count(0)
            expect(options.filter(has_text="Colleague")).to_have_count(0 if scoped else 1)
            options.filter(has_text="Same pod employee").click()
            expect(page.locator('[data-task-id="same-running"]')).to_have_count(1)
            expect(page.locator('[data-task-id="same-old"]')).to_have_count(0 if scoped else 1)
            expect(page.locator('[data-task-id="hidden-running"]')).to_have_count(0)
            expect(page.locator('[data-task-id="other-running"]')).to_have_count(0)
            page.get_by_role("button",name="Team View",exact=True).click()
            expect(page.get_by_text("Same pod employee",exact=True)).to_be_visible()
            expect(page.get_by_text("Colleague",exact=True)).to_have_count(0 if scoped else 1)
            expect(page.get_by_text("Hidden account",exact=True)).to_have_count(0)
            assert not errors,errors
            page.close()
        browser.close()
print("PASS: My tasks refresh and scope, grouped search, quick timer actions, pending guard, read-only colleague results, row focus, sticky scrolling, responsive widths, existing dashboard and tour")
