import { expect, test, type Download, type Page } from '@playwright/test'

const cjk = /[\u4e00-\u9fff]/
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
// Anonymous payslip with a current-period column and a year-to-date column.
const ytdRows = [
  ['Tekst', 'Beløb', 'Akkumuleret'],
  ['Månedsløn', '40.000,00', '440.000,00'],
  ['Medarbejderaktier', '-2.000,00', '-22.000,00'],
  ['Pension egen andel', '-1.600,00', '-17.600,00'],
  ['ATP', '-99,00', '-1.089,00'],
  ['AM-bidrag', '-2.904,08', '-31.944,88'],
  ['Trækprocent 38 %', '', ''],
  ['A-skat', '-11.459,49', '-126.054,39'],
  ['Til udbetaling', '21.937,43', '241.311,73'],
]
const payslipHtml = (body: string) => `<html><body style="font:16px Arial;margin:40px">${body}</body></html>`
const tableHtml = payslipHtml(`<h2>Lønseddel</h2><table style="border-collapse:collapse">${ytdRows.map(r => `<tr>${r.map(c => `<td style="padding:4px 40px 4px 0">${c}</td>`).join('')}</tr>`).join('')}</table>`)
const readDownload = async (d: Download) => { let t = ''; for await (const c of await d.createReadStream()) t += c; return t }
const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()

test('three-step wizard in Chinese: income model, interest models, analysis, privacy and layout', async ({ page, baseURL }) => {
  const unexpected: string[] = []
  const errors: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.origin !== new URL(baseURL!).origin || request.method() !== 'GET' || url.search) unexpected.push(request.url())
  })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 1 步 · 先看清家庭经济状况')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  expect(await noOverflow(page)).toBe(true)

  const net = page.getByTestId('net-income')
  const before = await net.innerText()
  await page.getByLabel('购股计划比例（0–15%）').fill('15')
  await expect(page.getByTestId('share-value')).toHaveText('15%')
  await expect(net).not.toHaveText(before)
  await page.getByLabel('购股比例（精确输入）', { exact: true }).fill('5')
  await expect(net).toHaveText(before)
  await expect(page.getByRole('region', { name: '税后收入计算过程' })).toContainText('AM-bidrag 8%')

  await page.getByTestId('next-step').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 2 步 · 房价、首付与利息模式')
  expect(await noOverflow(page)).toBe(true)
  await page.getByRole('checkbox', { name: /FlexKort/ }).uncheck()
  await page.getByRole('button', { name: '按房价与首付自动生成' }).click()
  await expect(page.locator('.loan-editor')).toHaveCount(3)

  await page.getByTestId('next-step').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 3 步 · 分析结果')
  await expect(page.getByTestId('verdict')).toContainText('不是银行审批')
  await expect(page.getByTestId('cash-balance')).not.toHaveText('待核验')
  await expect(page.locator('.compare-cell')).toHaveCount(12)
  await expect(page.getByTestId('model-table').locator('thead th')).toHaveCount(4)
  expect(await page.getByTestId('insights').locator('li').count()).toBeGreaterThan(3)
  await expect(page.getByTestId('spend-bars')).toContainText('汽车保险')
  await page.getByLabel('利息模式', { exact: true }).selectOption('f3')
  await expect(page.getByTestId('stress-3')).toBeVisible()
  expect(await noOverflow(page)).toBe(true)

  await page.getByRole('button', { name: '上一步' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 2 步 · 房价、首付与利息模式')
  for (const title of ['数据与方法', '方案管理', '3 分析结果']) {
    await nav(page, title)
    expect(await noOverflow(page)).toBe(true)
  }
  await page.getByRole('button', { name: '切换深色模式' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await noOverflow(page)).toBe(true)
  expect(await page.getByRole('main').innerText()).not.toMatch(/NaN|Infinity/)
  expect(unexpected).toEqual([])
  expect(errors).toEqual([])
})

test('English toggle translates every page, persists and switches back', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('lang-toggle').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Step 1 · Your household finances')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'Skip OCR, enter manually' }).click()
  const pages = ['1 Finances', '2 Home & loan', '3 Analysis', 'Data & method', 'Plans']
  for (const name of pages) {
    if (name !== '1 Finances') await nav(page, name)
    const text = (await page.locator('body').innerText()).replace('中文', '')
    expect(text, name).not.toMatch(cjk)
    expect(text).not.toMatch(/NaN|Infinity/)
    expect(await noOverflow(page)).toBe(true)
  }
  await page.getByRole('button', { name: 'Start my own plan' }).click()
  await nav(page, '3 Analysis')
  await expect(page.locator('.compare-cell').first()).toContainText('Verified bidrag required')
  expect((await page.locator('body').innerText()).replace('中文', '')).not.toMatch(cjk)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Step 1 · Your household finances')
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['cph-finance:lang:v1'])
  await page.getByRole('button', { name: '切换到中文' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 1 步 · 先看清家庭经济状况')
})

test('invalid input suspends calculations, missing bidrag is explicit and forecast is not called a quote', async ({ page }) => {
  await page.goto('./')
  await nav(page, '2 购房与贷款')
  await page.getByLabel('买房总价 / 购入价格', { exact: true }).fill('')
  await expect(page.getByRole('alert')).toContainText('输入无效')
  await expect(page.getByRole('button', { name: '下一步：查看分析' })).toBeVisible()
  await page.getByLabel('买房总价 / 购入价格', { exact: true }).fill('3200000')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: '新建我的方案', exact: false }).click()
  await nav(page, '3 分析结果')
  await expect(page.locator('.compare-cell').first()).toContainText('需要已核验 bidrag')
  await expect(page.getByTestId('verdict')).toContainText('暂无法分析')
  await nav(page, '2 购房与贷款')
  const card = page.locator('.loan-editor').filter({ has: page.getByRole('heading', { name: 'FlexLån F3', exact: true }) })
  await card.getByLabel('利率数据性质').selectOption('forecast')
  await expect(card.locator('.rate-kind')).toHaveText('预测情景 · 非当前报价')
})

