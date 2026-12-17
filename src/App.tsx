import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { budgetKeys, createScenario, expenseNames, productNames, products, scenarioSchema, sourceUrls, type LoanInput, type Product, type Scenario } from './model'
import { average, budget, calculate, comparisonCsv, scheduleCsv, windowCash, type Result } from './finance'
import { applyMarket, emptyMarket, marketSchema, quoteStale, type Market } from './market'
import { download, keys, parseImport, readAuto, readSaved } from './storage'

const money = (n: number) => Number.isFinite(n) ? new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 }).format(Math.round(n)) : '—'
const pct = (n: number) => new Intl.NumberFormat('da-DK', { maximumFractionDigits: 3 }).format(n) + '%'
const stamp = (s: string | null) => s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Europe/Copenhagen', hour12: false }) : '尚无记录'
const kindNames = { demo: '匿名假设 · 非报价', manual: '手动假设', published: '来源公布值 · 非承诺', forecast: '预测情景 · 非当前报价', historical: '历史值 · 非当前报价' }
const invalidContext = createContext<(id: string, value: boolean) => void>(() => undefined)
type Tab = 'overview' | 'budget' | 'loans' | 'sources' | 'scenarios'

function Icon({ name = 'home' }: { name?: string }) {
  const paths: Record<string, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10H4V10M9 20v-7h6v7" /><path d="M17 7V3h3v7" /></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    wallet: <><rect x="3" y="5" width="18" height="15" rx="3" /><path d="M3 9h18m-5 5h5M7 5V3h10v2" /></>,
    chart: <><path d="M4 3v17h17M8 16v-5m5 5V7m5 9V4" /></>,
    book: <><path d="M12 5c-3-3-7-2-9-1v15c3-1 6-2 9 1 3-3 6-2 9-1V4c-3-1-6-2-9 1v15" /></>,
    save: <><path d="M4 3h14l3 3v15H3V3Zm3 0v7h10V3M7 21v-7h10v7" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" /></>,
    shield: <><path d="m12 2 8 3v6c0 6-8 11-8 11S4 17 4 11V5Zm-4 9 3 3 5-6" /></>,
    arrow: <><path d="M4 12h16m-6-6 6 6-6 6" /></>,
  }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.home}</svg>
}

function Field({ label, value, onChange, min = 0, max = 1e9, step = 'any', unit = 'kr.', hint, onClear }: {
  label: string; value: number | null; onChange: (n: number) => void;
  min?: number; max?: number; step?: string; unit?: string; hint?: string; onClear?: () => void
}) {
  const id = useId()
  const markInvalid = useContext(invalidContext)
  const [draft, setDraft] = useState(value === null ? '' : String(value))
  const [bad, setBad] = useState(false)
  useEffect(() => { setDraft(value === null ? '' : String(value)); setBad(false); markInvalid(id, false) }, [value, id, markInvalid])
  useEffect(() => () => markInvalid(id, false), [id, markInvalid])
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className={`input-shell ${bad ? 'invalid' : ''}`}>
      <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={draft}
        aria-invalid={bad} aria-describedby={hint || bad ? `${id}-hint` : undefined}
        onChange={e => {
          const text = e.target.value
          setDraft(text)
          const invalid = text === '' ? !onClear : !e.target.validity.valid || !Number.isFinite(Number(text))
          setBad(invalid)
          markInvalid(id, invalid)
          if (!invalid) {
            if (text === '') onClear?.()
            else onChange(Number(text))
          }
        }} />
      {unit && <span>{unit}</span>}
    </div>
    {(hint || bad) && <small id={`${id}-hint`} className={bad ? 'negative' : ''}>{bad ? `请输入 ${min}–${max} 范围内的有效数字` : hint}</small>}
  </div>
}

function Check({ children, checked, onChange }: { children: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /><span>{children}</span></label>
}
function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={e => onChange(e.target.value)}>{children}</select></div>
}
function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<span aria-hidden="true"> ↗</span></a>
}
function SectionTitle({ overline, title, children }: { overline?: string; title: string; children?: ReactNode }) {
  return <div className="section-title"><div>{overline && <span className="overline">{overline}</span>}<h2>{title}</h2></div>{children}</div>
}

