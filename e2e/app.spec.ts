import { expect, test } from '@playwright/test'

test('anonymous comparison, accessible forms, private requests, themes and mobile layout', async ({ page, baseURL }) => {
  const unexpected: string[] = []
  const errors: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.origin !== new URL(baseURL!).origin || request.method() !== 'GET' || url.search) unexpected.push(request.url())
  })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('买得起，也住得从容。')
  await expect(page.locator('.compare-cell')).toHaveCount(16)
  await expect(page.getByTestId('cash-balance')).not.toHaveText('待核验')
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  for (const title of ['家庭收支', '贷款参数', '数据与方法', '方案管理', '测算总览']) {
    await page.getByRole('button', { name: title, exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  await page.getByRole('button', { name: '切换深色模式' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('button', { name: '切换浅色模式' }).click()
  expect(await page.getByRole('main').innerText()).not.toMatch(/NaN|Infinity/)
  expect(unexpected).toEqual([])
  expect(errors).toEqual([])
})

test('invalid input suspends calculations, missing bidrag is explicit and forecast is not called a quote', async ({ page }) => {
  await page.goto('./')
  await page.getByLabel('房价 / 购入价格', { exact: true }).fill('')
  await expect(page.getByRole('alert')).toContainText('输入无效')
  await expect(page.getByTestId('cash-balance')).toHaveText('待核验')
  await page.getByLabel('房价 / 购入价格', { exact: true }).fill('3200000')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: '新建我的方案', exact: false }).click()
  await page.getByRole('button', { name: '测算总览', exact: true }).click()
  await expect(page.locator('.compare-cell').first()).toContainText('需要已核验 bidrag')
  await page.getByRole('button', { name: '贷款参数', exact: true }).click()
  const card = page.locator('.loan-editor').filter({ has: page.getByRole('heading', { name: 'FlexLån F3', exact: true }) })
  await card.getByLabel('利率数据性质').selectOption('forecast')
  await expect(card.locator('.rate-kind')).toHaveText('预测情景 · 非当前报价')
})

test('scenario JSON round-trip, saved scenarios and explicit local deletion', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '方案管理', exact: true }).click()
  await page.getByLabel('方案名称', { exact: true }).fill('匿名测试方案')
  await page.getByRole('button', { name: '保存 / 覆盖同名方案' }).click()
  await expect(page.locator('.saved-row')).toContainText('匿名测试方案')
  const stored = await page.evaluate(() => localStorage.getItem('cph-finance:saved:v1'))
  expect(stored).toContain('匿名测试方案')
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
  await expect(page.getByTestId('cash-balance')).not.toHaveText('待核验')
  await page.getByRole('button', { name: '数据与方法', exact: true }).click()
  await expect(page.getByRole('button', { name: '应用已核验来源到当前方案' })).toBeDisabled()
  await expect(page.locator('.alert')).toContainText('获取或格式校验失败')
})
