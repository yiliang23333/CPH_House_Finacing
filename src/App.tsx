import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { analyse, type Level, type Verdict } from './analysis'
import { budget, calculate, comparisonCsv, type Calculation } from './finance'
import { LangContext, readLang, storeLang, trMsg, type Lang } from './i18n'
import { applyMarket, emptyMarket, marketSchema, type Market } from './market'
import { budgetKeys, createScenario, expenseNames, expenseNamesEn, productNames, products, scenarioSchema, type LoanInput, type Product, type Scenario } from './model'
import { EconomyStep } from './EconomyStep'
import { incomeProblems } from './income'
import { LoanDetail, LoanEditor, Sources } from './panels'
import { download, keys, parseImport, readAuto, readSaved } from './storage'
import { Check, Field, Icon, invalidContext, kindNames, money, pct, SectionTitle, Select, SourceLink } from './ui'

type Tab = 'economy' | 'purchase' | 'analysis' | 'sources' | 'scenarios'
const steps = ['economy', 'purchase', 'analysis'] as const
const productInfo: Record<Product, [string, string]> = {
  fixed: ['固定利率：整个期限内利率不变；债券价格低于 100 时名义本金更高。', 'Fixed rate for the whole term; a bond price below 100 means a higher nominal principal.'],
  kort: ['FlexKort：利率每半年随短期利率重置，通常较低但波动最大。', 'FlexKort: resets every six months with short-term rates — usually lowest, most volatile.'],
  f3: ['F3：每 3 年再融资并重置利率。', 'F3: refinanced and repriced every 3 years.'],
  f5: ['F5：每 5 年再融资并重置利率。', 'F5: refinanced and repriced every 5 years.'],
}
const verdictText: Record<Verdict, [string, string, string, string]> = {
  comfortable: ['较从容', 'Comfortable', '按当前输入，月度结余、压力测试和缓冲都在你设置的目标之上。', 'With these inputs, monthly cash, the stress test and your buffer all stay above your targets.'],
  tight: ['偏紧', 'Tight', '日常可以覆盖，但利率上升、负债比或现金缓冲中至少一项偏紧。', 'Day-to-day costs are covered, but rate stress, debt factor or cash buffer is tight.'],
  stretched: ['吃力', 'Stretched', '月度结余低于储备目标，或利率上升后出现缺口。', 'Monthly cash is below your reserve target, or a rate rise creates a shortfall.'],
  shortfall: ['资金缺口', 'Shortfall', '每月现金流或成交资金为负，需要调整房价、首付、贷款或开销。', 'Monthly cash flow or closing funds are negative; adjust price, down payment, loan or spending.'],
  unavailable: ['暂无法分析', 'Not available', '缺少有效输入或已核验的费用，无法给出数字。', 'Inputs are invalid or costs are unverified, so no figures are shown.'],
}
const levelMark: Record<Level, string> = { good: '✓', info: 'i', warn: '!', risk: '×' }
const economyKeys = new Set(['income', 'expenses', 'livingTotal', 'livingMode', 'additionalNet', 'otherGross', 'liquidSavings', 'existingDebt', 'unusedCredit', 'reserve', 'taxAlreadyIncluded'])