function App() {
  const [s, setS] = useState<Scenario>(() => createScenario())
  const [tab, setTab] = useState<Tab>('overview')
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
      if (!response.ok) throw new Error('状态码 ' + response.status)
      const text = await response.text()
      if (text.length > 100_000) throw new Error('数据大小超限')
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
    } catch { setNotice('本机保存的数据损坏或浏览器禁止存储；未自动载入。可导入有效备份或清除本机记录。') }
    void loadMarket()
  }, [loadMarket])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => {
    if (!autoSave || !scenarioSchema.safeParse(s).success) return
    try { localStorage.setItem(keys.auto, JSON.stringify(s)) }
    catch { setNotice('自动保存失败：浏览器存储不可用或空间不足，请导出 JSON 备份。'); setAutoSave(false) }
  }, [s, autoSave])
  const update = <K extends keyof Scenario,>(key: K, value: Scenario[K]) => setS(prev => ({ ...prev, [key]: value }))
  const updateLoan = (p: Product, patch: Partial<LoanInput>) => setS(prev => ({
    ...prev, loans: { ...prev.loans, [p]: { ...prev.loans[p], ...patch } },
  }))
  const b = useMemo(() => budget(s), [s])
  const validation = scenarioSchema.safeParse(s)
  const invalid = Object.values(invalids).some(Boolean) || !validation.success
  const comparisons = useMemo(() => Object.fromEntries(products.map(p => [p, s.amounts.map(amount => calculate(s, p, amount))])) as Record<Product, ReturnType<typeof calculate>[]>, [s])
  const selected = comparisons[selection.product][selection.index]
  const r = !invalid && selected.ok ? selected.value : null
  const go = (next: Tab) => { setTab(next); requestAnimationFrame(() => pageHeading.current?.focus()) }
  const replaceScenario = (next: Scenario) => { setS(structuredClone(next)); setInvalids({}); setNotice('已载入方案。所有金额仅在此浏览器处理。') }
  const canExport = () => {
    if (invalid) { setNotice('请先修正无效输入，未导出旧计算。'); return false }
    return true
  }
  const saveScenario = () => {
    if (!canExport()) return
    try {
      if (saved.length >= 30 && !saved.some(x => x.name === s.name)) throw new Error('最多保存 30 个方案，请先删除旧方案')
      const next = [...saved.filter(x => x.name !== s.name), structuredClone(s)]
      localStorage.setItem(keys.saved, JSON.stringify(next)); setSaved(next)
      setNotice('方案已保存到此设备；同名方案会被替换。')
    } catch (error) { setNotice(error instanceof Error ? error.message : '保存失败，请导出备份') }
  }
  const persistSaved = (next: Scenario[]) => {
    try { localStorage.setItem(keys.saved, JSON.stringify(next)); setSaved(next); setNotice('已删除所选本机方案。') }
    catch { setNotice('删除失败：浏览器存储不可用。') }
  }
  const titles: Record<Tab, [string, string]> = {
    overview: ['买得起，也住得从容。', '从贷款月供到生活开销，把下一套家的每一笔账算清楚。'],
    budget: ['给生活，留足余地。', '固定支出与日常消费分开核算；总额与明细仅选一种，不重复相加。'],
    loans: ['让每一笔月供，都透明。', '先核验利率、债券价格与 bidrag，再比较真正的资金成本。'],
    sources: ['先看来源，再看数字。', '当前报价、历史记录、预测与假设，永远不是同一回事。'],
    scenarios: ['为不同的未来，留一份方案。', '场景只保存在你的设备。导出文件包含财务输入，请自行妥善保管。'],
  }
  return <invalidContext.Provider value={markInvalid}>
    <a className="skip" href="#main">跳转到主要内容</a>
    <header className="topbar">
      <button className="brand" onClick={() => go('overview')} aria-label="住有所算首页"><span className="brand-mark"><Icon /></span><span>住有所算<small>COPENHAGEN · HOME FINANCE</small></span></button>
      <div className="top-actions"><span className="privacy-chip"><Icon name="shield" /> 本地计算 · 无账号</span><button className="icon-button" onClick={() => setDark(!dark)} aria-label={dark ? '切换浅色模式' : '切换深色模式'}><Icon name="sun" /></button><button className="button small" onClick={() => go('scenarios')}><Icon name="save" />我的方案</button></div>
    </header>
    <div className="app-shell">
      <aside className="sidebar">
        <div className="nav-caption">规划下一站</div>
        <nav aria-label="主要导航">
          {([['overview', 'grid', '测算总览'], ['budget', 'wallet', '家庭收支'], ['loans', 'chart', '贷款参数'], ['sources', 'book', '数据与方法'], ['scenarios', 'save', '方案管理']] as const).map(([id, icon, title]) =>
            <button key={id} className={tab === id ? 'nav-item active' : 'nav-item'} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} />{title}<span aria-hidden="true">›</span></button>)}
        </nav>
        <div className="sidebar-note"><span className="overline">YOUR NEXT CHAPTER</span><h3>不只是一套房，<br />也是想要的生活。</h3><div className="house-art" aria-hidden="true"><div className="house-roof" /><div className="house-body"><i /><i /><i /></div><div className="tree" /></div><p>先留好现金缓冲，<br />再出发寻找理想的家。</p></div>
        <div className="sidebar-bottom"><Icon name="shield" /><span>没有云端财务档案<br /><small>不预测银行批准，不提供投资建议</small></span></div>
      </aside>
      <main id="main">
        <div className="page-intro"><div><div className="eyebrow"><span /> 丹麦购房财务规划 <span className="muted">/ DKK</span></div><h1 ref={pageHeading} tabIndex={-1}>{titles[tab][0]}</h1><p>{titles[tab][1]}</p></div><span className="outline-tag">仅供参考估算</span></div>
        <div className={`mode-banner ${s.demo ? 'demo' : ''}`}>
          <div><strong>{s.demo ? '匿名演示模式' : '个人方案 · 仅在本机'}</strong><span>{s.demo ? '所有收入、利率及费用都是假设，不是你的财务资料，也不是 RD 报价。' : '请核对每项来源和日期；未经确认的 bidrag 不产生精确月供。'}</span></div>
          <button onClick={() => { replaceScenario(createScenario(!s.demo)); go(s.demo ? 'loans' : 'overview') }}>{s.demo ? '新建我的方案' : '查看匿名演示'} <Icon name="arrow" /></button>
        </div>
        <div className="source-strip"><span className={`status-dot ${market.status === 'ok' ? 'green' : ''}`} /><span>数据状态：{market.status === 'ok' ? '来源已获取 · 请核对报价时点' : market.status === 'failed' ? '获取失败 · 手动核验' : market.status === 'review-required' ? '版本变更 · 待人工复核' : '手动核验 · 无实时行情'}</span><button onClick={() => go('sources')}>来源与更新说明 ↗</button></div>
        {notice && <div role="status" className="notice"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="关闭提示">×</button></div>}
        {invalid && <div role="alert" className="alert">输入无效，已暂停显示及导出精确结果。{!validation.success && validation.error.issues.map(i => i.message).join('；')}</div>}
        {r && r.liquidity < 0 && <div role="alert" className="alert">成交资金不足：所选方案还缺 {money(-r.liquidity)} kr.，以下月度估算不代表能够完成购房。</div>}
        {tab === 'overview' && <>
          <div className="stats">
            <div className="stat primary"><div>消费后月度现金结余 <span>↗</span></div><strong data-testid="cash-balance">{r ? money(r.disposable) : '待核验'}<small>{r && 'kr. / 月'}</small></strong><p>{r ? `${r.disposable >= s.reserve ? '高于' : '低于'}月度储备目标 ${money(s.reserve)} kr.` : '缺少有效输入或已核验费用'}</p></div>
            <div className="stat"><div>固定支出后可支配额</div><strong>{r ? money(r.available) : '—'}<small>kr. / 月</small></strong><p>Rådighedsbeløb · 未扣日常消费</p></div>
            <div className="stat"><div>家庭负债比</div><strong>{r?.debtFactor != null ? r.debtFactor.toFixed(2) : '—'}<small>倍</small></strong><p>Gældsfaktor · 参考区间 3.5–4</p></div>
            <div className="stat"><div>成交后剩余流动资金</div><strong className={r && r.liquidity < 0 ? 'negative' : ''}>{r ? money(r.liquidity) : '—'}<small>kr.</small></strong><p>已扣首付与填写的一次性费用</p></div>
          </div>
          <div className="overview-layout">
            <div className="main-column">
              <section className="panel comparison-panel">
                <SectionTitle overline="FIND YOUR BALANCE" title="四个额度，一眼比较"><button className="text-button" onClick={() => go('loans')}>调整贷款参数 ↗</button></SectionTitle>
                <p className="section-help">每格为首年平均的消费后月度现金结余，包含按需银行贷款。选择一格查看拆解；窄屏可在表内左右滑动。</p>
                <div className="amount-grid">{s.amounts.map((amount, index) => <Field key={index} label={`对比额度 ${index + 1} · 净放款`} value={amount} min={1} onChange={v => { const amounts = [...s.amounts] as Scenario['amounts']; amounts[index] = v; update('amounts', amounts) }} />)}</div>
                <div className="table-scroll" tabIndex={0} role="region" aria-label="贷款额度对比，可横向滚动"><table className="comparison">
                  <thead><tr><th>贷款类型 / 月结余</th>{s.amounts.map((v, i) => <th key={i}>{money(v)}<small>kr. 净贷款</small></th>)}</tr></thead>
                  <tbody>{products.map(p => <tr key={p}><th>{productNames[p]}<small>{pct(s.loans[p].rate)} · {p === 'fixed' ? '固定票息' : '重置利率情景'}</small><span className="rate-kind">{kindNames[s.loans[p].kind]}</span><small>{s.loans[p].asOf ? s.loans[p].asOf.slice(0, 10) : '无官方报价日期'} {s.loans[p].source && <SourceLink href={s.loans[p].source}>来源</SourceLink>}</small><small>bidrag：{s.loans[p].kind === 'demo' ? '演示' : s.loans[p].bidragChecked ? `已手动核验 ${s.loans[p].bidragAsOf}` : '待核验'}</small></th>
                    {comparisons[p].map((c, i) => <td key={i}><button className={`compare-cell ${selection.product === p && selection.index === i ? 'selected' : ''}`} aria-pressed={selection.product === p && selection.index === i} onClick={() => setSelection({ product: p, index: i })} aria-label={`${productNames[p]} ${s.amounts[i]} 详情`}>
                      {!invalid && c.ok ? <><strong className={c.value.disposable < s.reserve ? 'negative' : ''}>{money(c.value.disposable)}</strong><small>{pct(c.value.ltv)} LTV</small></> : <span className="cell-error">{invalid ? '输入无效' : c.ok ? '待核验' : c.errors[0]}</span>}
                    </button></td>)}</tr>)}</tbody>
                </table></div>
                <div className="comparison-foot"><span>选中：{productNames[selection.product]} · {money(s.amounts[selection.index])} kr.</span><button className="text-button" onClick={() => canExport() && download(comparisonCsv(s), 'cph-budget.csv', 'text/csv;charset=utf-8')}>导出对比 CSV ↓</button></div>
              </section>
              {r ? <LoanDetail s={s} r={r} /> : <section className="panel empty-state"><Icon name="chart" /><h2>先确认输入，再作比较</h2><p>{selected.ok ? '请修正无效输入。' : selected.errors.join('；')}</p><button className="button" onClick={() => go('loans')}>核验贷款参数</button></section>}
            </div>
            <aside className="quick-column">
              <section className="panel quick-input"><SectionTitle title="购房与收入" /><Field label="房价 / 购入价格" value={s.price} min={1} onChange={v => update('price', v)} /><Field label="银行评估价值" value={s.valuation} min={1} onChange={v => update('valuation', v)} /><Field label="现金首付" value={s.downPayment} onChange={v => update('downPayment', v)} /><Field label="可动用现金（含首付）" value={s.liquidSavings} onChange={v => update('liquidSavings', v)} /><Field label="自定义每月税后收入" value={s.customNet} onChange={v => { setS(prev => ({ ...prev, salaryPreset: 'custom', customNet: v })) }} /><p className="small-note">当前实际使用家庭净收入 <strong>{money(b.income)} kr.</strong>；工资情景与其他收入在家庭收支页编辑。银行估值与购入价可能不同。</p><Field label="最低月度结余目标" value={s.reserve} onChange={v => update('reserve', v)} /><button className="button full" onClick={() => go('budget')}>细分家庭开销 <Icon name="arrow" /></button></section>
              <section className="tip-card"><span className="overline">A LITTLE PERSPECTIVE</span><h3>还本，是现金流出，<br />也是自己的权益。</h3><p>所选方案首年还本约</p><strong>{r ? money(r.equity) : '—'} <small>kr.</small></strong><p>含银行贷款本金；不代表房价升值，未扣卖房及赎回成本。</p></section>
            </aside>
          </div>
        </>}
        {tab === 'budget' && <div className="form-page">
          <section className="panel"><SectionTitle overline="HOUSEHOLD" title="家庭收入与债务" /><div className="form-grid">
            <Select label="税后收入情景" value={s.salaryPreset} onChange={v => { if (v === 'seven' || v === 'five' || v === 'custom') update('salaryPreset', v) }}><option value="seven">7% 购股计划 · 手动税后估计</option><option value="five">5% 购股计划 · 手动税后估计</option><option value="custom">直接输入税后收入</option></Select>
            <Field label="7% 计划：税后月收入估计" value={s.netSeven} onChange={v => update('netSeven', v)} />
            <Field label="5% 计划：税后月收入估计" value={s.netFive} onChange={v => update('netFive', v)} />
            <Field label="直接输入税后月收入" value={s.customNet} onChange={v => update('customNet', v)} />
            <Field label="其他家庭税后月收入" value={s.additionalNet} onChange={v => update('additionalNet', v)} />
            <Field label="家庭每月税前收入" value={s.grossMonthly} onChange={v => update('grossMonthly', v)} />
            <Field label="已有债务本金（不含本次新贷款）" value={s.existingDebt} onChange={v => update('existingDebt', v)} />
            <Field label="尚未使用的信用额度" value={s.unusedCredit} onChange={v => update('unusedCredit', v)} />
          </div><p className="small-note">两个购股情景都是可编辑的税后估计，不从购股比例反推工资税单。股票变现只能作为可动用现金，不计入经常收入。请勿在税后工资中重复计入本工具的利息抵税。</p>
            <Check checked={s.taxAlreadyIncluded} onChange={v => update('taxAlreadyIncluded', v)}>税后收入已经包含本次贷款的利息 / bidrag 抵税（关闭重复抵减）</Check>
          </section>
          {(['housing', 'living'] as const).map(group => <section key={group} className="panel"><SectionTitle title={group === 'housing' ? '住宅持有费用' : '日常生活消费'}><span className="pill">{money(b[group])} kr. / 月</span></SectionTitle>
            <div className="segmented" aria-label={`${group} 输入方式`}><button aria-pressed={s[`${group}Mode`] === 'total'} onClick={() => update(`${group}Mode`, 'total')}>使用总额</button><button aria-pressed={s[`${group}Mode`] === 'detail'} onClick={() => update(`${group}Mode`, 'detail')}>逐项填写</button></div>
            {s[`${group}Mode`] === 'total' ? <Field label={group === 'housing' ? '住宅费用总额 / 月' : '生活消费总额 / 月'} value={s[`${group}Total`]} onChange={v => update(`${group}Total`, v)} /> :
              <div className="form-grid">{budgetKeys[group].map(k => <Field key={k} label={expenseNames[k]} value={s.expenses[k]} onChange={v => update('expenses', { ...s.expenses, [k]: v })} />)}</div>}
            <p className="small-note">只计入当前选中的{ s[`${group}Mode`] === 'total' ? '总额，明细暂不参与计算。' : '明细，总额暂不参与计算。'}</p>
          </section>)}
          <section className="panel"><SectionTitle title="其他固定开支" /><div className="form-grid">{budgetKeys.fixed.map(k => <Field key={k} label={expenseNames[k]} value={s.expenses[k]} onChange={v => update('expenses', { ...s.expenses, [k]: v })} />)}</div><p className="small-note">已有债务本金与月供不同：本金用于负债比，月供用于现金流。汽车月供如已填在汽车项，请不要在已有债务月供中重复填写。</p></section>
          <section className="summary-bar"><span>家庭净收入 <b>{money(b.income)}</b></span><span>住宅 <b>−{money(b.housing)}</b></span><span>固定开支 <b>−{money(b.fixed)}</b></span><span>日常消费 <b>−{money(b.living)}</b></span><span>贷款前结余 <b>{money(b.income - b.housing - b.fixed - b.living)}</b></span></section>
        </div>}
        {tab === 'loans' && <div className="form-page">
          <section className="panel"><SectionTitle overline="FINANCING" title="共同贷款条件" /><div className="form-grid">
            <Field label="贷款总年限" value={s.years} min={1} max={30} step="1" unit="年" onChange={v => update('years', v)} />
            <Field label="先息后本年限（0 为全程摊还）" value={s.ioYears} max={10} step="1" unit="年" onChange={v => update('ioYears', v)} />
            <Field label="利息与 bidrag 税收抵减估计" value={s.taxRelief} max={60} unit="%" onChange={v => update('taxRelief', v)} />
            <Select label="实际付款频率" value={String(s.paymentsPerYear)} onChange={v => update('paymentsPerYear', v === '4' ? 4 : 12)}><option value="12">每月付款</option><option value="4">每季度付款（展示月均）</option></Select>
            {s.paymentsPerYear === 4 && <Field label="季付 bidrag 年费率附加（核验后输入）" value={s.quarterlyExtra} max={5} unit="百分点" onChange={v => update('quarterlyExtra', v)} onClear={() => update('quarterlyExtra', null)} />}
          </div><p className="small-note">25.6% 仅为可编辑的税效估计，不是个人税率。只有利息与 bidrag 参与抵减；本金、购房税费、设立费均不抵减。抵减是否实际到手取决于税卡与最终核税。</p></section>
          <div className="loan-grid">{products.map(p => <LoanEditor key={p} p={p} loan={s.loans[p]} update={patch => updateLoan(p, patch)} io={s.ioYears > 0} />)}</div>
          <section className="panel"><SectionTitle title="银行贷款与一次性费用" /><div className="form-grid">
            <Select label="购房资金缺口" value={s.bankMode} onChange={v => update('bankMode', v === 'auto' ? 'auto' : 'none')}><option value="auto">自动增加银行贷款</option><option value="none">不融资缺口（显示警告）</option></Select>
            <Field label="银行贷款年利率（手动假设）" value={s.bankRate} max={30} unit="%" onChange={v => update('bankRate', v)} />
            <Field label="银行贷款年限" value={s.bankYears} min={1} max={30} unit="年" step="1" onChange={v => update('bankYears', v)} />
            <Field label="抵押贷款设立费" value={s.setupFee} onChange={v => update('setupFee', v)} />
            <Field label="抵押登记费用（填总额）" value={s.registrationFee} onChange={v => update('registrationFee', v)} hint="包含适用税费，扣除可复用抵押登记；本工具不自动猜测" />
            <Field label="贷款交割手续费" value={s.settlementPct} max={10} unit="%" onChange={v => update('settlementPct', v)} />
            <Field label="银行贷款设立及登记费（现金付）" value={s.bankFee} onChange={v => update('bankFee', v)} />
            <Field label="其余交易费用（律师、房契税、搬家等）" value={s.transactionFee} onChange={v => update('transactionFee', v)} />
          </div><Check checked={s.financeFees} onChange={v => update('financeFees', v)}>将抵押设立费、抵押登记费用和交割费计入抵押贷款本金</Check><p className="small-note">银行贷款仅补足“房价 − 现金首付 − 净放款”，不自动融资购房税费。费用默认 0 代表尚未填写，不代表免费。债券输入须为已扣 kursfradrag 的交割价格，不重复扣减。</p></section>
        </div>}
        {tab === 'sources' && <Sources market={market} loading={loadingMarket} refresh={loadMarket} apply={() => {
          try { replaceScenario(applyMarket(s, market)); setNotice('已应用经校验数据，预测仍作为预测显示；请复核您的贷款条件。') }
          catch (error) { setNotice(error instanceof Error ? error.message : '数据不可用') }
        }} />}
        {tab === 'scenarios' && <div className="form-page">
          <section className="panel"><SectionTitle overline="YOUR DEVICE, YOUR DATA" title="本机方案管理" /><label className="text-field">方案名称<input value={s.name} maxLength={80} onChange={e => update('name', e.target.value)} /></label>
            <Check checked={autoSave} onChange={v => { setAutoSave(v); if (!v) { try { localStorage.removeItem(keys.auto) } catch { setNotice('未能移除自动保存记录，请在浏览器清除网站数据。') } } }}>在这台设备自动保存当前输入（默认关闭）</Check>
            <div className="actions"><button className="button" onClick={saveScenario}>保存 / 覆盖同名方案</button><button className="button secondary" onClick={() => canExport() && download(JSON.stringify({ format: 'cph-house-financing', version: 1, scenario: s }, null, 2), 'cph-scenario.json', 'application/json')}>导出 JSON</button><button className="button secondary" onClick={() => fileInput.current?.click()}>导入 JSON</button><button className="button secondary" onClick={() => canExport() && download(comparisonCsv(s), 'cph-budget.csv', 'text/csv;charset=utf-8')}>导出对比 CSV</button></div>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="导入方案文件" onChange={async e => {
              const file = e.target.files?.[0]; if (!file) return
              try { if (file.size > 1_000_000) throw new Error('文件超过 1 MB'); replaceScenario(parseImport(await file.text())) }
              catch (error) { setNotice(error instanceof Error ? error.message : '导入失败；当前方案未改变') }
              e.target.value = ''
            }} /><p className="small-note">JSON 与 CSV 包含你的输入或结果，仅由浏览器下载，不上传。公共设备请勿启用保存。不同标签页不会自动同步；浏览器无痕模式可能不保留数据。</p>
          </section>
          <section className="panel"><SectionTitle title="已保存方案" />{saved.length === 0 ? <p className="section-help">还没有保存的方案。</p> : saved.map((item, index) => <div key={index} className="saved-row"><div><strong>{item.name}</strong><small>{money(item.price)} kr. 房价 · {item.years} 年 · {item.demo ? '演示' : '个人'}</small></div><div><button className="text-button" onClick={() => replaceScenario(item)}>载入</button><button className="text-button negative" onClick={() => persistSaved(saved.filter((_, i) => i !== index))}>删除</button></div></div>)}</section>
          <section className="panel"><SectionTitle title="匿名情景模板" /><p className="section-help">模板会替换当前未保存输入，均非金融机构报价。</p><div className="actions">{(['base', 'conservative', 'stress'] as const).map(kind => <button key={kind} className="button secondary" onClick={() => {
            const next = createScenario()
            if (kind === 'conservative') { next.name = '匿名保守方案'; next.reserve = 8000; next.housingTotal = 4000; next.livingTotal = 6000 }
            if (kind === 'stress') { next.name = '匿名利率压力方案'; for (const p of products) if (p !== 'fixed') next.loans[p].resetRate = next.loans[p].rate + 3 }
            replaceScenario(next); go('overview')
          }}>{kind === 'base' ? '基础情景' : kind === 'conservative' ? '保守预算' : '重置 +3 个百分点'}</button>)}</div></section>
          <section className="panel"><SectionTitle title="清除本机记录" /><p className="small-note">仅移除本工具保存的方案与自动保存，不清除同域其他应用的数据。当前输入恢复为匿名演示。</p><button className="button secondary danger" onClick={() => {
            if (!window.confirm('删除本工具全部已保存方案和自动保存？下载到本地的文件不会被删除。')) return
            try { localStorage.removeItem(keys.auto); localStorage.removeItem(keys.saved); setAutoSave(false); setSaved([]); replaceScenario(createScenario()); setNotice('本工具的本机记录已清除。') }
            catch { setNotice('清除失败，请使用浏览器的网站数据设置。') }
          }}>清除本工具数据</button></section>
        </div>}
        <footer><span>住有所算 <b>·</b> 为生活留余地</span><span>独立工具，与 RD / Danske Bank 无隶属关系。不是贷款承诺、银行审批或税务建议。</span></footer>
      </main>
    </div>
  </invalidContext.Provider>
}

