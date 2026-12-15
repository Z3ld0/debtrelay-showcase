import { chromium, webkit, devices } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const base = process.env.APP_URL || 'http://127.0.0.1:4173/herramientas/debtrelay/'
const password = 'Arce · éphémère / prueba ficticia'
const mobile = {width:390,height:844}
const profiles = [
  ['desktop',chromium,{viewport:{width:1440,height:960}},'es-MX'],
  ['android',chromium,{...devices['Pixel 7'],viewport:mobile},'en-CA'],
  ['iphone',webkit,{...devices['iPhone 13'],viewport:mobile},'fr-CA'],
]

for (const [name,engine,device,locale] of profiles) {
  const browser = await engine.launch()
  try {
    const ctx = await browser.newContext({...device,locale,timezoneId:'America/Mexico_City',reducedMotion:'reduce'})
    const p = await ctx.newPage()
    const id = key => p.getByTestId(key)
    const local = amount => locale === 'fr-CA' ? amount.replace('.',',') : amount
    const errors = []
    const downloads = []
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',r=>{
      if (/^https?:/.test(r.url()) && (!r.url().startsWith(base) || r.method()!=='GET')) errors.push(r.url())
    })
    p.on('download',d=>downloads.push(d.suggestedFilename()))
    const close = async () => {
      await p.keyboard.press('Escape')
      await p.locator('dialog[open]').waitFor({state:'hidden'})
    }
    const shot = async stage => {
      await p.evaluate(()=>document.fonts.ready)
      const issues = await p.evaluate(()=>{
        const root = document.querySelector('dialog[open]') || document.documentElement
        const issues = []
        if (root.scrollWidth > root.clientWidth) issues.push('overflow')
        for (const node of root.querySelectorAll('button,input:not([type=file]),dd,small')) {
          if (!node.offsetWidth || node.closest('dialog:not([open])')) continue
          const rect = node.getBoundingClientRect()
          if (rect.left < -1 || rect.right > innerWidth+1) issues.push(node.dataset.testid || node.outerHTML)
        }
        return issues
      })
      assert.deepEqual(issues,[],name+' / '+stage+' '+issues.join(', '))
      if (name === 'desktop' && stage !== 'home') {
        const {violations} = await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
        for (const v of violations) errors.push([v.id,v.nodes.map(n=>[n.target,n.failureSummary])])
      }
      await p.mouse.move(0,0)
      await p.screenshot({path:'output/playwright/tmp/transfer/'+name+'-'+stage+'.png',scale:'css'})
    }
    const storage = () => p.evaluate(()=>JSON.stringify({...localStorage}))
    const snapshot = async () => ({
      data:await p.evaluate(()=>Object.entries(localStorage).map(([k,v])=>[k,k.startsWith('DebtRelay:')?JSON.parse(v):v])),
      monthly:await id('extra').inputValue(),
      plan:await id('plan-summary').textContent(), interest:await p.locator('.comparison').textContent(),
    })
    const history = async (payments,reminders,saved) => {
      await id('history').click()
      await p.locator('.record-history').waitFor()
      assert.equal(await id('payment-item').count(),payments)
      assert.equal(await id('reminder-item').count(),reminders)
      assert.equal(await id('save-device').isChecked(),saved)
      await close()
    }

    await p.goto(base,{waitUntil:'networkidle'})
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller))
    await ctx.setOffline(true)
    await p.reload({waitUntil:'domcontentloaded'})
    await id('windfall-open').waitFor()
    assert.equal(await p.evaluate(()=>navigator.onLine),false)
    assert.equal(await p.locator('html').getAttribute('lang'),locale)
    assert.equal(await storage(),'{}')
    await shot('home')
    await p.evaluate(()=>localStorage.setItem('separate-app:setting','untouched'))
    if (device.isMobile) await p.locator('button.drui-settings').click()
    await p.locator('#drui-start-date').fill('2025-01-15')
    const expand = p.locator('button[aria-controls=drui-debts]')
    if (await expand.isVisible() && await expand.getAttribute('aria-expanded')==='false') await expand.click()
    await id('record-payment').first().click()
    await id('payment-date').fill('2025-01-15')
    await id('payment-amount').fill(local('45.25'))
    await id('payment-save').click()
    await id('payment-dialog').waitFor({state:'hidden'})
    await id('extra').fill(local('190.50'))
    await id('due-reminder').nth(1).click()
    await id('reminder-date').fill('2031-04-20')
    await id('reminder-time').fill('14:25')
    await id('reminder-save').click()
    await close()
    const saved = name==='desktop'
    const debtsOnly = name==='android'
    const keepPayment = name==='iphone'
    if (saved) {
      await id('history').click()
      await id('save-device').check()
      await close()
    }
    const initial = await snapshot()
    assert.equal(initial.monthly,local('190.50'))
    await id('windfall-open').focus()
    await p.keyboard.press('Enter')
    await id('windfall-amount').fill('0')
    await id('windfall-compare').click()
    await id('windfall-error').waitFor()
    await id('windfall-amount').fill(local('2000.25'))
    await id('windfall-date').fill('2025-01-14')
    await id('windfall-compare').click()
    await id('windfall-error').waitFor()
    await id('windfall-date').fill('2025-01-15')
    await id('windfall-compare').click()
    await id('windfall-base').waitFor()
    assert.equal(await id('windfall-choice').count(),3)
    assert.equal((await id('windfall-leftover').innerText()).replace(/\D/g,''),'57475')
    const snowball = await id('windfall-results').innerText()
    await shot('extra')
    if (device.isMobile) {
      await id('windfall-dialog').evaluate(dialog=>dialog.scrollTop=dialog.scrollHeight)
      await shot('results')
    }
    await id('windfall-avalanche').click()
    assert.notEqual(await id('windfall-results').innerText(),snowball)
    await id('windfall-hybrid').click()
    assert.equal(await id('windfall-hybrid').getAttribute('aria-pressed'),'true')
    await id('windfall-date').fill('2040-01-15')
    assert.equal(await id('windfall-results').count(),0)
    await id('windfall-compare').click()
    await id('windfall-empty').waitFor()
    await close()
    assert.deepEqual(await snapshot(),initial)
    await history(1,1,saved)
    await id('view-original').click()
    const original = await p.locator('.comparison').textContent()
    await id('windfall-open').click()
    assert.match((await id('windfall-plan').innerText()).replace(/\D/g,''),/^50000$/)
    await close()
    await id('view-current').click()
    assert.deepEqual(await snapshot(),initial)
    console.log(name,'offline comparison, three strategies, reference, date, excess and unchanged records')

    const backup = async partial => {
      await id('backup-open').click()
      await id('backup-password').waitFor()
      if (partial) {
        await id('backup-debt').last().uncheck()
        await id('backup-dialog').locator('summary').click()
        if (debtsOnly) {
          await id('backup-plan').uncheck()
          assert.ok(await id('backup-entry').isDisabled())
        } else if (keepPayment) await id('backup-reminder').uncheck()
        else await id('backup-entry').uncheck()
        assert.ok(await id('backup-original').isDisabled())
      } else {
        await shot('selection')
        assert.deepEqual(downloads,[])
      }
      await id('backup-password').fill(password)
      await id('backup-confirm-password').fill(password)
      const wait = p.waitForEvent('download')
      await id('backup-download').click()
      const file = await wait
      const buffer = await readFile(await file.path())
      assert.match(file.suggestedFilename(),/\.debtrelay$/)
      assert.ok(!buffer.toString().includes(password))
      assert.doesNotMatch(buffer.toString(),/2025-01-15|2031-04-20|America\/Mexico_City|19050n|"entries"|"reminders"/)
      await close()
      return {name:file.suggestedFilename(),mimeType:'application/octet-stream',buffer}
    }
    const review = async (file,key=password,valid=true) => {
      await id('backup-open').click()
      await id('backup-restore').click()
      await id('restore-file').setInputFiles(file)
      await id('restore-password').fill(key)
      await id('restore-review').click()
      if (valid) {
        await id('restore-preview').waitFor()
        assert.ok(await id('restore-confirm').isDisabled())
      }
      else {
        await id('backup-dialog').getByRole('alert').waitFor()
        assert.equal(await id('restore-preview').count(),0)
        await close()
      }
    }
    const confirm = async () => {
      const acknowledgement = id('restore-preview').getByRole('checkbox')
      await acknowledgement.check()
      await id('restore-confirm').click()
    }
    const full = await backup(false)
    const partial = await backup(true)
    assert.equal(downloads.length,2)
    assert.deepEqual(await snapshot(),initial)
    await id('extra').fill(local('77.00'))
    const changed = await snapshot()
    await review(full,'wrong',false)
    assert.deepEqual(await snapshot(),changed)
    await review({...full,buffer:full.buffer.subarray(0,full.buffer.length-1)},password,false)
    assert.deepEqual(await snapshot(),changed)
    await review(full)
    await shot('review')
    assert.equal(await id('restore-password').count(),0)
    const details = id('restore-preview').locator('details')
    assert.equal(await details.count(),3)
    for (const [index,amount] of ['190.50','180.00','45.25'].entries()) {
      const panel = details.nth(index)
      await panel.locator('summary').click()
      assert.ok((await panel.innerText()).includes(local(amount)))
      await panel.locator('summary').click()
    }
    assert.deepEqual(await snapshot(),changed)
    await id('restore-cancel').click()
    if (await id('backup-dialog').isVisible()) await close()
    assert.deepEqual(await snapshot(),changed)
    if (saved) {
      await review(full)
      await p.evaluate(()=>{
        window.previousWrite=Storage.prototype.setItem
        Storage.prototype.setItem=()=>{throw new DOMException('Storage full','QuotaExceededError')}
      })
      await confirm()
      await id('backup-dialog').getByRole('alert').waitFor()
      await p.evaluate(()=>{Storage.prototype.setItem=window.previousWrite})
      await close()
      assert.deepEqual(await snapshot(),changed)
    } else {
      await id('clear').click()
      await id('confirm').click()
      assert.equal(await id('windfall-open').count(),0)
    }
    await review(full)
    await confirm()
    await id('restored').waitFor()
    assert.deepEqual(await snapshot(),initial)
    await history(1,1,saved)
    await id('view-original').click()
    assert.equal(await p.locator('.comparison').textContent(),original)
    await id('view-current').click()
    await review(partial)
    await confirm()
    await id('backup-dialog').waitFor({state:'hidden'})
    assert.equal(await id('record-payment').count(),2)
    await history(keepPayment ? 1 : 0,keepPayment ? 0 : 1,saved)
    assert.equal(await id('view-original').count(),keepPayment ? 1 : 0)
    assert.equal(await id('extra').inputValue(),local(debtsOnly ? '0.00' : '190.50'))
    if (saved) {
      await p.reload({waitUntil:'domcontentloaded'})
      await history(0,1,true)
      assert.equal(await id('record-payment').count(),2)
    } else assert.equal(await storage(),'{"separate-app:setting":"untouched"}')
    assert.equal(downloads.length,2)
    assert.deepEqual(errors,[])
    console.log(name,locale,'offline encrypted files, selected records, password, damage, cancellation, restoration, storage, layout')
  } finally {
    await browser.close()
  }
}
