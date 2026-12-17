import { average, budget, calculate, scheduleCsv, windowCash, type Result } from './finance'
import { trMsg, useLang } from './i18n'
import { products, productNames, sourceUrls, type LoanInput, type Product, type Scenario } from './model'
import { quoteStale, type Market } from './market'
import { download } from './storage'
import { Check, Field, kindNames, money, pct, SectionTitle, Select, SourceLink, stamp } from './ui'

export function LoanEditor({ p, loan: l, update, io }: { p: Product; loan: LoanInput; update: (patch: Partial<LoanInput>) => void; io: boolean }) {
  const { t, tx } = useLang()
  const bandNames = ['0–40% LTV', '40–60% LTV', '60–80% LTV']
  return <section className="panel loan-editor"><SectionTitle title={productNames[p]} /><span className="rate-kind">{tx(kindNames[l.kind])}</span>
    <div className="form-grid two">
      <Field label={t(`${productNames[p]} 年利率`, `${productNames[p]} annual rate`)} value={l.rate} max={30} unit="%" onChange={v => update({ rate: v, kind: 'manual', asOf: '', source: '', bidragChecked: l.bidragChecked })} />
      {p === 'fixed' ? <Field label={t('已扣 kursfradrag 的债券交割价格', 'Bond settlement price after kursfradrag')} value={l.bondPrice} min={1} max={120} unit="kurs" onChange={v => update({ bondPrice: v, kind: 'manual' })} /> : <>
        <Field label={t('距下一次重置', 'Months to next reset')} value={l.resetAfterMonths} min={1} max={600} step="1" unit={t('月', 'mo')} onChange={v => update({ resetAfterMonths: v })} />
        <Field label={t('重置后假设年利率（可留空）', 'Assumed rate after reset (optional)')} value={l.resetRate} max={30} unit="%" onChange={v => update({ resetRate: v })} onClear={() => update({ resetRate: null })} />
      </>}
      <Select label={t('利率数据性质', 'Rate data type')} value={l.kind} onChange={v => { if (v === 'manual' || v === 'forecast' || v === 'historical' || v === 'published') update({ kind: v }) }}>
        {l.kind === 'demo' && <option value="demo">{t('匿名演示', 'Anonymous demo')}</option>}<option value="manual">{t('手动假设', 'Manual assumption')}</option><option value="published">{t('来源公布值（自行核验）', 'Published by source (verify yourself)')}</option><option value="forecast">{t('预测情景，不是当前报价', 'Forecast, not a current quote')}</option><option value="historical">{t('历史值', 'Historical value')}</option>
      </Select>
      <label className="text-field">{t('利率报价 / 预测发布日期', 'Quote / forecast date')}<input type="date" value={l.asOf.slice(0, 10)} onChange={e => update({ asOf: e.target.value })} /></label>
      <label className="text-field wide">{t('利率来源 HTTPS 链接', 'Rate source HTTPS link')}<input type="url" placeholder="https://…" value={l.source} onChange={e => update({ source: e.target.value })} /></label>
    </div>
    <p className="small-note">{t('数据日期：', 'Data date: ')}{l.asOf ? l.asOf.slice(0, 10) : t('未核验', 'not verified')} {l.asOf && quoteStale(l.kind, l.asOf) && <strong className="negative">{t('· 已过期或非当前', '· stale or not current')}</strong>} {l.source && <SourceLink href={l.source}>{t('来源', 'Source')}</SourceLink>}</p>
    <div className="divider" />
    <Select label={t('Bidrag 输入方式', 'Bidrag input')} value={l.bidragMode} onChange={v => { if (v === 'missing' || v === 'flat' || v === 'bands') update({ bidragMode: v }) }}><option value="missing">{t('缺失 · 需要已核验 bidrag', 'Missing · verified bidrag required')}</option><option value="bands">{t('自住房 0–40 / 40–60 / 60–80% 分段', 'Owner-occupied bands 0–40 / 40–60 / 60–80%')}</option><option value="flat">{t('此贷款已核验的综合费率', 'Verified flat rate for this loan')}</option></Select>
    {l.bidragMode === 'bands' && <div className="form-grid three">{l.bands.map((v, i) => <Field key={i} label={bandNames[i]} value={v} max={30} unit={t('%/年', '%/yr')} onClear={() => { const bands = [...l.bands] as LoanInput['bands']; bands[i] = null; update({ bands, bidragChecked: false }) }} onChange={n => { const bands = [...l.bands] as LoanInput['bands']; bands[i] = n; update({ bands, bidragChecked: false }) }} />)}</div>}
    {l.bidragMode === 'flat' && <Field label={t('此贷款综合 bidrag 年费率（未含 IO / 季付附加）', 'Flat annual bidrag (excl. IO / quarterly surcharges)')} value={l.bidragFlat} max={30} unit="%" onChange={v => update({ bidragFlat: v, bidragChecked: false })} onClear={() => update({ bidragFlat: null, bidragChecked: false })} />}
    {io && <div className="form-grid two"><Field label={t('IO 附加：0–60% LTV', 'IO surcharge: 0–60% LTV')} value={l.ioLow} max={30} unit={t('百分点', 'pp')} onChange={v => update({ ioLow: v, bidragChecked: false })} onClear={() => update({ ioLow: null, bidragChecked: false })} /><Field label={t('IO 附加：60–80% LTV', 'IO surcharge: 60–80% LTV')} value={l.ioHigh} max={30} unit={t('百分点', 'pp')} onChange={v => update({ ioHigh: v, bidragChecked: false })} onClear={() => update({ ioHigh: null, bidragChecked: false })} /></div>}
    {l.kind !== 'demo' && <><label className="text-field">{t('Bidrag 价目表生效日期', 'Bidrag price-list effective date')}<input type="date" value={l.bidragAsOf} onChange={e => update({ bidragAsOf: e.target.value, bidragChecked: false })} /></label><label className="text-field">{t('Bidrag 核验来源 HTTPS 链接', 'Bidrag source HTTPS link')}<input type="url" placeholder={sourceUrls.bidrag} value={l.bidragSource} onChange={e => update({ bidragSource: e.target.value, bidragChecked: false })} /></label><Check checked={l.bidragChecked} onChange={v => update({ bidragChecked: v })}>{t('已核对适用于本产品、自住房、新贷款及付款方式的有效价目表', 'I have checked the valid price list for this product, owner-occupied home, new loan and payment frequency')}</Check></>}
    <p className="small-note">{l.kind === 'demo' ? t('演示分段不是 RD 价目表。修改利率后自动切为手动，须核验 bidrag。', 'Demo bands are not the RD price list. Editing the rate switches to manual and requires verified bidrag.') : t(`Bidrag：${l.bidragChecked ? '已手动确认' : '待核验'} · ${l.bidragAsOf || '未填生效日期'}`, `Bidrag: ${l.bidragChecked ? 'confirmed manually' : 'not verified'} · ${l.bidragAsOf || 'no effective date'}`)} <SourceLink href={sourceUrls.bidrag}>{t('查看官方价目表', 'Official price list')}</SourceLink></p>
  </section>
}

