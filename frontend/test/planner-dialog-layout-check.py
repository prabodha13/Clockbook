"""Chromium smoke test with real CSS and representative dialog markup (not React integration)."""
from pathlib import Path
from playwright.sync_api import sync_playwright
src=Path(__file__).resolve().parents[1]/'src'
css=(src/'styles.css').read_text()+'\n'+(src/'planner.css').read_text()
body='<div class="planner-preset-intro"><label class="planner-field">Schedule template<input class="cb-input" value="No schedule template"></label><small>Copied settings remain editable.</small></div>'+''.join('<div class="planner-slot"><label class="planner-field">Task<input class="cb-input" value="Bank reconciliation"></label></div>' for _ in range(25))
html='''<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'''+css+'''</style><div id="root"><div class="cb-root cb-planner-root"><div class="cb-shell"><aside class="cb-sidebar">ClockBook</aside><main class="cb-main"><div class="cb-content"><div class="cb-page planner"><button id="launch">Plan work</button><div style="height:1800px">Schedules</div><dialog class="planner-dialog"><header class="planner-dialog-header"><div><h3>Plan multiple clients</h3><small>Configure recurring work.</small></div><button class="cb-btn planner-dialog-close">×</button></header><form class="planner-dialog-form"><div class="planner-steps"><strong>1. Configure</strong><span>2. Select clients</span><span>3. Review</span></div><div class="planner-dialog-body">'''+body+'''</div><div class="planner-dialog-footer planner-bulk-footer"><div><strong>12 schedules</strong><small>Review the selected clients.</small></div><div class="planner-modal-buttons"><button type="button" class="cb-btn">Cancel</button><button type="button" class="cb-btn">Back</button><button type="button" class="cb-btn cb-btn-primary">Save 12 schedules</button></div></div></form></dialog></div></div></main></div></div></div><script>document.querySelector('.cb-root').appendChild(document.querySelector('dialog'));document.querySelector('#launch').onclick=()=>document.querySelector('dialog').showModal();document.querySelector('.planner-dialog-close').onclick=()=>document.querySelector('dialog').close();</script>'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,h in [(1440,900),(1024,768),(390,844),(390,550)]:
  page=browser.new_page(viewport={'width':w,'height':h});page.set_content(html);page.click('#launch')
  state=page.evaluate('''()=>{const d=document.querySelector('dialog'),b=d.querySelector('.planner-dialog-body'),f=d.querySelector('.planner-dialog-footer'),head=d.querySelector('header');const rect=e=>e.getBoundingClientRect();return {top:rect(d).top,bottom:rect(d).bottom,left:rect(d).left,right:rect(d).right,footer:rect(f).bottom,head:rect(head).top,bodyH:b.clientHeight,bodyScroll:b.scrollHeight,bodyW:b.clientWidth,bodySW:b.scrollWidth}}''')
  assert state['top']>=-1 and state['bottom']<=h+1 and state['left']>=-1 and state['right']<=w+1,(w,h,state)
  assert state['bodyH']>0 and state['bodyScroll']>state['bodyH'] and state['bodySW']<=state['bodyW']+1,(w,h,state)
  field=page.locator('.planner-preset-intro .planner-field').bounding_box();hint=page.locator('.planner-preset-intro small').bounding_box()
  assert hint['y']>=field['y']+field['height'] and abs(hint['x']-field['x'])<=1
  page.locator('.planner-dialog-body').evaluate('(e)=>e.scrollTop=e.scrollHeight')
  assert page.locator('.planner-dialog-footer').bounding_box()['y']+page.locator('.planner-dialog-footer').bounding_box()['height']<=h+1
  page.evaluate("document.querySelector('#launch').focus()")
  assert page.evaluate("document.querySelector('dialog').contains(document.activeElement)")
  page.click('.planner-dialog-close');assert not page.locator('dialog').is_visible()
  print(f'{w}x{h}: dialog bounds, internal scrolling, fixed footer, background focus isolation passed')
  page.close()
 browser.close()