function App() {
  const [lang, setLang] = useState<Lang>(readLang)
  const t = useCallback((zh: string, en: string) => lang === 'en' ? en : zh, [lang])
  const [s, setS] = useState<Scenario>(() => createScenario())
  const [tab, setTab] = useState<Tab>('economy')
  const [selection, setSelection] = useState<{ product: Product; index: number }>({ product: 'fixed', index: 0 })
  const [notice, setNotice] = useState('')
  const [autoSave, setAutoSave] = useState(false)
  const [saved, setSaved] = useState<Scenario[]>([])
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [invalids, setInvalids] = useState<Record<string, boolean>>({})
  const [market, setMarket] = useState<Market>(emptyMarket)
  const [loadingMarket, setLoadingMarket] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const pageHeading = useRef<HTMLHeadingElement>(null)
  const markInvalid = useCallback((id: string, invalid: boolean) => {
    setInvalids(prev => prev[id] === invalid || (!invalid && !(id in prev)) ? prev : { ...prev, [id]: invalid })
  }, [])
  const loadMarket = useCallback(async () => {
    setLoadingMarket(true)
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}market-data.json`, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (!response.ok) throw new Error('status ' + response.status)
      const text = await response.text()
      if (text.length > 100_000) throw new Error('size')
      setMarket(marketSchema.parse(JSON.parse(text)))
    } catch {
      setMarket(prev => ({ ...prev, status: 'failed', message: '公开数据获取或格式校验失败；保留既有输入，不会使用假报价。', lastAttempt: new Date().toISOString() }))
    } finally { setLoadingMarket(false) }
  }, [])
  useEffect(() => {
    try {
      const loaded = readAuto()
      if (loaded) { setS(loaded); setAutoSave(true) }
      setSaved(readSaved())
    } catch { setNotice(readLang() === 'en' ? 'Locally saved data is corrupt or storage is blocked; nothing was loaded. Import a valid backup or clear local data.' : '本机保存的数据损坏或浏览器禁止存储；未自动载入。可导入有效备份或清除本机记录。') }
    void loadMarket()
  }, [loadMarket])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
    document.title = lang === 'en' ? 'CPH Home Finance · Danish home purchase cash flow' : '住有所算 · 丹麦购房现金流'
  }, [lang])
  useEffect(() => {
    if (!autoSave || !scenarioSchema.safeParse(s).success) return
    try { localStorage.setItem(keys.auto, JSON.stringify(s)) }
    catch { setNotice(t('自动保存失败：浏览器存储不可用或空间不足，请导出 JSON 备份。', 'Auto-save failed: storage is unavailable or full. Export a JSON backup.')); setAutoSave(false) }
  }, [s, autoSave, t])
  const update = <K extends keyof Scenario,>(key: K, value: Scenario[K]) => setS(prev => ({ ...prev, [key]: value }))
  const updateLoan = (p: Product, patch: Partial<LoanInput>) => setS(prev => ({ ...prev, loans: { ...prev.loans, [p]: { ...prev.loans[p], ...patch } } }))
  const b = useMemo(() => budget(s), [s])
  const validation = scenarioSchema.safeParse(s)
  const fieldErrors = Object.values(invalids).filter(Boolean).length
  const invalid = fieldErrors > 0 || !validation.success
  const problems = useMemo(() => {
    const list: { key: string; text: string; field?: string; tab: Tab }[] = incomeProblems(s.income).map(p => ({ key: `income.${p.field}.${p.text.en}`, text: lang === 'en' ? p.text.en : p.text.zh, field: p.field && `income.${p.field}`, tab: 'economy' }))
    if (!validation.success) for (const issue of validation.error.issues) {
      if (issue.path[0] === 'income' && issue.code === 'custom') continue
      const path = issue.path.map(String).join('.')
      list.push({ key: `${path}.${issue.code}.${issue.message}`, text: `${path || t('方案', 'Plan')}: ${trMsg(issue.message, lang)}`, field: path, tab: economyKeys.has(String(issue.path[0])) ? 'economy' : 'purchase' })
    }
    return list
  }, [s.income, validation, lang, t])
  const comparisons = useMemo(() => Object.fromEntries(products.map(p => [p, s.amounts.map(amount => calculate(s, p, amount))])) as Record<Product, Calculation[]>, [s])
  const product = s.selected.includes(selection.product) ? selection.product : s.selected[0] ?? 'fixed'
  const chosen = comparisons[product][selection.index]
  const r = !invalid && chosen.ok ? chosen.value : null
  const analysis = useMemo(() => invalid ? null : analyse(s, product, selection.index), [s, product, selection.index, invalid])
  const go = (next: Tab) => { setTab(next); requestAnimationFrame(() => { window.scrollTo({ top: 0 }); pageHeading.current?.focus() }) }
  // Jump to the step holding the problem and focus the exact input, so the user corrects it explicitly.
  const fix = (next: Tab, field?: string) => {
    if (field?.startsWith('income.') && field !== 'income.directNet' && s.income.mode === 'direct') setS(prev => ({ ...prev, income: { ...prev.income, mode: 'estimate' } }))
    if (field && /^income\.ref/.test(field) && !s.income.calibrate) setS(prev => ({ ...prev, income: { ...prev.income, calibrate: true } }))
    setTab(next)
    window.setTimeout(() => {
      const el = (field && document.querySelector<HTMLInputElement>(`[data-field="${field}"]`)) || document.querySelector<HTMLInputElement>('main input[aria-invalid="true"]')
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus() } else pageHeading.current?.focus()
    }, 60)
  }
  const switchLang = () => { const next = lang === 'en' ? 'zh' : 'en'; setLang(next); storeLang(next) }
  const replaceScenario = (next: Scenario) => { setS(structuredClone(next)); setInvalids({}); setNotice(t('已载入方案。所有金额仅在此浏览器处理。', 'Plan loaded. All amounts stay in this browser.')) }
  const canExport = () => {
    if (invalid) { setNotice(t('请先修正无效输入，未导出旧计算。', 'Fix invalid inputs first; nothing was exported.')); return false }
    return true
  }
  const saveScenario = () => {
    if (!canExport()) return
    try {
      if (saved.length >= 30 && !saved.some(x => x.name === s.name)) throw new Error('最多保存 30 个方案，请先删除旧方案')
      const next = [...saved.filter(x => x.name !== s.name), structuredClone(s)]
      localStorage.setItem(keys.saved, JSON.stringify(next)); setSaved(next)
      setNotice(t('方案已保存到此设备；同名方案会被替换。', 'Plan saved on this device; a plan with the same name is replaced.'))
    } catch (error) { setNotice(error instanceof Error ? trMsg(error.message, lang) : t('保存失败，请导出备份', 'Saving failed; export a backup')) }
  }
  const persistSaved = (next: Scenario[]) => {
    try { localStorage.setItem(keys.saved, JSON.stringify(next)); setSaved(next); setNotice(t('已删除所选本机方案。', 'Selected local plan deleted.')) }
    catch { setNotice(t('删除失败：浏览器存储不可用。', 'Delete failed: browser storage is unavailable.')) }
  }
  const autoAmounts = () => {
    const need = Math.max(0, s.price - s.downPayment)
    const cap = Math.floor(s.valuation * 0.8 / 10000) * 10000
    const top = Math.max(10000, Math.min(Math.ceil(need / 10000) * 10000, cap))
    const amounts = [0.85, 0.9, 0.95, 1].map(f => Math.max(10000, Math.round(top * f / 10000) * 10000)) as Scenario['amounts']
    update('amounts', amounts); setSelection(sel => ({ ...sel, index: 3 }))
    setNotice(t('已按“房价 − 首付”与 80% 估值上限生成 4 个对比额度；不足部分由银行贷款补足。', 'Generated 4 amounts from price − down payment, capped at 80% of valuation; any gap is covered by the bank loan.'))
  }
  const titles: Record<Tab, [string, string, string, string]> = {
    economy: ['第 1 步 · 先看清家庭经济状况', '上传工资单或手动填写税前工资与购股比例，自动估算税后收入，并细分车、餐饮、娱乐、交通等开支。', 'Step 1 · Your household finances', 'Upload a payslip or enter gross salary and share-plan rate to estimate net income, then itemise car, food, entertainment and transport costs.'],
    purchase: ['第 2 步 · 房价、首付与利息模式', '填写买房总价、首付和贷款额度，选择要比较的利息模式，并核验利率与 bidrag。', 'Step 2 · Price, down payment and interest model', 'Enter the purchase price, down payment and loan amounts, choose interest models to compare, and verify rates and bidrag.'],
    analysis: ['第 3 步 · 分析结果', '在所选利息模式下比较月供、税后现金流、LTV、一次性资金和压力测试。仅为参考指标，不预测银行审批。', 'Step 3 · Analysis', 'Compare payments, after-tax cash flow, LTV, upfront cash and stress tests across the chosen models. Reference figures only — not a bank decision.'],
    sources: ['先看来源，再看数字。', '当前报价、历史记录、预测与假设，永远不是同一回事。', 'Sources first, numbers second.', 'Current quotes, history, forecasts and assumptions are never the same thing.'],
    scenarios: ['为不同的未来，留一份方案。', '场景只保存在你的设备。导出文件包含财务输入，请自行妥善保管。', 'Keep a plan for each possible future.', 'Plans are stored only on your device. Exported files contain financial inputs — keep them safe.'],
  }
  const stepIndex = steps.indexOf(tab as typeof steps[number])
  const navItems = [['economy', 'wallet', t('1 经济状况', '1 Finances')], ['purchase', 'home', t('2 购房与贷款', '2 Home & loan')], ['analysis', 'chart', t('3 分析结果', '3 Analysis')], ['sources', 'book', t('数据与方法', 'Data & method')], ['scenarios', 'save', t('方案管理', 'Plans')]] as const
  const cellLabel = (c: Calculation) => !invalid && c.ok ? null : invalid ? t('输入无效', 'Invalid input') : c.ok ? t('待核验', 'Unverified') : trMsg(c.errors[0], lang)

  return <LangContext.Provider value={lang}><invalidContext.Provider value={markInvalid}>
    <a className="skip" href="#main">{t('跳转到主要内容', 'Skip to main content')}</a>
    <header className="topbar">
      <button className="brand" onClick={() => go('economy')} aria-label={t('住有所算首页', 'CPH Home Finance home')}><span className="brand-mark"><Icon /></span><span>{t('住有所算', 'CPH Home')}<small>COPENHAGEN · HOME FINANCE</small></span></button>
      <div className="top-actions">
        <span className="privacy-chip"><Icon name="shield" /> {t('本地计算 · 无账号', 'Local only · no account')}</span>
        <button className="lang-toggle" onClick={switchLang} aria-label={lang === 'en' ? '切换到中文' : 'Switch to English'} data-testid="lang-toggle"><Icon name="globe" /><span lang={lang === 'en' ? 'zh-CN' : 'en'}>{lang === 'en' ? '中文' : 'EN'}</span></button>
        <button className="icon-button" onClick={() => setDark(!dark)} aria-label={dark ? t('切换浅色模式', 'Switch to light mode') : t('切换深色模式', 'Switch to dark mode')}><Icon name="sun" /></button>
        <button className="button small" onClick={() => go('scenarios')}><Icon name="save" />{t('我的方案', 'My plans')}</button>
      </div>
    </header>
    <div className="app-shell">
      <aside className="sidebar">
        <div className="nav-caption">{t('规划下一站', 'PLAN YOUR NEXT HOME')}</div>
        <nav aria-label={t('主要导航', 'Main navigation')}>
          {navItems.map(([id, icon, title]) => <button key={id} className={tab === id ? 'nav-item active' : 'nav-item'} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} />{title}<span aria-hidden="true">›</span></button>)}
        </nav>
        <div className="sidebar-note"><span className="overline">YOUR NEXT CHAPTER</span><h3>{t('不只是一套房，', 'Not just a home,')}<br />{t('也是想要的生活。', 'but the life you want.')}</h3><div className="house-art" aria-hidden="true"><div className="house-roof" /><div className="house-body"><i /><i /><i /></div><div className="tree" /></div><p>{t('先留好现金缓冲，', 'Keep a cash buffer first,')}<br />{t('再出发寻找理想的家。', 'then go find your home.')}</p></div>
        <div className="sidebar-bottom"><Icon name="shield" /><span>{t('没有云端财务档案', 'No cloud financial profile')}<br /><small>{t('不预测银行批准，不提供投资建议', 'No credit decisions, no investment advice')}</small></span></div>
      </aside>
      <main id="main">
        <div className="page-intro"><div><div className="eyebrow"><span /> {t('丹麦购房财务规划', 'Danish home purchase planning')} <span className="muted">/ DKK</span></div><h1 ref={pageHeading} tabIndex={-1}>{lang === 'en' ? titles[tab][2] : titles[tab][0]}</h1><p>{lang === 'en' ? titles[tab][3] : titles[tab][1]}</p></div><span className="outline-tag">{t('仅供参考估算', 'Estimates only')}</span></div>
        {stepIndex >= 0 && <ol className="stepper" aria-label={t('购房测算步骤', 'Planning steps')}>{steps.map((id, k) => <li key={id} className={k === stepIndex ? 'current' : k < stepIndex ? 'done' : ''}><button onClick={() => go(id)} aria-current={k === stepIndex ? 'step' : undefined}><span className="step-no">{k < stepIndex ? '✓' : k + 1}</span><span>{[t('经济状况', 'Finances'), t('购房与贷款', 'Home & loan'), t('分析结果', 'Analysis')][k]}</span></button></li>)}</ol>}
        <div className={`mode-banner ${s.demo ? 'demo' : ''}`}>
          <div><strong>{s.demo ? t('匿名演示模式', 'Anonymous demo mode') : t('个人方案 · 仅在本机', 'Personal plan · this device only')}</strong><span>{s.demo ? t('所有收入、利率及费用都是假设，不是你的财务资料，也不是 RD 报价。', 'All income, rates and costs are assumptions — not your data and not an RD quote.') : t('请核对每项来源和日期；未经确认的 bidrag 不产生精确月供。', 'Check every source and date; unconfirmed bidrag gives no exact payment.')}</span></div>
          <button onClick={() => { replaceScenario(createScenario(!s.demo)); go('economy') }}>{s.demo ? t('新建我的方案', 'Start my own plan') : t('查看匿名演示', 'View anonymous demo')} <Icon name="arrow" /></button>
        </div>
        <div className="source-strip"><span className={`status-dot ${market.status === 'ok' ? 'green' : ''}`} /><span>{t('数据状态：', 'Data status: ')}{market.status === 'ok' ? t('来源已获取 · 请核对报价时点', 'Source fetched · check quote time') : market.status === 'failed' ? t('获取失败 · 手动核验', 'Fetch failed · verify manually') : market.status === 'review-required' ? t('版本变更 · 待人工复核', 'Version changed · review required') : t('手动核验 · 无实时行情', 'Manual verification · no live rates')}</span><button onClick={() => go('sources')}>{t('来源与更新说明 ↗', 'Sources and updates ↗')}</button></div>
        {notice && <div role="status" className="notice"><span>{notice}</span><button onClick={() => setNotice('')} aria-label={t('关闭提示', 'Dismiss')}>×</button></div>}
        {invalid && <div role="alert" className="alert problem-list" data-testid="problem-list"><strong>{t('输入无效，已暂停显示及导出精确结果。请逐项修正：', 'Invalid input: exact results and exports are paused. Fix each item:')}</strong><ul>
          {problems.map(p => <li key={p.key}><span>{p.text}</span> <button className="text-button" onClick={() => fix(p.tab, p.field)}>{t('去修正', 'Fix')} ›</button></li>)}
          {fieldErrors > 0 && <li><span>{t(`当前页有 ${fieldErrors} 个输入框内容无效（标红）。`, `${fieldErrors} input(s) on this page are invalid (marked red).`)}</span> <button className="text-button" onClick={() => fix(steps.includes(tab as typeof steps[number]) ? tab : 'economy')}>{t('去修正', 'Fix')} ›</button></li>}
        </ul></div>}

        {tab === 'economy' && <EconomyStep s={s} setS={setS} notify={setNotice} />}

        {tab === 'purchase' && <div className="form-page">
          <section className="panel"><SectionTitle overline="THE HOME" title={t('买房总价与首付', 'Purchase price and down payment')} /><div className="form-grid">
            <Field label={t('买房总价 / 购入价格', 'Purchase price')} value={s.price} min={1} onChange={v => update('price', v)} />
            <Field label={t('银行评估价值', 'Bank valuation')} value={s.valuation} min={1} onChange={v => update('valuation', v)} hint={t('可能与购入价不同', 'May differ from the price')} />
            <Field label={t('现金首付', 'Cash down payment')} value={s.downPayment} onChange={v => update('downPayment', v)} />
          </div>
            <div className="summary-bar compact"><span>{t('首付比例', 'Down payment')} <b data-testid="down-pct">{pct(s.price > 0 ? s.downPayment / s.price * 100 : 0)}</b></span><span>{t('需融资', 'To finance')} <b>{money(Math.max(0, s.price - s.downPayment))}</b></span><span>{t('80% 抵押上限（估值）', '80% mortgage cap (valuation)')} <b>{money(s.valuation * 0.8)}</b></span><span>{t('首付后剩余现金', 'Cash after down payment')} <b className={s.liquidSavings - s.downPayment < 0 ? 'negative' : ''}>{money(s.liquidSavings - s.downPayment)}</b></span></div>
          </section>
          <section className="panel"><SectionTitle overline="LOAN AMOUNTS" title={t('抵押贷款净放款：4 个对比额度', 'Mortgage net payout: 4 amounts to compare')}><button className="text-button" onClick={autoAmounts}>{t('按房价与首付自动生成', 'Generate from price and down payment')}</button></SectionTitle>
            <div className="amount-grid">{s.amounts.map((amount, index) => <Field key={index} label={t(`额度 ${index + 1} · 净放款`, `Amount ${index + 1} · net payout`)} value={amount} min={1} onChange={v => { const amounts = [...s.amounts] as Scenario['amounts']; amounts[index] = v; update('amounts', amounts) }} />)}</div>
            <p className="small-note">{t('“房价 − 首付 − 净放款”的缺口按下方设置由银行贷款补足。', 'The gap “price − down payment − net payout” is covered by the bank loan as set below.')}</p>
          </section>
          <section className="panel"><SectionTitle overline="INTEREST MODEL" title={t('选择要比较的利息模式', 'Choose interest models to compare')} />
            <div className="product-picks">{products.map(p => <label key={p} className={`product-pick ${s.selected.includes(p) ? 'on' : ''}`}>
              <input type="checkbox" checked={s.selected.includes(p)} onChange={e => {
                const next = e.target.checked ? products.filter(x => x === p || s.selected.includes(x)) : s.selected.filter(x => x !== p)
                if (!next.length) { setNotice(trMsg('至少选择一种利息模式', lang)); return }
                update('selected', next)
              }} />
              <span><strong>{productNames[p]}</strong><small>{lang === 'en' ? productInfo[p][1] : productInfo[p][0]}</small><em>{pct(s.loans[p].rate)} · {lang === 'en' ? kindNames[s.loans[p].kind].en : kindNames[s.loans[p].kind].zh}</em></span>
            </label>)}</div>
          </section>
          <section className="panel"><SectionTitle overline="FINANCING" title={t('共同贷款条件', 'Common loan terms')} /><div className="form-grid">
            <Field label={t('贷款总年限', 'Loan term')} value={s.years} min={1} max={30} step="1" unit={t('年', 'yrs')} onChange={v => update('years', v)} />
            <Field label={t('先息后本年限（0 为全程摊还）', 'Interest-only years (0 = full amortisation)')} value={s.ioYears} max={10} step="1" unit={t('年', 'yrs')} onChange={v => update('ioYears', v)} />
            <Field label={t('利息与 bidrag 税收抵减估计', 'Estimated tax relief on interest and bidrag')} value={s.taxRelief} max={60} unit="%" onChange={v => update('taxRelief', v)} />
            <Select label={t('实际付款频率', 'Payment frequency')} value={String(s.paymentsPerYear)} onChange={v => update('paymentsPerYear', v === '4' ? 4 : 12)}><option value="12">{t('每月付款', 'Monthly')}</option><option value="4">{t('每季度付款（展示月均）', 'Quarterly (shown as monthly average)')}</option></Select>
            {s.paymentsPerYear === 4 && <Field label={t('季付 bidrag 年费率附加（核验后输入）', 'Quarterly bidrag surcharge (verified)')} value={s.quarterlyExtra} max={5} unit={t('百分点', 'pp')} onChange={v => update('quarterlyExtra', v)} onClear={() => update('quarterlyExtra', null)} />}
          </div><p className="small-note">{t('25.6% 仅为可编辑的税效估计，不是个人税率。只有利息与 bidrag 参与抵减；本金、购房税费、设立费均不抵减。', '25.6% is only an editable estimate of tax value, not your personal rate. Only interest and bidrag are deductible; principal and purchase or set-up costs are not.')}</p></section>
          <div className="loan-grid">{s.selected.map(p => <LoanEditor key={p} p={p} loan={s.loans[p]} update={patch => updateLoan(p, patch)} io={s.ioYears > 0} />)}</div>
          <section className="panel"><SectionTitle title={t('住宅持有费用', 'Home running costs')}><span className="pill">{money(b.housing)} kr. / {t('月', 'mo')}</span></SectionTitle>
            <div className="segmented" role="group" aria-label={t('住宅费用输入方式', 'Housing cost input mode')}><button aria-pressed={s.housingMode === 'total'} onClick={() => update('housingMode', 'total')}>{t('使用总额', 'Use total')}</button><button aria-pressed={s.housingMode === 'detail'} onClick={() => update('housingMode', 'detail')}>{t('逐项填写', 'Itemise')}</button></div>
            {s.housingMode === 'total' ? <Field label={t('住宅费用总额 / 月', 'Housing costs total / month')} value={s.housingTotal} onChange={v => update('housingTotal', v)} /> :
              <div className="form-grid">{budgetKeys.housing.map(k => <Field key={k} label={lang === 'en' ? expenseNamesEn[k] : expenseNames[k]} value={s.expenses[k]} onChange={v => update('expenses', { ...s.expenses, [k]: v })} />)}</div>}
          </section>
          <section className="panel"><SectionTitle title={t('银行贷款与一次性费用', 'Bank loan and one-off costs')} /><div className="form-grid">
            <Select label={t('购房资金缺口', 'Funding gap')} value={s.bankMode} onChange={v => update('bankMode', v === 'auto' ? 'auto' : 'none')}><option value="auto">{t('自动增加银行贷款', 'Add a bank loan automatically')}</option><option value="none">{t('不融资缺口（显示警告）', 'Do not finance the gap (warn)')}</option></Select>
            <Field label={t('银行贷款年利率（手动假设）', 'Bank loan rate (manual assumption)')} value={s.bankRate} max={30} unit="%" onChange={v => update('bankRate', v)} />
            <Field label={t('银行贷款年限', 'Bank loan term')} value={s.bankYears} min={1} max={30} unit={t('年', 'yrs')} step="1" onChange={v => update('bankYears', v)} />
            <Field label={t('抵押贷款设立费', 'Mortgage set-up fee')} value={s.setupFee} onChange={v => update('setupFee', v)} />
            <Field label={t('抵押登记费用（填总额）', 'Mortgage registration cost (total)')} value={s.registrationFee} onChange={v => update('registrationFee', v)} hint={t('包含适用税费，扣除可复用抵押登记；本工具不自动猜测', 'Include applicable duty, net of reusable registrations; not guessed by this tool')} />
            <Field label={t('贷款交割手续费', 'Settlement commission')} value={s.settlementPct} max={10} unit="%" onChange={v => update('settlementPct', v)} />
            <Field label={t('银行贷款设立及登记费（现金付）', 'Bank loan set-up and registration (cash)')} value={s.bankFee} onChange={v => update('bankFee', v)} />
            <Field label={t('其余交易费用（律师、房契税、搬家等）', 'Other transaction costs (lawyer, deed duty, moving…)')} value={s.transactionFee} onChange={v => update('transactionFee', v)} />
          </div><Check checked={s.financeFees} onChange={v => update('financeFees', v)}>{t('将抵押设立费、抵押登记费用和交割费计入抵押贷款本金', 'Finance the mortgage set-up, registration and settlement costs in the principal')}</Check><p className="small-note">{t('费用默认 0 代表尚未填写，不代表免费。债券输入须为已扣 kursfradrag 的交割价格，不重复扣减。', 'A zero fee means “not entered”, not free. Enter the bond settlement price after kursfradrag; it is not deducted twice.')}</p></section>
        </div>}

        {tab === 'analysis' && <div className="analysis-page">
          <section className={`verdict verdict-${analysis?.verdict ?? 'unavailable'}`} data-testid="verdict" aria-live="polite">
            <div><span className="overline">{t('参考结论 · 不是银行审批', 'Reference verdict · not a bank decision')}</span><h2>{lang === 'en' ? verdictText[analysis?.verdict ?? 'unavailable'][1] : verdictText[analysis?.verdict ?? 'unavailable'][0]}</h2><p>{lang === 'en' ? verdictText[analysis?.verdict ?? 'unavailable'][3] : verdictText[analysis?.verdict ?? 'unavailable'][2]}</p></div>
            <div className="verdict-pick">
              <Select label={t('利息模式', 'Interest model')} value={product} onChange={v => setSelection(sel => ({ ...sel, product: v as Product }))}>{s.selected.map(p => <option key={p} value={p}>{productNames[p]}</option>)}</Select>
              <Select label={t('净放款额度', 'Net payout')} value={String(selection.index)} onChange={v => setSelection(sel => ({ ...sel, index: Number(v) }))}>{s.amounts.map((a, k) => <option key={k} value={k}>{money(a)} kr.</option>)}</Select>
            </div>
          </section>
          {r && r.liquidity < 0 && <div role="alert" className="alert">{t(`成交资金不足：所选方案还缺 ${money(-r.liquidity)} kr.，以下月度估算不代表能够完成购房。`, `Closing funds are short by ${money(-r.liquidity)} kr.; the monthly estimates below do not mean the purchase can complete.`)}</div>}
          <div className="stats">
            <div className="stat primary"><div>{t('消费后月度现金结余', 'Monthly cash after spending')}</div><strong data-testid="cash-balance">{r ? money(r.disposable) : t('待核验', 'Unverified')}<small>{r && t('kr. / 月', 'kr. / mo')}</small></strong><p>{r ? t(`${r.disposable >= s.reserve ? '高于' : '低于'}月度储备目标 ${money(s.reserve)} kr.`, `${r.disposable >= s.reserve ? 'Above' : 'Below'} your reserve target of ${money(s.reserve)} kr.`) : t('缺少有效输入或已核验费用', 'Missing valid input or verified costs')}</p></div>
            <div className="stat"><div>{t('固定支出后可支配额', 'Left after fixed costs')}</div><strong>{r ? money(r.available) : '—'}<small>{t('kr. / 月', 'kr. / mo')}</small></strong><p>{t('Rådighedsbeløb · 未扣日常消费', 'Rådighedsbeløb · before living costs')}</p></div>
            <div className="stat"><div>{t('家庭负债比', 'Debt factor')}</div><strong>{r?.debtFactor != null ? r.debtFactor.toFixed(2) : '—'}<small>{t('倍', '×')}</small></strong><p>{t('Gældsfaktor · 参考区间 3.5–4', 'Gældsfaktor · reference 3.5–4')}</p></div>
            <div className="stat"><div>{t('成交后剩余流动资金', 'Liquid funds after closing')}</div><strong className={r && r.liquidity < 0 ? 'negative' : ''}>{r ? money(r.liquidity) : '—'}<small>kr.</small></strong><p>{t('已扣首付与填写的一次性费用', 'After down payment and entered one-off costs')}</p></div>
          </div>
          {analysis && <section className="panel"><SectionTitle overline="WHAT THIS MEANS" title={t('结论与提示', 'Findings and hints')} /><ul className="insights" data-testid="insights">{analysis.insights.map((x, k) => <li key={k} className={`insight ${x.level}`}><span aria-hidden="true">{levelMark[x.level]}</span><p>{lang === 'en' ? x.text.en : x.text.zh}</p></li>)}</ul></section>}
          <section className="panel"><SectionTitle overline="SIDE BY SIDE" title={t('所选利息模式对比', 'Selected interest models side by side')}><span className="pill">{money(s.amounts[selection.index])} kr.</span></SectionTitle>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t('利息模式对比表', 'Interest model comparison')}><table className="breakdown model-table" data-testid="model-table"><thead><tr><th>{t('指标（kr. / 月，除注明外）', 'Metric (kr. / month unless noted)')}</th>{s.selected.map(p => <th key={p}>{productNames[p]}</th>)}</tr></thead><tbody>
              {([
                [t('首月税前月供', 'Gross payment, month 1'), (x: NonNullable<typeof r>) => money(x.first.gross)],
                [t('首年平均税后月供（抵押）', 'Year-1 avg net mortgage'), (x: NonNullable<typeof r>) => money(x.annual.net)],
                [t('银行贷款税后月供', 'Net bank loan payment'), (x: NonNullable<typeof r>) => money(x.annualBank.net)],
                [t('其中还本（形成权益）', 'of which repayment (equity)'), (x: NonNullable<typeof r>) => money(x.annual.principal + x.annualBank.principal)],
                [t('消费后现金结余', 'Cash after spending'), (x: NonNullable<typeof r>) => money(x.disposable)],
                [t('LTV（现金价值）', 'LTV (cash value)'), (x: NonNullable<typeof r>) => pct(x.ltv)],
                [t('一次性现金需求（kr.）', 'Upfront cash need (kr.)'), (x: NonNullable<typeof r>) => money(x.cashUpfront)],
              ] as const).map(([label, fn]) => <tr key={label}><th>{label}</th>{s.selected.map(p => { const c = comparisons[p][selection.index]; return <td key={p}>{!invalid && c.ok ? fn(c.value) : <span className="cell-error">{cellLabel(c)}</span>}</td> })}</tr>)}
              <tr><th>{t('重置后 +3 个百分点结余', 'Cash after reset +3 pp')}</th>{s.selected.map(p => { const c = comparisons[p][selection.index]; if (invalid || !c.ok) return <td key={p}>—</td>; const a = analyse(s, p, selection.index); return <td key={p} className={a.stressCash !== null && a.stressCash < s.reserve ? 'negative' : ''}>{a.stressCash === null ? t('固定 / 无重置', 'fixed / no reset') : money(a.stressCash)}</td> })}</tr>
            </tbody></table></div>
          </section>
          <section className="panel comparison-panel"><SectionTitle overline="FIND YOUR BALANCE" title={t('额度 × 利息模式：消费后月结余', 'Amount × model: cash after spending')}><button className="text-button" onClick={() => go('purchase')}>{t('调整贷款参数 ↗', 'Adjust loan settings ↗')}</button></SectionTitle>
            <p className="section-help">{t('每格为首年平均的消费后月度现金结余，包含按需银行贷款。选择一格查看拆解；窄屏可在表内左右滑动。', 'Each cell is year-1 average cash after spending, including any bank loan. Select a cell for details; scroll sideways on narrow screens.')}</p>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t('贷款额度对比，可横向滚动', 'Loan amount comparison, scrollable')}><table className="comparison">
              <thead><tr><th>{t('贷款类型 / 月结余', 'Loan type / monthly cash')}</th>{s.amounts.map((v, i) => <th key={i}>{money(v)}<small>{t('kr. 净贷款', 'kr. net loan')}</small></th>)}</tr></thead>
              <tbody>{s.selected.map(p => <tr key={p}><th>{productNames[p]}<small>{pct(s.loans[p].rate)} · {p === 'fixed' ? t('固定票息', 'fixed coupon') : t('重置利率情景', 'reset-rate scenario')}</small><span className="rate-kind">{lang === 'en' ? kindNames[s.loans[p].kind].en : kindNames[s.loans[p].kind].zh}</span><small>{s.loans[p].asOf ? s.loans[p].asOf.slice(0, 10) : t('无官方报价日期', 'no official quote date')} {s.loans[p].source && <SourceLink href={s.loans[p].source}>{t('来源', 'Source')}</SourceLink>}</small><small>bidrag: {s.loans[p].kind === 'demo' ? t('演示', 'demo') : s.loans[p].bidragChecked ? t(`已手动核验 ${s.loans[p].bidragAsOf}`, `verified ${s.loans[p].bidragAsOf}`) : t('待核验', 'unverified')}</small></th>
                {comparisons[p].map((c, i) => <td key={i}><button className={`compare-cell ${product === p && selection.index === i ? 'selected' : ''}`} aria-pressed={product === p && selection.index === i} onClick={() => setSelection({ product: p, index: i })} aria-label={t(`${productNames[p]} ${s.amounts[i]} 详情`, `${productNames[p]} ${s.amounts[i]} details`)}>
                  {!invalid && c.ok ? <><strong className={c.value.disposable < s.reserve ? 'negative' : ''}>{money(c.value.disposable)}</strong><small>{pct(c.value.ltv)} LTV</small></> : <span className="cell-error">{cellLabel(c)}</span>}
                </button></td>)}</tr>)}</tbody>
            </table></div>
            <div className="comparison-foot"><span>{t('选中：', 'Selected: ')}{productNames[product]} · {money(s.amounts[selection.index])} kr.</span><button className="text-button" onClick={() => canExport() && download(comparisonCsv(s, lang), 'cph-budget.csv', 'text/csv;charset=utf-8')}>{t('导出对比 CSV ↓', 'Export comparison CSV ↓')}</button></div>
          </section>
          {analysis && analysis.spending.length > 0 && <section className="panel"><SectionTitle overline="SPENDING" title={t('开支明细占税后收入', 'Spending as a share of net income')} /><div className="spend-bars" data-testid="spend-bars">{analysis.spending.slice(0, 8).map(item => <div key={item.key} className="spend-row"><span>{lang === 'en' ? item.name.en : item.name.zh}</span><div className="spend-track" role="img" aria-label={`${lang === 'en' ? item.name.en : item.name.zh} ${money(item.amount)} kr. (${(item.share * 100).toFixed(1)}%)`}><i style={{ width: `${Math.min(100, item.share * 100 * 3)}%` }} /></div><b>{money(item.amount)}</b><small>{(item.share * 100).toFixed(1)}%</small></div>)}</div><p className="small-note">{t('条形长度按收入占比放大 3 倍显示，便于比较。住宅与贷款月供不在此列。', 'Bar length is the income share × 3 for readability. Housing and loan payments are not listed here.')}</p></section>}
          {r ? <LoanDetail s={s} r={r} /> : <section className="panel empty-state"><Icon name="chart" /><h2>{t('先确认输入，再作比较', 'Confirm inputs before comparing')}</h2><p>{chosen.ok ? t('请修正无效输入。', 'Please fix invalid inputs.') : chosen.errors.map(e => trMsg(e, lang)).join(lang === 'en' ? '; ' : '；')}</p><button className="button" onClick={() => go('purchase')}>{t('核验贷款参数', 'Verify loan settings')}</button></section>}
        </div>}

        {stepIndex >= 0 && <div className="wizard-nav">
          {stepIndex > 0 ? <button className="button secondary" onClick={() => go(steps[stepIndex - 1])}><Icon name="back" />{t('上一步', 'Back')}</button> : <span />}
          {stepIndex < steps.length - 1 ? <button className="button" onClick={() => go(steps[stepIndex + 1])} data-testid="next-step">{stepIndex === 0 ? t('下一步：购房与贷款', 'Next: home & loan') : t('下一步：查看分析', 'Next: see analysis')}<Icon name="arrow" /></button> : <button className="button secondary" onClick={() => go('economy')}>{t('返回修改经济状况', 'Edit finances again')}</button>}
        </div>}

        {tab === 'sources' && <Sources market={market} loading={loadingMarket} refresh={loadMarket} apply={() => {
          try { replaceScenario(applyMarket(s, market)); setNotice(t('已应用经校验数据，预测仍作为预测显示；请复核您的贷款条件。', 'Verified data applied; forecasts remain labelled as forecasts. Review your loan terms.')) }
          catch (error) { setNotice(error instanceof Error ? trMsg(error.message, lang) : t('数据不可用', 'Data unavailable')) }
        }} />}
        {tab === 'scenarios' && <div className="form-page">
          <section className="panel"><SectionTitle overline="YOUR DEVICE, YOUR DATA" title={t('本机方案管理', 'Plans on this device')} /><label className="text-field">{t('方案名称', 'Plan name')}<input value={s.name} maxLength={80} onChange={e => update('name', e.target.value)} /></label>
            <Check checked={autoSave} onChange={v => { setAutoSave(v); if (!v) { try { localStorage.removeItem(keys.auto) } catch { setNotice(t('未能移除自动保存记录，请在浏览器清除网站数据。', 'Could not remove auto-save; clear site data in your browser.')) } } }}>{t('在这台设备自动保存当前输入（默认关闭）', 'Auto-save current inputs on this device (off by default)')}</Check>
            <div className="actions"><button className="button" onClick={saveScenario}>{t('保存 / 覆盖同名方案', 'Save / replace same name')}</button><button className="button secondary" onClick={() => canExport() && download(JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: s }, null, 2), 'cph-scenario.json', 'application/json')}>{t('导出 JSON', 'Export JSON')}</button><button className="button secondary" onClick={() => fileInput.current?.click()}>{t('导入 JSON', 'Import JSON')}</button><button className="button secondary" onClick={() => canExport() && download(comparisonCsv(s, lang), 'cph-budget.csv', 'text/csv;charset=utf-8')}>{t('导出对比 CSV', 'Export comparison CSV')}</button></div>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label={t('导入方案文件', 'Import plan file')} onChange={async e => {
              const file = e.target.files?.[0]; if (!file) return
              try { if (file.size > 1_000_000) throw new Error('文件超过 1 MB'); replaceScenario(parseImport(await file.text())) }
              catch (error) { setNotice(error instanceof Error && !(error instanceof SyntaxError) ? trMsg(error.message, lang) : t('导入失败；当前方案未改变', 'Import failed; the current plan is unchanged')) }
              e.target.value = ''
            }} /><p className="small-note">{t('JSON 与 CSV 包含你的输入或结果，仅由浏览器下载，不上传。公共设备请勿启用保存。旧版（版本 1）JSON 会自动升级为“直接输入税后”模式。', 'JSON and CSV contain your inputs or results and are only downloaded by the browser, never uploaded. Do not save on shared devices. Older version-1 JSON is upgraded to “enter net directly” mode.')}</p>
          </section>
          <section className="panel"><SectionTitle title={t('已保存方案', 'Saved plans')} />{saved.length === 0 ? <p className="section-help">{t('还没有保存的方案。', 'No saved plans yet.')}</p> : saved.map((item, index) => <div key={index} className="saved-row"><div><strong>{item.name}</strong><small>{money(item.price)} kr. · {item.years} {t('年', 'yrs')} · {item.demo ? t('演示', 'demo') : t('个人', 'personal')}</small></div><div><button className="text-button" onClick={() => replaceScenario(item)}>{t('载入', 'Load')}</button><button className="text-button negative" onClick={() => persistSaved(saved.filter((_, i) => i !== index))}>{t('删除', 'Delete')}</button></div></div>)}</section>
          <section className="panel"><SectionTitle title={t('匿名情景模板', 'Anonymous templates')} /><p className="section-help">{t('模板会替换当前未保存输入，均非金融机构报价。', 'Templates replace unsaved inputs and are not quotes from any institution.')}</p><div className="actions">{(['base', 'conservative', 'stress'] as const).map(kind => <button key={kind} className="button secondary" onClick={() => {
            const next = createScenario()
            if (kind === 'conservative') { next.name = t('匿名保守方案', 'Anonymous conservative plan'); next.reserve = 8000; next.housingTotal = 4000; next.livingMode = 'total'; next.livingTotal = 7000 }
            if (kind === 'stress') { next.name = t('匿名利率压力方案', 'Anonymous rate-stress plan'); for (const p of products) if (p !== 'fixed') next.loans[p].resetRate = next.loans[p].rate + 3 }
            replaceScenario(next); go('analysis')
          }}>{kind === 'base' ? t('基础情景', 'Base case') : kind === 'conservative' ? t('保守预算', 'Conservative budget') : t('重置 +3 个百分点', 'Reset +3 points')}</button>)}</div></section>
          <section className="panel"><SectionTitle title={t('清除本机记录', 'Clear local data')} /><p className="small-note">{t('移除本工具保存的方案、工资预设与自动保存，不清除同域其他应用的数据。当前输入恢复为匿名演示。', 'Removes this tool\'s plans, salary presets and auto-save — nothing else on this domain. Inputs reset to the anonymous demo.')}</p><button className="button secondary danger" onClick={() => {
            if (!window.confirm(t('删除本工具全部已保存方案、工资预设和自动保存？下载到本地的文件不会被删除。', 'Delete all saved plans, salary presets and auto-save for this tool? Downloaded files are not affected.'))) return
            try { localStorage.removeItem(keys.auto); localStorage.removeItem(keys.saved); localStorage.removeItem(keys.salary); setAutoSave(false); setSaved([]); replaceScenario(createScenario()); setNotice(t('本工具的本机记录已清除。', 'Local data for this tool has been cleared.')) }
            catch { setNotice(t('清除失败，请使用浏览器的网站数据设置。', 'Clearing failed; use your browser\'s site data settings.')) }
          }}>{t('清除本工具数据', 'Clear this tool\'s data')}</button></section>
        </div>}
        <footer><span>{t('住有所算', 'CPH Home')} <b>·</b> {t('为生活留余地', 'room to live')}</span><span>{t('独立工具，与 RD / Danske Bank 无隶属关系。不是贷款承诺、银行审批或税务建议。', 'Independent tool, not affiliated with RD or Danske Bank. Not a loan offer, credit decision or tax advice.')}</span></footer>
      </main>
    </div>
  </invalidContext.Provider></LangContext.Provider>
}

export default App