export function LoanDetail({ s, r }: { s: Scenario; r: Result }) {
  const { t, lang } = useLang()
  const b = budget(s)
  const reset = s.loans[r.product].resetAfterMonths
  const allocation = [
    { name: t('抵押贷款（税后）', 'Mortgage (after tax)'), value: r.annual.net, color: '#087f72' },
    { name: t('银行贷款（税后）', 'Bank loan (after tax)'), value: r.annualBank.net, color: '#68a99d' },
    { name: t('住宅与固定开销', 'Housing & fixed costs'), value: b.housing + b.fixed, color: '#9eabbc' },
    { name: t('日常消费', 'Living costs'), value: b.living, color: '#e5bc7b' },
    { name: t('现金结余', 'Cash left'), value: r.disposable, color: '#b9dfcd' },
  ]
  const total = allocation.reduce((sum, item) => sum + Math.max(0, item.value), 0)
  const warnings = [...r.warnings]
  const loan = s.loans[r.product]
  if (!loan.asOf && loan.kind !== 'demo') warnings.push('利率缺少报价日期；仅作为手动假设。')
  if (loan.asOf && quoteStale(loan.kind, loan.asOf)) warnings.push('利率来源日期已过期或无效；不能当作当前报价。')
  if (r.debtFactor !== null && r.debtFactor > 4) warnings.push('负债比高于 4 倍参考值；这不是拒贷判断。')
  const rows = [['interest', t('利息 / Rente', 'Interest / Rente')], ['principal', t('还本 / Afdrag · 形成权益', 'Repayment / Afdrag · builds equity')], ['contribution', t('管理费 / Bidrag', 'Margin / Bidrag')], ['gross', t('税前月供 / Brutto', 'Gross payment / Brutto')], ['tax', t('税收抵减估计（非本金）', 'Estimated tax relief (not principal)')], ['net', t('税后负担 / Netto', 'Net cost / Netto')]] as const
  const ioWindow = s.ioYears > 0 ? windowCash(s, r, s.ioYears * 12) : null
  return <>
    <section className="panel detail-panel"><SectionTitle overline="THE NUMBERS BEHIND IT" title={t('月供里，钱去了哪里？', 'Where does the payment go?')}><span className="pill">{productNames[r.product]}</span></SectionTitle>
      <p className="section-help">{t('首月与首年平均分开显示；以下仅抵押贷款，银行贷款另列。单位 kr. / 月。', 'First month and year-1 average shown separately; mortgage only, bank loan listed below. kr. / month.')}</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={t('月供拆解', 'Payment breakdown')}><table className="breakdown"><thead><tr><th>{t('构成', 'Component')}</th><th>{t('首月', 'Month 1')}{s.paymentsPerYear === 4 && t('月均计提', ' (monthly accrual)')}</th><th>{t('首年平均', 'Year-1 average')}</th></tr></thead><tbody>
        {rows.map(([k, title]) => <tr key={k} className={k === 'net' ? 'total-row' : ''}><th>{title}</th><td>{money(r.first[k])}</td><td>{money(r.annual[k])}</td></tr>)}
        <tr><th>{t('银行贷款（税后，额外计入）', 'Bank loan (after tax, in addition)')}</th><td>{money(r.bankSchedule[0].net)}</td><td>{money(r.annualBank.net)}</td></tr>
      </tbody></table></div>
      <div className="detail-metrics">
        <span>{t('抵押名义本金', 'Mortgage nominal principal')} <b>{money(r.principal)} kr.</b></span><span>{t('净用于房款', 'Net towards the purchase')} <b>{money(r.amount)} kr.</b></span><span>{t('债券折价 / 溢价', 'Bond discount / premium')} <b>{money(r.bondLoss)} kr.</b></span><span>{t('按需银行本金', 'Bank loan principal')} <b>{money(r.bankPrincipal)} kr.</b></span><span>{t('现金价值 LTV', 'Cash-value LTV')} <b>{pct(r.ltv)}</b></span><span>{t('名义本金 / 估值', 'Nominal principal / valuation')} <b>{pct(r.nominalLtv)}</b></span><span>{t('加权 bidrag', 'Weighted bidrag')} <b>{pct(r.baseBidrag)} {t('/ 年', '/ yr')}</b></span><span>{t('IO 附加（仅 IO 期）', 'IO surcharge (IO period only)')}<b>{pct(r.ioBidrag)} {t('/ 年', '/ yr')}</b></span><span>{t('全部抵押一次性费用', 'All one-off mortgage costs')} <b>{money(r.fees)} kr.</b></span><span>{t('首付 + 现金费用', 'Down payment + cash costs')} <b>{money(r.cashUpfront)} kr.</b></span>
      </div>
      <p className="small-note">{t('LTV 与分段位置用放款时债券现金价值（名义本金 × 输入交割价格），而 bidrag 金额乘剩余名义本金。不会逐月重新降档。真实授信估价及计价时点须与银行核对。未计算 ÅOP / 提前赎回 / 再融资成本。', 'LTV and band placement use the bond cash value at payout (nominal principal × settlement price); bidrag is charged on the remaining nominal principal and bands are not re-tiered monthly. Confirm the valuation and pricing time with your bank. ÅOP, early redemption and refinancing costs are not calculated.')}</p>
    </section>
    <section className="panel"><SectionTitle title={t('每月收入的去向', 'Where monthly income goes')} /><div className="allocation" role="img" aria-label={allocation.map(x => `${x.name} ${money(x.value)} kr.`).join(lang === 'en' ? ', ' : '，')}>{allocation.map(item => <span key={item.name} style={{ width: `${total ? Math.max(0, item.value) / total * 100 : 0}%`, background: item.color }} />)}</div><div className="legend">{allocation.map(item => <div key={item.name}><i style={{ background: item.color }} /><span>{item.name}</span><b className={item.value < 0 ? 'negative' : ''}>{money(item.value)}</b></div>)}</div>{r.disposable < 0 && <p className="negative small-note">{t('现金流为负，图条只展示非负支出；负结余未伪装成正余额。', 'Cash flow is negative; the bar only shows non-negative items and does not disguise the shortfall.')}</p>}</section>
    <section className="panel"><SectionTitle overline="A LITTLE ROOM FOR CHANGE" title={t('如果利率变了呢？', 'What if rates change?')} />
      {r.product === 'fixed' ? <p className="section-help">{t('固定利率不模拟随市场利率重置。固定票息不代表 bidrag、银行贷款利率或住宅开销永远不变。', 'A fixed-rate loan does not reset with the market. A fixed coupon does not freeze bidrag, the bank rate or housing costs.')}</p> : reset >= r.schedule.length ? <p className="section-help">{t('下一次重置在本贷款到期之后，没有期内重置压力窗口。', 'The next reset is after maturity, so there is no stress window.')}</p> : <>
        <p className="section-help">{t(`从第 ${reset + 1} 月起，在剩余本金与剩余年限上重算，基准重置年利率 ${pct(s.loans[r.product].resetRate ?? s.loans[r.product].rate)}，再加指定百分点；表中为随后 12 个月平均。不改变重置前现金流，银行贷款利率保持手动假设。`, `From month ${reset + 1} the payment is recalculated on the remaining principal and term at a base reset rate of ${pct(s.loans[r.product].resetRate ?? s.loans[r.product].rate)} plus the stated points; values are the following 12-month average. Cash flow before the reset and the bank rate are unchanged.`)}</p>
        <div className="stress-grid">{[0, 1, 2, 3].map(delta => {
          const calculated = calculate(s, r.product, r.amount, delta)
          const future = calculated.ok ? windowCash(s, calculated.value, reset) : null
          return <div key={delta} className={delta === 0 ? '' : 'stress-card'} data-testid={`stress-${delta}`}><span>{delta === 0 ? t('基准重置情景', 'Base reset scenario') : t(`+${delta} 个百分点`, `+${delta} points`)}</span><strong className={future && future.cash < s.reserve ? 'negative' : ''}>{future ? money(future.cash) : '—'}</strong><small>{t('消费后结余 kr. / 月', 'cash after spending kr. / month')}</small></div>
        })}</div>
      </>}
      {ioWindow && <div className="io-callout">{t(`先息后本结束：第 ${s.ioYears * 12 + 1} 月开始摊还，剩余 ${s.years - s.ioYears} 年。期末本金 ${money(r.schedule[s.ioYears * 12 - 1].balance)} kr.；随后 12 个月抵押税后月供约 ${money(ioWindow.mortgage.net)} kr.，结余约 ${money(ioWindow.cash)} kr. / 月。`, `Interest-only ends: amortisation starts in month ${s.ioYears * 12 + 1} over the remaining ${s.years - s.ioYears} years. Principal then is ${money(r.schedule[s.ioYears * 12 - 1].balance)} kr.; the next 12 months' net mortgage payment is about ${money(ioWindow.mortgage.net)} kr., leaving about ${money(ioWindow.cash)} kr. / month.`)}</div>}
    </section>
    <section className="panel"><SectionTitle title={t('需要留意的地方', 'Points to watch')} /><ul className="warnings">{warnings.map(w => <li key={w}>{trMsg(w, lang)}</li>)}</ul></section>
    <section className="panel"><details><summary>{t('展开逐年摊还与剩余本金', 'Show yearly amortisation and remaining principal')}</summary><p className="small-note">{t('利率在每次重置后沿用所填情景，不是对未来 30 年的预测。年均月供不含银行贷款。', 'After each reset the entered scenario rate is reused; this is not a 30-year forecast. Bank loan excluded.')}</p><div className="table-scroll" tabIndex={0} role="region" aria-label={t('逐年摊还表', 'Yearly amortisation table')}><table className="breakdown"><thead><tr><th>{t('年', 'Year')}</th><th>{t('月均税前', 'Avg gross / mo')}</th><th>{t('月均税后', 'Avg net / mo')}</th><th>{t('全年还本', 'Repaid in year')}</th><th>{t('年末本金', 'Year-end principal')}</th></tr></thead><tbody>{Array.from({ length: s.years }, (_, i) => {
      const yearRows = r.schedule.slice(i * 12, i * 12 + 12)
      const a = average(yearRows)
      return <tr key={i}><th>{i + 1}</th><td>{money(a.gross)}</td><td>{money(a.net)}</td><td>{money(a.principal * 12)}</td><td>{money(yearRows[yearRows.length - 1].balance)}</td></tr>
    })}</tbody></table></div><button className="text-button" onClick={() => download(scheduleCsv(r, lang), 'cph-amortization-budget.csv', 'text/csv;charset=utf-8')}>{t('下载抵押贷款逐月计划 CSV ↓', 'Download monthly mortgage schedule CSV ↓')}</button></details></section>
  </>
}

