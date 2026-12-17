import { useEffect, useMemo, useRef, useState } from 'react'
import { budget } from './finance'
import { estimateIncome, netAtShare, type IncomeInput } from './income'
import { trMsg, useLang, type Txt } from './i18n'
import { budgetKeys, expenseNames, expenseNamesEn, type Scenario } from './model'
import { parsePayslip, payslipFields, payslipLabels, toIncomePatch, type PayslipField } from './payslip'
import { readSalaryPresets, writeSalaryPresets, type SalaryPreset } from './storage'
import { Check, Field, Icon, money, SectionTitle } from './ui'

type Draft = Record<PayslipField, { value: number | null; line: string; use: boolean }>
const emptyDraft = (): Draft => Object.fromEntries(payslipFields.map(f => [f, { value: null, line: '', use: false }])) as Draft
const shareSteps = [0, 3, 5, 7, 10, 15]

function PayslipPanel({ onApply, notify }: { onApply: (patch: Partial<IncomeInput>, warnings: Txt[]) => void; notify: (m: string) => void }) {
  const { t, tx, lang } = useLang()
  const [status, setStatus] = useState<'idle' | 'reading' | 'review' | 'error'>('idle')
  const [progress, setProgress] = useState(0)
  const [confidence, setConfidence] = useState<number | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const discard = () => { setDraft(emptyDraft()); setStatus('idle'); setConfidence(null); setPreview(''); setError('') }
  const manual = () => { discard(); setDraft(Object.fromEntries(payslipFields.map(f => [f, { value: null, line: '', use: true }])) as Draft); setStatus('review') }
  const read = async (file: File) => {
    setError(''); setConfidence(null); setProgress(0); setStatus('reading')
    setPreview(URL.createObjectURL(file))
    try {
      const { recognizeLocally } = await import('./ocr')
      const out = await recognizeLocally(file, p => setProgress(p))
      const found = parsePayslip(out.text)
      const next = emptyDraft()
      for (const f of payslipFields) if (found[f]) next[f] = { value: found[f]!.value, line: found[f]!.line, use: true }
      setDraft(next); setConfidence(out.confidence); setStatus('review')
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : '', lang) || t('本机识别失败。', 'Local recognition failed.'))
      setStatus('error')
    }
  }
  const recognised = payslipFields.filter(f => draft[f].line).length
  return <section className="panel payslip-panel" aria-labelledby="payslip-title">
    <div className="section-title"><div><span className="overline">PAYSLIP · LOCAL ONLY</span><h2 id="payslip-title">{t('上传工资单图片，生成预设', 'Upload a payslip image to create a preset')}</h2></div></div>
    <p className="privacy-note"><Icon name="shield" />{t('图片只在你的浏览器中用随本站打包的 OCR 模型识别，不上传服务器、不使用第三方服务，也不会被保存；只有你确认的数字会填入表单。', 'The image is read only in your browser with an OCR model bundled with this site. It is not uploaded, sent to third parties or stored; only the numbers you confirm are used.')}</p>
    <div className="actions">
      <button className="button" onClick={() => input.current?.click()} disabled={status === 'reading'}><Icon name="upload" />{t('选择工资单图片', 'Choose payslip image')}</button>
      <button className="button secondary" onClick={manual} disabled={status === 'reading'}>{t('跳过识别，手动填写', 'Skip OCR, enter manually')}</button>
      {status !== 'idle' && status !== 'reading' && <button className="button secondary" onClick={discard}>{t('丢弃识别结果', 'Discard result')}</button>}
    </div>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={t('工资单图片', 'Payslip image')} data-testid="payslip-input" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = ''
      if (file) void read(file)
    }} />
    {status === 'reading' && <div className="ocr-progress" role="status"><span>{t('本机识别中…', 'Reading locally…')} {Math.round(progress * 100)}%</span><progress max={1} value={progress} aria-label={t('识别进度', 'Recognition progress')} /></div>}
    {status === 'error' && <div role="alert" className="alert">{error} {t('请改用手动填写。', 'Please enter the values manually.')}</div>}
    {status === 'review' && <div className="ocr-review">
      {preview && <img className="payslip-preview" src={preview} alt={t('所选工资单预览（仅本机）', 'Selected payslip preview (local only)')} />}
      <div className="ocr-table">
        <p className={confidence !== null && confidence < 70 ? 'alert' : 'small-note'} role="status">{confidence === null
          ? t('手动模式：填写工资单上的数字，未知项可留空。', 'Manual mode: type the numbers from your payslip; leave unknown items empty.')
          : t(`识别到 ${recognised} 项，置信度约 ${Math.round(confidence)}%。${confidence < 70 ? '识别不可靠，' : ''}请逐项核对或修改后再应用。`, `${recognised} items found, confidence about ${Math.round(confidence)}%. ${confidence < 70 ? 'Recognition is unreliable — ' : ''}Check or edit each value before applying.`)}</p>
        {payslipFields.map(f => <div key={f} className="ocr-row">
          <Check checked={draft[f].use} onChange={v => setDraft(d => ({ ...d, [f]: { ...d[f], use: v } }))}>{t('使用', 'Use')}</Check>
          <Field label={tx(payslipLabels[f])} value={draft[f].value} unit={f === 'taxRate' ? '%' : 'kr.'} max={f === 'taxRate' ? 70 : 1e9}
            hint={draft[f].line ? t(`识别自：“${draft[f].line}”`, `Read from: “${draft[f].line}”`) : undefined}
            onChange={v => setDraft(d => ({ ...d, [f]: { ...d[f], value: v, use: true } }))} onClear={() => setDraft(d => ({ ...d, [f]: { ...d[f], value: null, use: false } }))} />
        </div>)}
        <div className="actions"><button className="button" onClick={() => {
          const values: Partial<Record<PayslipField, number>> = {}
          for (const f of payslipFields) if (draft[f].use && draft[f].value !== null) values[f] = draft[f].value!
          if (!Object.keys(values).length) { notify(t('没有选中的数字。', 'No values selected.')); return }
          const { patch, warnings } = toIncomePatch(values)
          onApply(patch, warnings); discard()
        }}>{t('确认并应用到税后收入估算', 'Confirm and apply to the net income estimate')}</button></div>
      </div>
    </div>}
  </section>
}