test('scenario JSON round-trip, saved scenarios and explicit local deletion', async ({ page }) => {
  await page.goto('./')
  await nav(page, '方案管理')
  await page.getByLabel('方案名称', { exact: true }).fill('匿名测试方案')
  await page.getByRole('button', { name: '保存 / 覆盖同名方案' }).click()
  await expect(page.locator('.saved-row')).toContainText('匿名测试方案')
  expect(await page.evaluate(() => localStorage.getItem('cph-finance:saved:v1'))).toContain('匿名测试方案')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON', exact: true }).click()
  const file = await download
  await page.getByLabel('方案名称', { exact: true }).fill('改名后的方案')
  await page.locator('input[type=file]').setInputFiles((await file.path())!)
  await expect(page.getByLabel('方案名称', { exact: true })).toHaveValue('匿名测试方案')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清除本工具数据', exact: true }).click()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await expect(page.getByLabel('方案名称', { exact: true })).toHaveValue('匿名演示方案')
})

test('data failure is visible without destroying a user scenario', async ({ page }) => {
  await page.route('**/market-data.json', route => route.fulfill({ status: 503, body: 'unavailable' }))
  await page.goto('./')
  await expect(page.locator('.source-strip')).toContainText('获取失败')
  await nav(page, '3 分析结果')
  await expect(page.getByTestId('cash-balance')).not.toHaveText('待核验')
  await nav(page, '数据与方法')
  await expect(page.getByRole('button', { name: '应用已核验来源到当前方案' })).toBeDisabled()
  await expect(page.locator('.alert')).toContainText('获取或格式校验失败')
})

test('manual payslip fallback creates a numbers-only local salary preset', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '跳过识别，手动填写' }).click()
  const review = page.locator('.ocr-table')
  await review.getByLabel('税前月工资 / Månedsløn', { exact: true }).fill('40000')
  await review.getByLabel('购股扣款 / Medarbejderaktier', { exact: true }).fill('2800')
  await review.getByLabel('扣税比例 / Trækprocent', { exact: true }).fill('37')
  expect(await noOverflow(page)).toBe(true)
  await page.getByRole('button', { name: '确认并应用到税后收入估算' }).click()
  await expect(page.getByLabel('税前月工资', { exact: true })).toHaveValue('40000')
  await expect(page.getByTestId('share-value')).toHaveText('7%')
  await expect(page.getByRole('status').filter({ hasText: '未识别实发金额' })).toBeVisible()
  await page.getByLabel('工资预设名称').fill('匿名预设')
  await page.getByRole('button', { name: '保存为本机工资预设' }).click()
  const stored = await page.evaluate(() => localStorage.getItem('cph-finance:salary-presets:v1'))
  expect(stored).toContain('"gross":40000')
  expect(stored).not.toMatch(/data:|blob:|base64/)
  await expect(page.locator('.preset-list')).toContainText('匿名预设')
})