export function Sources({ market, loading, refresh, apply }: { market: Market; loading: boolean; refresh: () => Promise<void>; apply: () => void }) {
  const { t, tx, lang } = useLang()
  return <div className="form-page"><section className="panel"><SectionTitle overline="PROVENANCE" title={t('公开数据更新状态', 'Public data status')} /><div className="alert soft">{trMsg(market.message, lang)}</div><dl className="source-dates"><div><dt>{t('最近尝试获取', 'Last attempt')}</dt><dd>{stamp(market.lastAttempt, lang)}</dd></div><div><dt>{t('最后成功获取', 'Last success')}</dt><dd>{stamp(market.lastSuccess, lang)}</dd></div><div><dt>{t('Bidrag 审阅版本', 'Reviewed bidrag version')}</dt><dd>{market.data?.bidragVersion ?? t('未配置经授权来源', 'No authorised source configured')}</dd></div></dl><div className="actions"><button className="button secondary" disabled={loading} onClick={() => void refresh()}>{loading ? t('检查中…', 'Checking…') : t('检查本站公开数据', 'Check this site\'s public data')}</button><button className="button" disabled={market.status !== 'ok' || !market.data} onClick={apply}>{t('应用已核验来源到当前方案', 'Apply verified source to this plan')}</button></div><p className="small-note">{t('按钮仅获取本站静态 JSON，不发送家庭输入。报价 3 天、预测 45 天、获取记录 30 天后标记过期；获取失败、价目表版本变更或日期异常时不自动覆盖手动输入。预设值不是实时行情。', 'The button only fetches this site\'s static JSON and sends no household data. Quotes expire after 3 days, forecasts after 45 and fetch records after 30; failures, price-list changes or odd dates never overwrite manual input. Presets are not live market data.')}</p></section>
    <section className="panel"><SectionTitle title={t('官方核验入口', 'Official sources to verify')} /><div className="source-list">
      <div><SourceLink href={sourceUrls.rates}>{t('RD 当前利率与债券价格', 'RD current rates and bond prices')}</SourceLink><p>{t('区分票息与债券交割价格；实际数字和报价时间以原网页为准，不能把获取时间当作报价时间。', 'Coupon and settlement price differ; the original page is authoritative and fetch time is not quote time.')}</p></div>
      <div><SourceLink href={sourceUrls.forecast}>{t('RD 利率预测', 'RD rate forecast')}</SourceLink><p>{t('F3 / F5 预测不是当前报价；FlexKort 当前参考也不是未来承诺。', 'F3 / F5 forecasts are not current quotes; today\'s FlexKort rate is not a future promise.')}</p></div>
      <div><SourceLink href={sourceUrls.bidrag}>{t('RD 官方价目表 PDF', 'RD official price list (PDF)')}</SourceLink><p>{t('核对自住房、新贷款、产品、付款频率和先息后本附加。生效日期、版本与个人贷款条件可能不同；不使用旧文档中统一的费率。', 'Check owner-occupied, new-loan, product, payment-frequency and interest-only surcharges. Dates, versions and personal terms vary; old flat rates are not used.')}</p></div>
      <div><SourceLink href={sourceUrls.tax}>{t('RD 税前 / 税后说明', 'RD gross / net explanation')}</SourceLink> · <SourceLink href={sourceUrls.skat}>{t('SKAT 利息抵扣指引', 'SKAT interest deduction guide')}</SourceLink><p>{t('利息和 bidrag 通常有税效，本金不是税务支出；抵减比例因个人情况而异。', 'Interest and bidrag usually carry tax relief, principal does not; the rate depends on your situation.')}</p></div>
      <div><SourceLink href={sourceUrls.bank}>{t('Danske Bank 购房能力说明', 'Danske Bank: how much can I buy for')}</SourceLink><p>{t('首付 5%、抵押 LTV 80%、负债比 3.5–4 只是参考条件，不能代替完整授信评估。所有债务及未用信贷额度都计入负债比。', '5% down payment, 80% mortgage LTV and a 3.5–4× debt factor are reference conditions, not a credit assessment. All debt and unused credit lines count.')}</p></div>
      <div><SourceLink href={sourceUrls.calculator}>{t('RD 贷款计算器', 'RD loan calculator')}</SourceLink> · <SourceLink href={sourceUrls.terms}>{t('RD 网站使用条款', 'RD terms of use')}</SourceLink><p>{t('本工具不调用需个人信息的银行接口，不绕过 CORS、登录或数据使用条款。未获授权，不自动抓取或镜像银行内容。', 'No bank APIs needing personal data are called and CORS, logins and terms are never bypassed. Bank content is not scraped or mirrored without permission.')}</p></div>
    </div></section>
    {market.data && <section className="panel"><SectionTitle title={t('已获取报价时间（不是抓取时间）', 'Quote times (not fetch times)')} />{products.map(p => <div key={p} className="saved-row"><div><strong>{productNames[p]}</strong><small>{tx(kindNames[market.data!.quotes[p].kind])} · {stamp(market.data!.quotes[p].asOf, lang)}{quoteStale(market.data!.quotes[p].kind, market.data!.quotes[p].asOf) && t(' · 已过期', ' · stale')}</small></div><SourceLink href={market.data!.quotes[p].source}>{t('原始来源', 'Original source')}</SourceLink></div>)}</section>}
    <section className="panel"><SectionTitle title={t('计算边界与口径', 'Method and limits')} /><div className="method-grid">
      <div><h3>{t('现金流', 'Cash flow')}</h3><p>{t('税后工资 + 其他经常收入 − 抵押税后月供 − 银行税后月供 − 住宅费用 − 固定开支 − 日常消费。', 'Net salary + other regular income − net mortgage − net bank loan − housing − fixed costs − living costs.')}</p></div>
      <div><h3>Rådighedsbeløb</h3><p>{t('扣掉融资、住宅和其他固定开支后的参考可支配额，尚未扣日常消费。各银行对费用的分类和最低要求不同。', 'Reference amount after financing, housing and fixed costs, before living costs. Banks classify costs and set minimums differently.')}</p></div>
      <div><h3>{t('税后收入估算', 'Net income estimate')}</h3><p>{t('税前工资 − 购股计划 − 员工养老金 − ATP，得到 AM 基数；扣 8% AM-bidrag，再减月度扣除额后按扣税比例计算 A-skat。可用一张工资单校准固定差额。这只是估算，不是工资系统或税务结论。', 'Gross − share plan − employee pension − ATP gives the AM base; 8% AM-bidrag is deducted, then A-skat applies at the withholding rate after the monthly deduction. One payslip can calibrate a fixed difference. This is an estimate, not payroll or tax advice.')}</p></div>
      <div><h3>{t('固定利率债券', 'Fixed-rate bonds')}</h3><p>{t('净放款除以交割价格得到名义本金；融资费用时同时解出费用与本金。LTV 按债券现金价值除以房产估值，名义负债比单列，不能混为一谈。', 'Nominal principal = net payout ÷ settlement price, solved together with financed fees. LTV uses bond cash value ÷ valuation; nominal ratios are shown separately.')}</p></div>
      <div><h3>{t('不承诺的部分', 'Not covered')}</h3><p>{t('不计算个税精确结果、ÅOP、利率衍生品、提前赎回、再融资费用或房价涨跌。边界情况须与银行核对。', 'No exact personal tax, ÅOP, derivatives, early redemption, refinancing costs or house-price changes. Check edge cases with your bank.')}</p></div>
    </div></section>
    <section className="panel"><SectionTitle title={t('隐私与存储', 'Privacy and storage')} /><p>{t('无注册、无分析追踪、无第三方脚本或远程字体。输入与工资单图片只在浏览器内处理；OCR 模型随本站打包，不上传任何图片。本机保存默认关闭；语言偏好单独保存。本站静态资源请求仍会由托管服务处理常规访问日志，但请求不携带财务输入。切勿将个人 JSON / CSV、工资单或私人需求文档提交到公开仓库。', 'No sign-up, analytics, third-party scripts or remote fonts. Inputs and payslip images are processed only in your browser; the OCR model ships with this site and no image is uploaded. Saving is off by default; only the language preference is stored separately. The host still keeps normal access logs for static files, but requests carry no financial data. Never commit personal JSON / CSV, payslips or private documents to a public repository.')}</p></section>
  </div>
}