export function EconomyStep({ s, setS, notify }: { s: Scenario; setS: (fn: (prev: Scenario) => Scenario) => void; notify: (m: string) => void }) {
  const { t, tx, lang } = useLang()
  const i = s.income
  const est = useMemo(() => estimateIncome(i), [i])
  const b = budget(s)
  const [presets, setPresets] = useState<SalaryPreset[]>([])
  const [presetName, setPresetName] = useState('')
  const [hints, setHints] = useState<Txt[]>([])
  useEffect(() => { try { setPresets(readSalaryPresets()) } catch { notify(t('本机工资预设损坏，未载入。', 'Local salary presets are corrupt and were not loaded.')) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const setIncome = (patch: Partial<IncomeInput>) => setS(prev => ({ ...prev, income: { ...prev.income, ...patch } }))
  const update = <K extends keyof Scenario,>(k: K, v: Scenario[K]) => setS(prev => ({ ...prev, [k]: v }))
  const persist = (list: SalaryPreset[], message: string) => {
    try { writeSalaryPresets(list); setPresets(list); notify(message) }
    catch { notify(t('保存失败：浏览器存储不可用。', 'Saving failed: browser storage is unavailable.')) }
  }
  return <div className="form-page">
    <PayslipPanel notify={notify} onApply={(patch, warnings) => { setIncome(patch); setHints(warnings); notify(t('已应用你确认的工资单数字；原图未保存。', 'Applied the values you confirmed; the image was not stored.')) }} />
    {hints.length > 0 && <div className="alert soft" role="status"><ul className="warnings">{hints.map(h => <li key={h.en}>{tx(h)}</li>)}</ul></div>}

    <section className="panel"><SectionTitle overline="INCOME" title={t('税后月收入', 'Net monthly income')}><span className="pill" data-testid="net-income">{money(est.net)} kr.</span></SectionTitle>
      <div className="segmented" role="group" aria-label={t('收入输入方式', 'Income input mode')}><button aria-pressed={i.mode === 'estimate'} onClick={() => setIncome({ mode: 'estimate' })}>{t('由税前工资估算', 'Estimate from gross')}</button><button aria-pressed={i.mode === 'direct'} onClick={() => setIncome({ mode: 'direct' })}>{t('直接输入税后', 'Enter net directly')}</button></div>
      {i.mode === 'direct' ? <Field label={t('税后月收入', 'Net monthly income')} value={i.directNet} onChange={v => setIncome({ directNet: v })} /> : <>
        <div className="form-grid">
          <Field label={t('税前月工资', 'Gross monthly salary')} value={i.gross} onChange={v => setIncome({ gross: v })} />
          <div className="field share-field">
            <label htmlFor="share-range">{t('购股计划比例（0–15%）', 'Share plan (0–15%)')} <b data-testid="share-value">{i.sharePct}%</b></label>
            <input id="share-range" type="range" min={0} max={15} step={0.5} value={i.sharePct} onChange={e => setIncome({ sharePct: Number(e.target.value) })} aria-valuetext={`${i.sharePct}%`} />
            <div className="range-scale" aria-hidden="true"><span>0%</span><span>5%</span><span>10%</span><span>15%</span></div>
          </div>
          <Field label={t('购股比例（精确输入）', 'Share plan (exact)')} value={i.sharePct} max={15} unit="%" onChange={v => setIncome({ sharePct: v })} />
          <Field label={t('员工养老金比例', 'Employee pension')} value={i.pensionPct} max={30} unit="%" onChange={v => setIncome({ pensionPct: v })} />
          <Field label={t('ATP 员工部分 / 月', 'ATP employee share / month')} value={i.atp} onChange={v => setIncome({ atp: v })} />
          <Field label={t('应税福利 / 月', 'Taxable benefits / month')} value={i.benefits} onChange={v => setIncome({ benefits: v })} hint={t('如免费电话、网络等', 'e.g. free phone or internet')} />
          <Field label={t('AM-bidrag 比例', 'AM-bidrag rate')} value={i.amRate} max={20} unit="%" onChange={v => setIncome({ amRate: v })} />
          <Field label={t('扣税比例 / Trækprocent', 'Withholding rate / Trækprocent')} value={i.taxRate} max={70} unit="%" onChange={v => setIncome({ taxRate: v })} hint={t('见税卡（skattekort）', 'See your tax card (skattekort)')} />
          <Field label={t('月度扣除额 / Fradrag', 'Monthly deduction / Fradrag')} value={i.deduction} onChange={v => setIncome({ deduction: v })} />
          <Field label={t('其他税后扣款 / 月', 'Other after-tax deductions / month')} value={i.afterTaxDeductions} onChange={v => setIncome({ afterTaxDeductions: v })} />
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t('税后收入计算过程', 'Net income calculation')}><table className="breakdown calc-table"><thead><tr><th>{t('计算过程', 'Calculation')}</th><th>kr. / {t('月', 'mo')}</th></tr></thead><tbody>
          {est.steps.map((step, k) => <tr key={k} className={k === est.steps.length - 1 ? 'total-row' : ''}><th>{tx(step.label)}{step.note && <small>{tx(step.note)}</small>}</th><td>{step.amount < 0 ? '−' : ''}{money(Math.abs(step.amount))}</td></tr>)}
        </tbody></table></div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t('不同购股比例的税后收入', 'Net income by share-plan rate')}><table className="breakdown share-table"><thead><tr><th>{t('购股比例', 'Share plan')}</th>{shareSteps.map(p => <th key={p}>{p}%</th>)}</tr></thead><tbody>
          <tr><th>{t('税后月收入', 'Net / month')}</th>{shareSteps.map(p => <td key={p}>{money(netAtShare(i, p))}</td>)}</tr>
          <tr><th>{t('与当前相比', 'vs. current')}</th>{shareSteps.map(p => { const d = netAtShare(i, p) - est.net; return <td key={p}>{d > 0 ? '+' : ''}{money(d)}</td> })}</tr>
        </tbody></table></div>
        <Check checked={i.calibrate} onChange={v => setIncome({ calibrate: v })}>{t('用一张真实工资单校准（模型与实发之间的固定差额）', 'Calibrate with one real payslip (fixed gap between model and net pay)')}</Check>
        {i.calibrate && <div className="form-grid">
          <Field label={t('参考工资单：税前工资', 'Reference payslip: gross')} value={i.refGross} onChange={v => setIncome({ refGross: v })} />
          <Field label={t('参考工资单：购股比例', 'Reference payslip: share plan')} value={i.refSharePct} max={100} unit="%" onChange={v => setIncome({ refSharePct: v })} />
          <Field label={t('参考工资单：实发金额', 'Reference payslip: net pay')} value={i.refNet} onChange={v => setIncome({ refNet: v })} />
        </div>}
        <p className="small-note">{t('这是参数化估算，不是工资系统或税务结论：未含加班、奖金、假期补贴、个人特殊扣除等。请以税卡和工资单为准，可随时改用“直接输入税后”。', 'This is a parameterised estimate, not payroll or tax advice: overtime, bonuses, holiday supplements and special deductions are not included. Your tax card and payslip prevail; switch to “Enter net directly” at any time.')}</p>
      </>}
      <div className="preset-row">
        <label className="text-field">{t('工资预设名称', 'Salary preset name')}<input value={presetName} maxLength={60} placeholder={t('例如：当前工资单', 'e.g. current payslip')} onChange={e => setPresetName(e.target.value)} /></label>
        <button className="button secondary" onClick={() => {
          const name = presetName.trim() || t('工资预设', 'Salary preset')
          if (presets.length >= 20 && !presets.some(p => p.name === name)) { notify(trMsg('最多保存 20 个工资预设，请先删除旧预设', lang)); return }
          persist([...presets.filter(p => p.name !== name), { name, income: structuredClone(i) }], t('工资预设已保存在本机（仅数字，不含图片）。', 'Salary preset saved on this device (numbers only, no image).'))
        }}>{t('保存为本机工资预设', 'Save as local salary preset')}</button>
      </div>
      {presets.length > 0 && <div className="preset-list">{presets.map(p => <div key={p.name} className="saved-row"><div><strong>{p.name}</strong><small>{p.income.mode === 'direct' ? t(`直接税后 ${money(p.income.directNet)} kr.`, `Net ${money(p.income.directNet)} kr.`) : t(`税前 ${money(p.income.gross)} kr. · 购股 ${p.income.sharePct}%`, `Gross ${money(p.income.gross)} kr. · share ${p.income.sharePct}%`)}</small></div><div><button className="text-button" onClick={() => { setIncome(p.income); notify(t('已载入工资预设。', 'Salary preset loaded.')) }}>{t('载入', 'Load')}</button><button className="text-button negative" onClick={() => persist(presets.filter(x => x.name !== p.name), t('已删除工资预设。', 'Salary preset deleted.'))}>{t('删除', 'Delete')}</button></div></div>)}</div>}
    </section>

    <section className="panel"><SectionTitle overline="HOUSEHOLD" title={t('家庭其他收入、资产与债务', 'Other household income, assets and debt')} /><div className="form-grid">
      <Field label={t('其他家庭税后月收入', 'Other household net income / month')} value={s.additionalNet} onChange={v => update('additionalNet', v)} />
      <Field label={t('其他家庭税前月收入', 'Other household gross income / month')} value={s.otherGross} onChange={v => update('otherGross', v)} hint={t('用于负债比', 'Used for the debt factor')} />
      <Field label={t('可动用现金（含首付）', 'Available cash (incl. down payment)')} value={s.liquidSavings} onChange={v => update('liquidSavings', v)} />
      <Field label={t('已有债务本金（不含本次新贷款）', 'Existing debt principal (excl. new loans)')} value={s.existingDebt} onChange={v => update('existingDebt', v)} />
      <Field label={t('尚未使用的信用额度', 'Unused credit lines')} value={s.unusedCredit} onChange={v => update('unusedCredit', v)} />
      <Field label={t('最低月度结余目标', 'Minimum monthly reserve')} value={s.reserve} onChange={v => update('reserve', v)} />
    </div><Check checked={s.taxAlreadyIncluded} onChange={v => update('taxAlreadyIncluded', v)}>{t('税后收入已包含本次贷款的利息 / bidrag 抵税（关闭重复抵减）', 'Net income already includes interest / bidrag tax relief for this loan (avoid double counting)')}</Check>
      <p className="small-note">{t('股票变现只作为可动用现金，不计入经常收入。', 'Selling shares counts as available cash, not as regular income.')}</p>
    </section>

    <section className="panel"><SectionTitle title={t('日常生活消费', 'Living costs')}><span className="pill">{money(b.living)} kr. / {t('月', 'mo')}</span></SectionTitle>
      <div className="segmented" role="group" aria-label={t('生活消费输入方式', 'Living cost input mode')}><button aria-pressed={s.livingMode === 'total'} onClick={() => update('livingMode', 'total')}>{t('使用总额', 'Use total')}</button><button aria-pressed={s.livingMode === 'detail'} onClick={() => update('livingMode', 'detail')}>{t('逐项填写', 'Itemise')}</button></div>
      {s.livingMode === 'total' ? <Field label={t('生活消费总额 / 月', 'Living costs total / month')} value={s.livingTotal} onChange={v => update('livingTotal', v)} /> :
        <div className="form-grid">{budgetKeys.living.map(k => <Field key={k} label={lang === 'en' ? expenseNamesEn[k] : expenseNames[k]} value={s.expenses[k]} onChange={v => update('expenses', { ...s.expenses, [k]: v })} />)}</div>}
      <p className="small-note">{s.livingMode === 'total' ? t('只计入总额，明细暂不参与计算。', 'Only the total counts; items are ignored.') : t('只计入明细，总额暂不参与计算。', 'Only the items count; the total is ignored.')}</p>
    </section>
    <section className="panel"><SectionTitle title={t('汽车、交通与其他固定开支', 'Car, transport and other fixed costs')}><span className="pill">{money(b.fixed)} kr. / {t('月', 'mo')}</span></SectionTitle><div className="form-grid">{budgetKeys.fixed.map(k => <Field key={k} label={lang === 'en' ? expenseNamesEn[k] : expenseNames[k]} value={s.expenses[k]} onChange={v => update('expenses', { ...s.expenses, [k]: v })} />)}</div><p className="small-note">{t('已有债务本金与月供不同：本金用于负债比，月供用于现金流。汽车月供如已填在汽车项，请不要在已有债务月供中重复填写。', 'Debt principal and payments differ: principal feeds the debt factor, payments feed cash flow. Do not enter a car payment twice.')}</p></section>
    <section className="summary-bar"><span>{t('家庭税后收入', 'Household net income')} <b>{money(b.income)}</b></span><span>{t('固定开支', 'Fixed costs')} <b>−{money(b.fixed)}</b></span><span>{t('日常消费', 'Living costs')} <b>−{money(b.living)}</b></span><span>{t('购房前结余', 'Left before housing')} <b>{money(b.income - b.fixed - b.living)}</b></span></section>
  </div>
}
