import { chromium, webkit, devices } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const base = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/herramientas/debtrelay/')
const variants = [
  [chromium, {viewport:{width:1440,height:960}}, 'es-MX', 'desktop', 'Recordatorio'],
  [chromium, {...devices['Pixel 7'],viewport:{width:390,height:844}}, 'en-CA', 'android', 'Reminder'],
  [webkit, {...devices['iPhone 13'],viewport:{width:390,height:844}}, 'fr-CA', 'iphone', 'Rappel'],
]

for (const [engine, device, locale, name, neutral] of variants) {
  const browser = await engine.launch()
  try {
    const ctx = await browser.newContext({...device, locale, timezoneId:'America/Mexico_City',reducedMotion:'reduce'})
    const p = await ctx.newPage()
    const failures = []
    const id = key => p.getByTestId(key)
    const local = n => locale === 'fr-CA' ? n.replace('.',',') : n
    const creditor = 'Acme 7B'
    const digits = async key => (await id(key).innerText()).replace(/\D/g,'')
    const bill = async (balance, paid, remaining) => {
      assert.equal(await digits('cut-balance'),balance)
      assert.equal(await digits('month-paid'),paid)
      assert.equal(await digits('month-left'),remaining)
      assert.equal(await p.locator('.comparison .strategy').count(),3)
    }
    const layout = async stage => {
      const problems = await p.evaluate(() => {
        const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.documentElement
        const issues = []
        if (root.scrollWidth>root.clientWidth) issues.push('Window overflow')
        for(const node of root.querySelectorAll('button, input, .record-plan, .history-data, .history-actions, .drui-debt-quick-actions')) {
          if(!node.offsetWidth || node.closest('dialog:not([open])') || node.matches('.scrub')) continue
          const rect=node.getBoundingClientRect()
          if(rect.x < -1 || rect.right>innerWidth+1) issues.push(node.className || node.dataset.testid)
        }
        return issues
      })
      assert.deepEqual(problems,[],name+' '+stage+': '+problems.join(','))
    }
    const shot = async stage => {
      await p.evaluate(()=>document.fonts.ready)
      await layout(stage)
      if (name !== 'android') {
        await p.mouse.move(0,0)
        await p.screenshot({path:'output/playwright/records/'+name+'-'+stage+'.png',scale:'css'})
      }
    }
    const audit = async () => {
      if (name!=='desktop') return
      const {violations}=await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
      for (const v of violations) failures.push([v.id,v.nodes.map(n=>[n.target,n.failureSummary])])
    }
    const close = async () => {
      await p.keyboard.press('Escape')
      await p.locator('dialog[open]').last().waitFor({state:'hidden'})
    }
    const download = async testId => {
      const wait=p.waitForEvent('download')
      await id(testId).click()
      const file=await wait
      return {text:await readFile(await file.path(),'utf8'),file:file.suggestedFilename()}
    }
    const csv = async kind => {
      await id('export').click()
      const output=await download(kind)
      await close()
      return output.text
    }
    const begin = async (date, value, confirmed='') => {
      await id('payment-date').fill(date)
      await id('payment-amount').fill(local(value))
      await id('payment-confirmed').fill(local(confirmed))
    }
    const save = async () => {
      await id('payment-save').click()
      await id('payment-dialog').waitFor({state:'hidden'})
    }
    const history = async () => {
      await id('history').click()
      await p.locator('.record-history').waitFor()
    }
    const storage = () => p.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('DebtRelay:')))
    const expand = async () => {
      const control = p.locator('button[aria-controls=drui-debts]')
      if (await control.isVisible() && await control.getAttribute('aria-expanded')==='false') await control.click()
    }
    p.on('pageerror',e=>failures.push(e.message))
    p.on('request',req=>{
      if(/^https?:/.test(req.url()) && (!req.url().startsWith(base.href) || req.method()!=='GET')) failures.push(req.url())
    })
    await p.addInitScript(()=>{
      if(window.Notification) Notification.requestPermission=()=>{throw Error('Unexpected notification permission request')}
    })
    await p.goto(base.href,{waitUntil:'networkidle'})
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller))
    assert.equal(await p.locator('html').getAttribute('lang'),locale)
    await ctx.setOffline(true)
    await p.reload({waitUntil:'domcontentloaded'})
    await p.evaluate(()=>history.replaceState(null,'','?secret=not-for-calendar#private'))
    await id('history').waitFor()
    assert.equal(await p.evaluate(()=>navigator.onLine),false)
    assert.deepEqual(await storage(),[])
    await p.evaluate(()=>localStorage.setItem('separate-app:setting','untouched'))
    await id('clear').click()
    await id('confirm').click()
    assert.equal(await id('record-payment').count(),0)
    await history()
    assert.ok(await id('records-empty').isVisible())
    assert.equal(await id('save-device').isChecked(),false)
    await close()
    if(device.isMobile) await p.locator('button.drui-settings').click()
    await p.locator('#drui-start-date').fill('2025-01-15')
    await id('add').click()
    const form = p.locator('.drui-debt-dialog')
    const fields = form.locator('.drui-form-stack input')
    for (const [index,value] of [creditor,local('1000.00'),'12',local('110.00')].entries()) await fields.nth(index).fill(value)
    await form.locator('button[type=submit]').click()
    await form.waitFor({state:'hidden'})
    await expand()
    const initial = await csv('comparison')
    const initialSchedule = await csv('schedule')
    assert.ok(initialSchedule.includes('"1000.00","10.00","110.00","900.00"'))
    await id('record-payment').click()
    await begin('2025-01-10','45.25')
    await shot('payment')
    await audit()
    await save()
    await bill('96475','4525','6475')
    await audit()
    const schedule = await csv('schedule')
    assert.equal(schedule.split('"964.75","0.00","64.75","900.00"').length-1,3)
    await id('record-payment').click()
    for(const [date,amount,balance] of [
      ['2025-01-10','45.25',''],['2025-01-11','0',''],['2025-01-11','9999',''],['2025-01-11','25','-1'],['2024-12-31','10',''],
    ]){
      await begin(date,amount,balance)
      await id('payment-save').click()
      const error=id('payment-dialog').getByRole('alert')
      assert.ok((await error.innerText()).length>0)
    }
    await begin('2025-01-22','300.05')
    await save()
    await bill('66470','34530','000')
    await history()
    assert.equal(await id('payment-item').count(),2)
    await id('edit-payment').first().click()
    await begin('2025-02-10','300.05')
    await save()
    await bill('67435','30005','000')
    await history()
    await id('edit-payment').first().click()
    await id('payment-confirmed').fill(local('670.25'))
    await save()
    await bill('67025','30005','000')
    const adjusted = await csv('comparison')
    assert.ok(adjusted.includes('"2025-02-10","Acme 7B","CAD","300.05","670.25"'))
    assert.ok(!adjusted.includes('"2025-01-22"'))
    await id('extra').fill(local('48.75'))
    await id('view-original').click()
    assert.equal(await csv('comparison'),initial)
    assert.equal(await csv('schedule'),initialSchedule)
    await id('view-current').click()
    await bill('67025','30005','000')
    await p.evaluate(()=>window.scrollTo(0,0))
    if(device.isMobile) await id('plan-summary').evaluate(n=>n.scrollIntoView({block:'start'}))
    await shot('current')
    await id('due-reminder').click()
    await id('reminder-save').click()
    assert.ok(await id('reminder-dialog').getByRole('alert').isVisible())
    await id('reminder-date').fill('2031-04-20')
    await id('reminder-time').fill('14:25')
    await id('reminder-alarm').check()
    assert.match(await id('reminder-dialog').innerText(),/America\/Mexico_City/)
    await shot('reminder')
    await audit()
    await id('reminder-save').click()
    const event=await download('reminder-download')
    assert.match(event.file,/\.ics$/)
    assert.ok(event.text.includes('SUMMARY:'+neutral))
    assert.ok(event.text.includes('URL:'+base.href+'\r\n'))
    assert.match(event.text,/DTSTART:20310420T202500Z/)
    assert.ok(event.text.includes('BEGIN:VALARM'))
    assert.ok(!/Acme|670[.,]25|300[.,]05|\bCAD\b|not-for-calendar|secret=|#private|45[.,]25/i.test(event.text+event.file))
    if(await id('reminder-dialog').isVisible()) await close()
    await history()
    assert.equal(await id('reminder-item').count(),1)
    await shot('history')
    await audit()
    assert.deepEqual(await storage(),[])
    await id('save-device').check()
    assert.equal((await storage()).length,1)
    await p.reload({waitUntil:'domcontentloaded'})
    await id('cut-balance').waitFor()
    await bill('67025','30005','000')
    await id('view-original').click()
    assert.equal(await csv('comparison'),initial)
    await id('view-current').click()
    await expand()
    await id('due-reminder').click()
    assert.equal(await id('reminder-time').inputValue(),'14:25')
    await id('reminder-time').fill('15:00')
    await id('reminder-alarm').uncheck()
    await id('reminder-save').click()
    const revised=await download('reminder-download')
    assert.match(revised.text,/DTSTART:20310420T210000Z/)
    assert.ok(!revised.text.includes('VALARM'))
    if(await id('reminder-dialog').isVisible()) await close()
    await id('due-reminder').click()
    await id('reminder-delete').click()
    if(await id('reminder-dialog').isVisible()) await id('reminder-delete').click()
    await id('reminder-dialog').waitFor({state:'hidden'})
    await history()
    assert.equal(await id('reminder-item').count(),0)
    await id('delete-payment').first().click()
    await id('records-confirm').click()
    assert.equal(await id('payment-item').count(),1)
    await close()
    await bill('96475','4525','11350')
    await history()
    await id('erase-records').click()
    await id('records-confirm').click()
    assert.ok(await id('records-empty').isVisible())
    assert.ok(await id('save-device').isChecked())
    await close()
    await p.reload({waitUntil:'domcontentloaded'})
    await id('history').waitFor()
    assert.equal(await id('view-original').count(),0)
    assert.equal(await id('extra').inputValue(),local('48.75'))
    await history()
    assert.ok(await id('records-empty').isVisible())
    await id('save-device').uncheck()
    assert.deepEqual(await storage(),[])
    await close()
    await expand()
    await id('record-payment').click()
    await begin('2025-01-15','1010.00','0')
    await save()
    await bill('000','101000','000')
    await id('clear').click()
    await id('confirm').click()
    assert.equal(await id('record-payment').count(),0)
    assert.deepEqual(await p.evaluate(()=>[localStorage.length,localStorage.getItem('separate-app:setting'),sessionStorage.length,document.cookie]),[1,'untouched',0,''])
    assert.deepEqual(failures,[])
    console.log(name,locale,'offline payments, immutable CSV, edit/delete, reminder privacy, storage consent and clearing passed')
  } finally { await browser.close() }
}