test('payslip image is recognised locally with bundled OCR assets only', async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'OCR runtime is exercised once; mobile covers the manual flow')
  test.setTimeout(120_000)
  const requests: string[] = []
  page.on('request', r => requests.push(`${r.method()} ${r.url()}`))
  await page.goto('./')
  const png = await page.evaluate(rows => {
    const c = document.createElement('canvas'); c.width = 1500; c.height = 90 * rows.length + 60
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = '#000'; g.font = '40px Arial'
    rows.forEach((cells, k) => cells.forEach((cell, j) => g.fillText(cell, [40, 640, 1040][j], 80 + k * 90)))
    return c.toDataURL('image/png').split(',')[1]
  }, ytdRows)
  await page.getByTestId('payslip-input').setInputFiles({ name: 'anonymous.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByRole('button', { name: '确认并应用到税后收入估算' })).toBeVisible({ timeout: 90_000 })
  await expect(page.getByLabel('税前月工资 / Månedsløn', { exact: true })).toHaveValue('40000')
  await expect(page.getByLabel('实发 / Til udbetaling', { exact: true })).toHaveValue('21937.43')
  await page.getByRole('button', { name: '确认并应用到税后收入估算' }).click()
  await expect(page.getByLabel('税前月工资', { exact: true })).toHaveValue('40000')
  await expect(page.getByTestId('net-income')).toHaveText('21.937,43 kr.')
  await expect(page.getByTestId('income-basis')).toHaveText('实际 · 工资单')
  const origin = new URL(baseURL!).origin
  expect(requests.filter(r => !r.startsWith(`GET ${origin}`) && !r.startsWith('GET blob:') && !r.startsWith('GET data:'))).toEqual([])
  expect(requests.some(r => r.includes('/ocr/lang/dan.traineddata.gz'))).toBe(true)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('text PDF payslip is read without OCR and applied to the øre', async ({ page, context, baseURL }) => {
  const maker = await context.newPage()
  await maker.setContent(tableHtml)
  const pdf = await maker.pdf({ format: 'A4' })
  await maker.close()
  const requests: string[] = []
  page.on('request', r => requests.push(r.url()))
  await page.goto('./')
  await page.getByTestId('payslip-input').setInputFiles({ name: 'anonymous.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page.getByTestId('read-summary')).toContainText('PDF 文本页 1、本机 OCR 扫描页 0', { timeout: 30_000 })
  const review = page.locator('.ocr-table')
  await expect(review.getByLabel('税前月工资 / Månedsløn', { exact: true })).toHaveValue('40000')
  await expect(review.getByLabel('实发 / Til udbetaling', { exact: true })).toHaveValue('21937.43')
  await page.getByRole('button', { name: '确认并应用到税后收入估算' }).click()
  await expect(page.getByTestId('net-income')).toHaveText('21.937,43 kr.')
  await expect(page.getByTestId('income-basis')).toHaveText('实际 · 工资单')
  await page.getByLabel('购股比例（精确输入）', { exact: true }).fill('10')
  await expect(page.getByTestId('income-basis')).toHaveText('估算 · 基于工资单')
  await expect(page.getByTestId('net-income')).not.toHaveText('21.937,43 kr.')
  expect(await page.getByRole('main').innerText()).not.toMatch(/NaN|Infinity/)
  await nav(page, '3 分析结果')
  await expect(page.getByTestId('problem-list')).toHaveCount(0)
  const origin = new URL(baseURL!).origin
  expect(requests.filter(u => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([])
  expect(requests.some(u => u.includes('/ocr/'))).toBe(false)
  expect(requests.some(u => u.includes('/pdfjs/pdf.worker.min.mjs'))).toBe(true)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('scanned PDF pages are read with local OCR', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'OCR runtime is exercised on desktop only')
  test.setTimeout(150_000)
  const maker = await context.newPage()
  await maker.setContent(payslipHtml('<canvas id="c" width="1500" height="900"></canvas>'))
  await maker.evaluate(rows => {
    const c = document.getElementById('c') as HTMLCanvasElement
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = '#000'; g.font = '40px Arial'
    rows.forEach((cells, k) => cells.forEach((cell, j) => g.fillText(cell, [40, 640, 1040][j], 80 + k * 90)))
    const img = document.createElement('img'); img.src = c.toDataURL('image/png'); img.style.width = '700px'
    c.replaceWith(img)
  }, ytdRows)
  const pdf = await maker.pdf({ format: 'A4' })
  await maker.close()
  await page.goto('./')
  await page.getByTestId('payslip-input').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page.getByTestId('read-summary')).toContainText('本机 OCR 扫描页 1', { timeout: 120_000 })
  await expect(page.locator('.ocr-table').getByLabel('税前月工资 / Månedsløn', { exact: true })).toHaveValue('40000')
  await expect(page.locator('.ocr-table').getByLabel('实发 / Til udbetaling', { exact: true })).toHaveValue('21937.43')
})

test('damaged PDF gives a bilingual, recoverable error', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('payslip-input').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 this is not really a pdf') })
  await expect(page.getByRole('alert')).toContainText('PDF 文件已损坏', { timeout: 30_000 })
  await page.getByTestId('lang-toggle').click()
  await expect(page.getByRole('alert')).toContainText('The PDF is damaged')
  await expect(page.getByRole('button', { name: 'Skip OCR, enter manually' })).toBeEnabled()
})

test('a plan polluted by an impossible tax rate can be found, fixed, analysed and exported', async ({ page }) => {
  await page.goto('./')
  await nav(page, '方案管理')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON', exact: true }).click()
  const raw = JSON.parse(await readDownload(await download))
  raw.scenario.income.taxRate = 300
  raw.scenario.name = '匿名污染方案'
  await page.locator('input[type=file]').setInputFiles({ name: 'polluted.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(raw)) })
  await expect(page.getByLabel('方案名称', { exact: true })).toHaveValue('匿名污染方案')
  await nav(page, '3 分析结果')
  const problems = page.getByTestId('problem-list')
  await expect(problems).toContainText('扣税比例 / Trækprocent为 300%，超出 0–70%')
  expect(await page.getByRole('main').innerText()).not.toContain('Too big')
  await nav(page, '方案管理')
  let exported = false
  page.on('download', () => { exported = true })
  await page.getByRole('button', { name: '导出 JSON', exact: true }).click()
  await expect(page.locator('.notice')).toContainText('请先修正无效输入')
  expect(exported).toBe(false)
  await problems.getByRole('button', { name: '去修正' }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 1 步 · 先看清家庭经济状况')
  const rate = page.locator('[data-field="income.taxRate"]')
  await expect(rate).toBeFocused()
  await expect(rate).toHaveAttribute('aria-invalid', 'true')
  await page.getByRole('button', { name: '直接输入税后' }).click()
  await expect(problems).toHaveCount(0)
  await page.getByRole('button', { name: '由税前工资估算' }).click()
  await expect(problems).toBeVisible()
  await page.locator('[data-field="income.taxRate"]').fill('40')
  await expect(problems).toHaveCount(0)
  await nav(page, '3 分析结果')
  await expect(page.getByTestId('cash-balance')).not.toHaveText('待核验')
  await expect(page.getByTestId('verdict')).not.toContainText('暂无法分析')
  await nav(page, '方案管理')
  const ok = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON', exact: true }).click()
  expect(JSON.parse(await readDownload(await ok)).scenario.income.taxRate).toBe(40)
})

test('English problem list for a polluted plan has no Chinese', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('lang-toggle').click()
  await nav(page, 'Plans')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click()
  const raw = JSON.parse(await readDownload(await download))
  raw.scenario.income.taxRate = 300
  raw.scenario.name = 'Anon'
  await page.locator('input[type=file]').setInputFiles({ name: 'polluted.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(raw)) })
  await nav(page, '3 Analysis')
  await expect(page.getByTestId('problem-list')).toContainText('outside 0–70%')
  expect((await page.locator('body').innerText()).replace('中文', '')).not.toMatch(cjk)
  expect(await noOverflow(page)).toBe(true)
})