function LoanEditor({ p, loan: l, update, io }: { p: Product; loan: LoanInput; update: (patch: Partial<LoanInput>) => void; io: boolean }) {
  return <section className="panel loan-editor"><SectionTitle title={productNames[p]} /><span className="rate-kind">{kindNames[l.kind]}</span>
    <div className="form-grid two">
      <Field label={`${productNames[p]} 年利率`} value={l.rate} max={30} unit="%" onChange={v => update({ rate: v, kind: 'manual', asOf: '', source: '', bidragChecked: l.bidragChecked })} />
      {p === 'fixed' ? <Field label="已扣 kursfradrag 的债券交割价格" value={l.bondPrice} min={1} max={120} unit="kurs" onChange={v => update({ bondPrice: v, kind: 'manual' })} /> : <>
        <Field label="距下一次重置" value={l.resetAfterMonths} min={1} max={600} step="1" unit="月" onChange={v => update({ resetAfterMonths: v })} />
        <Field label="重置后假设年利率（可留空）" value={l.resetRate} max={30} unit="%" onChange={v => update({ resetRate: v })} onClear={() => update({ resetRate: null })} />
      </>}
      <Select label="利率数据性质" value={l.kind} onChange={v => { if (v === 'manual' || v === 'forecast' || v === 'historical' || v === 'published') update({ kind: v }) }}>
        {l.kind === 'demo' && <option value="demo">匿名演示</option>}<option value="manual">手动假设</option><option value="published">来源公布值（自行核验）</option><option value="forecast">预测情景，不是当前报价</option><option value="historical">历史值</option>
      </Select>
      <label className="text-field">利率报价 / 预测发布日期<input type="date" value={l.asOf.slice(0, 10)} onChange={e => update({ asOf: e.target.value })} /></label>
      <label className="text-field wide">利率来源 HTTPS 链接<input type="url" placeholder="https://…" value={l.source} onChange={e => update({ source: e.target.value })} /></label>
    </div>
    <p className="small-note">数据日期：{l.asOf ? l.asOf.slice(0, 10) : '未核验'} {l.asOf && quoteStale(l.kind, l.asOf) && <strong className="negative">· 已过期或非当前</strong>} {l.source && <SourceLink href={l.source}>来源</SourceLink>}</p>
    <div className="divider" />
    <Select label="Bidrag 输入方式" value={l.bidragMode} onChange={v => { if (v === 'missing' || v === 'flat' || v === 'bands') update({ bidragMode: v }) }}><option value="missing">缺失 · 需要已核验 bidrag</option><option value="bands">自住房 0–40 / 40–60 / 60–80% 分段</option><option value="flat">此贷款已核验的综合费率</option></Select>
    {l.bidragMode === 'bands' && <div className="form-grid three">{l.bands.map((v, i) => <Field key={i} label={['0–40% LTV', '40–60% LTV', '60–80% LTV'][i]} value={v} max={30} unit="%/年" onClear={() => { const bands = [...l.bands] as LoanInput['bands']; bands[i] = null; update({ bands, bidragChecked: false }) }} onChange={n => { const bands = [...l.bands] as LoanInput['bands']; bands[i] = n; update({ bands, bidragChecked: false }) }} />)}</div>}
    {l.bidragMode === 'flat' && <Field label="此贷款综合 bidrag 年费率（未含 IO / 季付附加）" value={l.bidragFlat} max={30} unit="%" onChange={v => update({ bidragFlat: v, bidragChecked: false })} onClear={() => update({ bidragFlat: null, bidragChecked: false })} />}
    {io && <div className="form-grid two"><Field label="IO 附加：0–60% LTV" value={l.ioLow} max={30} unit="百分点" onChange={v => update({ ioLow: v, bidragChecked: false })} onClear={() => update({ ioLow: null, bidragChecked: false })} /><Field label="IO 附加：60–80% LTV" value={l.ioHigh} max={30} unit="百分点" onChange={v => update({ ioHigh: v, bidragChecked: false })} onClear={() => update({ ioHigh: null, bidragChecked: false })} /></div>}
    {l.kind !== 'demo' && <><label className="text-field">Bidrag 价目表生效日期<input type="date" value={l.bidragAsOf} onChange={e => update({ bidragAsOf: e.target.value, bidragChecked: false })} /></label><label className="text-field">Bidrag 核验来源 HTTPS 链接<input type="url" placeholder={sourceUrls.bidrag} value={l.bidragSource} onChange={e => update({ bidragSource: e.target.value, bidragChecked: false })} /></label><Check checked={l.bidragChecked} onChange={v => update({ bidragChecked: v })}>已核对适用于本产品、自住房、新贷款及付款方式的有效价目表</Check></>}
    <p className="small-note">{l.kind === 'demo' ? '演示分段不是 RD 价目表。修改利率后自动切为手动，须核验 bidrag。' : `Bidrag：${l.bidragChecked ? '已手动确认' : '待核验'} · ${l.bidragAsOf || '未填生效日期'}`} <SourceLink href={sourceUrls.bidrag}>查看官方价目表</SourceLink></p>
  </section>
}

