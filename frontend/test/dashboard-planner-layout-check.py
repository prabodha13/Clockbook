from playwright.sync_api import sync_playwright
from pathlib import Path
# Isolated Chromium layout smoke test; requires Python Playwright and Chromium.
# This uses the real ClockBook CSS and representative markup, not a live tenant.
src=Path(__file__).resolve().parents[1]/'src'
css=(src/'styles.css').read_text()+'\n'+(src/'planner.css').read_text()
row='''<div class="cb-row cb-task-row"><div class="cb-row-main"><div class="cb-row-task"><span>Bank reconciliation for a very long account and bank account name with multiple words</span></div><div class="cb-row-meta"><span>Bookkeeper</span><span>Billable: Bookkeeping & VAT</span><span>Owner: <select class="cb-owner-select"><option>Prabodha Madusanka</option></select></span></div></div><span class="cb-badge cb-badge-todo">To do</span><div class="cb-row-time cb-mono">0m</div><div class="cb-row-actions"><button class="cb-icon-btn cb-task-action-timer">▶</button><button class="cb-icon-btn cb-task-action-edit">✎</button><button class="cb-icon-btn cb-task-action-delete">×</button></div></div>'''
header=lambda name,extra='':f'<button class="cb-todo-disclosure cb-todo-work-head"><svg width="15" height="15"></svg><span class="cb-todo-disclosure-name">{name}</span>{extra}<span class="cb-todo-count">9 tasks</span></button>'
queue='<div class="cb-group cb-todo-grouped"><div class="cb-group-head cb-todo-head"><div class="cb-group-title">To do</div><div class="cb-group-count">9</div><span class="cb-todo-client-count">1 client</span><div class="cb-todo-controls"><button class="cb-btn cb-btn-sm">Expand all</button><button class="cb-btn cb-btn-sm">Collapse all</button></div></div><div class="cb-flat-list"><section class="cb-todo-client"><button class="cb-todo-disclosure cb-todo-client-head"><svg width="16" height="16"></svg><svg width="15" height="15"></svg><span class="cb-todo-disclosure-name">An example client with a very long name limited</span><span class="cb-todo-count">9 tasks</span></button><div class="cb-todo-client-body"><div class="cb-todo-work">'+header('Bookkeeping - November 2026','<span class="cb-todo-due">Due 16 Dec 2026</span><span class="cb-todo-progress">0/9 completed</span>')+'<div class="cb-todo-work-body">'+row*3+'</div></div><div class="cb-todo-independent"><div class="cb-todo-independent-head">Other tasks</div>'+row+'</div></div></section></div></div>'
planner='''<div class="cb-page planner"><div class="cb-page-head"><div><div class="cb-page-title">Planner</div></div><button class="cb-btn">+ Plan work</button></div><form class="planner-panel" id="plan"><h3>New planned work</h3><div class="planner-section">'''+''.join(f'<div class="planner-slot"><label>Task {i}</label><input class="cb-input" value="Work item {i}"></div>' for i in range(35))+'''</div><div class="planner-actions"><button class="cb-btn">Cancel</button><button class="cb-btn">Save planned work</button></div></form><div class="planner-toolbar"><button class="cb-btn">Schedules</button><button class="cb-btn">Generated work</button><input class="cb-input" placeholder="Search work or client"><button class="cb-btn">Refresh</button></div><div class="planner-panel" id="last">No schedules found.</div></div>'''
def doc(content,planner=False):
 return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body><div id="root"><div class="cb-root'+(' cb-planner-root' if planner else '')+'"><div class="cb-shell"><div class="cb-sidebar"><div class="cb-brand">ClockBook</div></div><div class="cb-main"><div class="cb-topbar">Top bar</div><div class="cb-content">'+content+'</div></div></div></div></div></body></html>'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width,height in [(1440,900),(1024,768),(390,844)]:
  page=b.new_page(viewport={'width':width,'height':height},device_scale_factor=1)
  page.set_content(doc(planner,True))
  page.locator('.cb-content').evaluate('(e)=>e.scrollTop=e.scrollHeight')
  state=page.evaluate('''()=>{const c=document.querySelector('.cb-content'),l=document.querySelector('#last');return {rootScroll:document.scrollingElement.scrollTop,docHeight:document.scrollingElement.scrollHeight,viewHeight:innerHeight,contentBottom:c.getBoundingClientRect().bottom,lastBottom:l.getBoundingClientRect().bottom,scrollTop:c.scrollTop,max:c.scrollHeight-c.clientHeight}}''')
  assert state['docHeight']==state['viewHeight'],(width,state)
  assert state['rootScroll']==0 and abs(state['scrollTop']-state['max'])<=1,(width,state)
  assert state['lastBottom']<=state['contentBottom']+1 and state['contentBottom']-state['lastBottom']<75,(width,state)
  page.locator('#plan').evaluate('(e)=>e.remove()')
  page.wait_for_timeout(50)
  assert page.locator('.cb-content').evaluate('(e)=>e.scrollTop')==0
  page.set_content(doc(queue))
  overflow=page.locator('.cb-todo-grouped').evaluate('(e)=>({w:e.clientWidth,scroll:e.scrollWidth})')
  assert overflow['scroll']<=overflow['w']+1,(width,overflow)
  if width>760:
   coords=page.locator('.cb-task-row .cb-row-actions').evaluate_all('(a)=>a.map(e=>e.getBoundingClientRect().right)')
   assert max(coords)-min(coords)<1,(width,coords)
  page.close()
  print(f'{width}x{height}: Planner scroll limit, collapse shrink, and queue alignment/overflow passed')
 b.close()