function LoanDetail({ s, r }: { s: Scenario; r: Result }) {
  const b = budget(s)
  const reset = s.loans[r.product].resetAfterMonths
  const allocation = [
    { name: '抵押贷款（税后）', value: r.annual.net, color: '#087f72' },
    { name: '银行贷款（税后）', value: r.annualBank.net, color: '#68a99d' },
    { name: '住宅与固定开销', value: b.housing + b.fixed, color: '#9eabbc' },
    { name: '日常消费', value: b.living, color: '#e5bc7b' },
    { name: '现金结余', value: r.disposable, color: '#b9dfcd' },
  ]
  const total = allocation.reduce((sum, item) => sum + Math.max(0, item.value), 0)
  const warnings = [...r.warnings]
  const loan = s.loans[r.product]
  if (!loan.asOf && loan.kind !== 'demo') warnings.push('利率缺少报价日期；仅作为手动假设。')
  if (loan.asOf && quoteStale(loan.kind, loan.asOf)) warnings.push('利率来源日期已过期或无效；不能当作当前报价。')
  if (r.debtFactor !== null && r.debtFactor > 4) warnings.push('负债比高于 4 倍参考值；这不是拒贷判断。')
  return <>
    <section className="panel detail-panel"><SectionTitle overline="THE NUMBERS BEHIND IT" title="月供里，钱去了哪里？"><span className="pill">{productNames[r.product]}</span></SectionTitle>
      <p className="section-help">首月与首年平均分开显示；以下仅抵押贷款，银行贷款另列。单位 kr. / 月。</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="月供拆解"><table className="breakdown"><thead><tr><th>构成</th><th>首月{ s.paymentsPerYear === 4 && '月均计提'}</th><th>首年平均</th></tr></thead><tbody>
        {([['interest', '利息 / Rente'], ['principal', '还本 / Afdrag · 形成权益'], ['contribution', '管理费 / Bidrag'], ['gross', '税前月供 / Brutto'], ['tax', '税收抵减估计（非本金）'], ['net', '税后负担 / Netto']] as const).map(([k, title]) => <tr key={k} className={k === 'net' ? 'total-row' : ''}><th>{title}</th><td>{money(r.first[k])}</td><td>{money(r.annual[k])}</td></tr>)}
        <tr><th>银行贷款（税后，额外计入）</th><td>{money(r.bankSchedule[0].net)}</td><td>{money(r.annualBank.net)}</td></tr>
      </tbody></table></div>
      <div className="detail-metrics"><span>抵押名义本金 <b>{money(r.principal)} kr.</b></span><span>净用于房款 <b>{money(r.amount)} kr.</b></span><span>债券折价 / 溢价 <b>{money(r.bondLoss)} kr.</b></span><span>按需银行本金 <b>{money(r.bankPrincipal)} kr.</b></span><span>现金价值 LTV <b>{pct(r.ltv)}</b></span><span>名义本金 / 估值 <b>{pct(r.nominalLtv)}</b></span><span>加权 bidrag <b>{pct(r.baseBidrag)} / 年</b></span><span>IO 附加（仅 IO 期）<b>{pct(r.ioBidrag)} / 年</b></span><span>全部抵押一次性费用 <b>{money(r.fees)} kr.</b></span><span>首付 + 现金费用 <b>{money(r.cashUpfront)} kr.</b></span></div>
      <p className="small-note">LTV 与分段位置用放款时债券现金价值（名义本金 × 输入交割价格），而 bidrag 金额乘剩余名义本金。不会逐月重新降档。真实授信估价及计价时点须与银行核对。未计算 ÅOP / 提前赎回 / 再融资成本。</p>
    </section>
    <section className="panel"><SectionTitle title="每月收入的去向" /><div className="allocation" role="img" aria-label={allocation.map(x => `${x.name} ${money(x.value)} kr.`).join('，')}>{allocation.map(item => <span key={item.name} style={{ width: `${total ? Math.max(0, item.value) / total * 100 : 0}%`, background: item.color }} />)}</div><div className="legend">{allocation.map(item => <div key={item.name}><i style={{ background: item.color }} /><span>{item.name}</span><b className={item.value < 0 ? 'negative' : ''}>{money(item.value)}</b></div>)}</div>{r.disposable < 0 && <p className="negative small-note">现金流为负，图条只展示非负支出；负结余未伪装成正余额。</p>}</section>
    <section className="panel"><SectionTitle overline="A LITTLE ROOM FOR CHANGE" title="如果利率变了呢？" />
      {r.product === 'fixed' ? <p className="section-help">固定利率不模拟随市场利率重置。固定票息不代表 bidrag、银行贷款利率或住宅开销永远不变。</p> : reset >= r.schedule.length ? <p className="section-help">下一次重置在本贷款到期之后，没有期内重置压力窗口。</p> : <>
        <p className="section-help">从第 {reset + 1} 月起，在剩余本金与剩余年限上重算，基准重置年利率 {pct(s.loans[r.product].resetRate ?? s.loans[r.product].rate)}，再加指定百分点；表中为随后 12 个月平均。不改变重置前现金流，银行贷款利率保持手动假设。</p>
        <div className="stress-grid">{[0, 1, 2, 3].map(delta => {
          const calculated = calculate(s, r.product, r.amount, delta)
          const future = calculated.ok ? windowCash(s, calculated.value, reset) : null
          return <div key={delta} className={delta === 0 ? '' : 'stress-card'}><span>{delta === 0 ? '基准重置情景' : `+${delta} 个百分点`}</span><strong className={future && future.cash < s.reserve ? 'negative' : ''}>{future ? money(future.cash) : '—'}</strong><small>消费后结余 kr. / 月</small></div>
        })}</div>
      </>}
      {s.ioYears > 0 && <div className="io-callout">先息后本结束：第 {s.ioYears * 12 + 1} 月开始摊还，剩余 {s.years - s.ioYears} 年。期末本金 {money(r.schedule[s.ioYears * 12 - 1].balance)} kr.；随后 12 个月抵押税后月供约 {money(windowCash(s, r, s.ioYears * 12).mortgage.net)} kr.，结余约 {money(windowCash(s, r, s.ioYears * 12).cash)} kr. / 月。</div>}
    </section>
    <section className="panel"><SectionTitle title="需要留意的地方" /><ul className="warnings">{warnings.map(w => <li key={w}>{w}</li>)}</ul></section>
    <section className="panel"><details><summary>展开逐年摊还与剩余本金</summary><p className="small-note">利率在每次重置后沿用所填情景，不是对未来 30 年的预测。年均月供不含银行贷款。</p><div className="table-scroll" tabIndex={0} role="region" aria-label="逐年摊还表"><table className="breakdown"><thead><tr><th>年</th><th>月均税前</th><th>月均税后</th><th>全年还本</th><th>年末本金</th></tr></thead><tbody>{Array.from({ length: s.years }, (_, i) => {
      const rows = r.schedule.slice(i * 12, i * 12 + 12)
      const a = average(rows)
      return <tr key={i}><th>{i + 1}</th><td>{money(a.gross)}</td><td>{money(a.net)}</td><td>{money(a.principal * 12)}</td><td>{money(rows[rows.length - 1].balance)}</td></tr>
    })}</tbody></table></div><button className="text-button" onClick={() => download(scheduleCsv(r), 'cph-amortization-budget.csv', 'text/csv;charset=utf-8')}>下载抵押贷款逐月计划 CSV ↓</button></details></section>
  </>
}

function Sources({ market, loading, refresh, apply }: { market: Market; loading: boolean; refresh: () => Promise<void>; apply: () => void }) {
  return <div className="form-page"><section className="panel"><SectionTitle overline="PROVENANCE" title="公开数据更新状态" /><div className="alert soft">{market.message}</div><dl className="source-dates"><div><dt>最近尝试获取</dt><dd>{stamp(market.lastAttempt)}</dd></div><div><dt>最后成功获取</dt><dd>{stamp(market.lastSuccess)}</dd></div><div><dt>Bidrag 审阅版本</dt><dd>{market.data?.bidragVersion ?? '未配置经授权来源'}</dd></div></dl><div className="actions"><button className="button secondary" disabled={loading} onClick={() => void refresh()}>{loading ? '检查中…' : '检查本站公开数据'}</button><button className="button" disabled={market.status !== 'ok' || !market.data} onClick={apply}>应用已核验来源到当前方案</button></div><p className="small-note">按钮仅获取本站静态 JSON，不发送家庭输入。报价 3 天、预测 45 天、获取记录 30 天后标记过期；获取失败、价目表版本变更或日期异常时不自动覆盖手动输入。预设值不是实时行情。</p></section>
    <section className="panel"><SectionTitle title="官方核验入口" /><div className="source-list">
      <div><SourceLink href={sourceUrls.rates}>RD 当前利率与债券价格</SourceLink><p>区分票息与债券交割价格；实际数字和报价时间以原网页为准，不能把获取时间当作报价时间。</p></div>
      <div><SourceLink href={sourceUrls.forecast}>RD 利率预测</SourceLink><p>F3 / F5 预测不是当前报价；FlexKort 当前参考也不是未来承诺。</p></div>
      <div><SourceLink href={sourceUrls.bidrag}>RD 官方价目表 PDF</SourceLink><p>核对自住房、新贷款、产品、付款频率和先息后本附加。生效日期、版本与个人贷款条件可能不同；不使用旧文档中统一的费率。</p></div>
      <div><SourceLink href={sourceUrls.tax}>RD 税前 / 税后说明</SourceLink> · <SourceLink href={sourceUrls.skat}>SKAT 利息抵扣指引</SourceLink><p>利息和 bidrag 通常有税效，本金不是税务支出；抵减比例因个人情况而异。</p></div>
      <div><SourceLink href={sourceUrls.bank}>Danske Bank 购房能力说明</SourceLink><p>首付 5%、抵押 LTV 80%、负债比 3.5–4 只是参考条件，不能代替完整授信评估。所有债务及未用信贷额度都计入负债比。</p></div>
      <div><SourceLink href={sourceUrls.calculator}>RD 贷款计算器</SourceLink> · <SourceLink href={sourceUrls.terms}>RD 网站使用条款</SourceLink><p>本工具不调用需个人信息的银行接口，不绕过 CORS、登录或数据使用条款。未获授权，不自动抓取或镜像银行内容。</p></div>
    </div></section>
    {market.data && <section className="panel"><SectionTitle title="已获取报价时间（不是抓取时间）" />{products.map(p => <div key={p} className="saved-row"><div><strong>{productNames[p]}</strong><small>{kindNames[market.data!.quotes[p].kind]} · {stamp(market.data!.quotes[p].asOf)}{quoteStale(market.data!.quotes[p].kind, market.data!.quotes[p].asOf) && ' · 已过期'}</small></div><SourceLink href={market.data!.quotes[p].source}>原始来源</SourceLink></div>)}</section>}
    <section className="panel"><SectionTitle title="计算边界与口径" /><div className="method-grid"><div><h3>现金流</h3><p>税后工资 + 其他经常收入 − 抵押税后月供 − 银行税后月供 − 住宅费用 − 固定开支 − 日常消费。</p></div><div><h3>Rådighedsbeløb</h3><p>扣掉融资、住宅和其他固定开支后的参考可支配额，尚未扣日常消费。各银行对费用的分类和最低要求不同。</p></div><div><h3>固定利率债券</h3><p>净放款除以交割价格得到名义本金；融资费用时同时解出费用与本金。LTV 按债券现金价值除以房产估值，名义负债比单列，不能混为一谈。</p></div><div><h3>不承诺的部分</h3><p>不计算个税精确结果、ÅOP、利率衍生品、提前赎回、再融资费用或房价涨跌。边界情况须与银行核对。</p></div></div></section>
    <section className="panel"><SectionTitle title="隐私与存储" /><p>无注册、无分析追踪、无第三方脚本或远程字体。输入只在浏览器内计算；本机保存默认关闭。本站静态资源请求仍会由托管服务处理常规访问日志，但请求不携带财务输入。切勿将个人 JSON / CSV、薪资单或私人需求文档提交到公开仓库。</p></section>
  </div>
}

export default App
