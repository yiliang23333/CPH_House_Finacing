import { createContext, useContext } from 'react'

export type Lang = 'zh' | 'en'
export interface Txt { zh: string; en: string }
export const langKey = 'cph-finance:lang:v1'

export function readLang(): Lang {
  try { return localStorage.getItem(langKey) === 'en' ? 'en' : 'zh' } catch { return 'zh' }
}
export function storeLang(lang: Lang) {
  try { localStorage.setItem(langKey, lang) } catch { /* preference only */ }
}

export const LangContext = createContext<Lang>('zh')
export function useLang() {
  const lang = useContext(LangContext)
  return { lang, t: (zh: string, en: string) => lang === 'en' ? en : zh, tx: (x: Txt) => x[lang] }
}

// Engine, schema and storage messages are authored in Chinese; this table supplies the English UI text.
const exact: Record<string, string> = {
  '无效的摊还参数': 'Invalid amortisation parameters',
  '贷款超出已核验的 80% 分段范围': 'Loan exceeds the verified 80% band range',
  '需要已核验 bidrag：请在贷款参数中输入并核对价目表': 'Verified bidrag required: enter it in the loan settings and check the price list',
  '需要已核验 bidrag：请填写核验日期、来源并确认': 'Verified bidrag required: add the price-list date, source and confirm',
  'Bidrag 价目表尚未生效，请核对日期': 'The bidrag price list is not yet effective; check the date',
  '需要已核验 bidrag：缺少综合费率': 'Verified bidrag required: the flat rate is missing',
  '需要已核验 bidrag：三个 LTV 分段均须填写': 'Verified bidrag required: all three LTV bands must be filled in',
  '请核验季付的 bidrag 年费率附加值': 'Verify the annual bidrag surcharge for quarterly payments',
  '需要已核验先息后本附加费：0–60% 与 60–80%': 'Verified interest-only surcharges required: 0–60% and 60–80%',
  '没有可汇总的付款计划': 'No payment schedule to summarise',
  '贷款金额或压力测试参数无效': 'Invalid loan amount or stress-test parameter',
  '季付情景的下一次重置须设在完整季度之后（3 的倍数月）': 'With quarterly payments the next reset must fall on a full quarter (multiple of 3 months)',
  'Bidrag 无法核验': 'Bidrag cannot be verified',
  '匿名演示费率，非 RD 报价或已核验 bidrag；不可据此作购房决定。': 'Anonymous demo rates, not an RD quote or verified bidrag. Do not base a purchase decision on them.',
  '使用预测情景，不是当前可执行报价。': 'Uses a forecast scenario, not a current executable quote.',
  '使用历史数据，不是当前报价。': 'Uses historical data, not a current quote.',
  '首付低于房价 5% 的常见最低参考；此工具不判断能否获批。': 'Down payment is below the common 5% minimum reference. This tool does not judge approval.',
  '首付大于房价，请核对输入。': 'Down payment exceeds the price; check your input.',
  '首付与净贷款超过房价；超出款项未计为收入或额外可用现金。': 'Down payment plus net loan exceeds the price; the excess is not counted as income or extra cash.',
  '可动用现金不足以覆盖首付和已填一次性费用。': 'Available cash does not cover the down payment and the one-off costs entered.',
  '部分一次性费用为零：请填真实设立费、登记税费及交易费用，不能视为免费。': 'Some one-off costs are zero: enter real set-up, registration and transaction costs — they are not free.',
  '季付按季度摊还，展示月均计提值；实际每季度一次扣款。重置月份应与季度起始对齐。': 'Quarterly payments amortise per quarter; monthly accrual equivalents are shown, but money is debited once a quarter. Align resets with quarter starts.',
  '消费后现金结余低于设置的最低月度储备。': 'Cash left after spending is below your minimum monthly reserve.',
  '税前家庭收入未填写，无法计算负债比。': 'Gross household income is missing, so the debt factor cannot be calculated.',
  '先息后本年限必须小于总年限': 'Interest-only years must be shorter than the loan term',
  '来源必须是有效且不含凭据的 HTTPS 链接': 'Source must be a valid HTTPS link without credentials',
  '至少选择一种利息模式': 'Select at least one interest model',
  '导入文件超过 1 MB': 'Import file exceeds 1 MB',
  '文件超过 1 MB': 'File exceeds 1 MB',
  '文件格式或金额无效；请使用本工具导出的 JSON': 'Invalid file format or amounts; use a JSON exported by this tool',
  '最多保存 30 个方案，请先删除旧方案': 'At most 30 scenarios can be saved; delete an old one first',
  '最多保存 20 个工资预设，请先删除旧预设': 'At most 20 salary presets can be saved; delete an old one first',
  '未配置经授权的公开数据源。请在官方页面核验后手动输入；匿名演示不是官方报价。': 'No authorised public data source is configured. Verify on the official pages and enter values manually; the anonymous demo is not an official quote.',
  '公开数据获取或格式校验失败；保留既有输入，不会使用假报价。': 'Fetching or validating public data failed; your inputs are kept and no fake quote is used.',
  '来源不可用、未审阅或获取结果已过期；请手动核验': 'Source unavailable, not reviewed or expired; verify manually',
  '来源包含过期或无效报价时间，请手动核验；未覆盖您的参数': 'Source contains a stale or invalid quote time; verify manually. Your inputs were not overwritten',
  '价目表尚未生效，请手动核验': 'The price list is not yet effective; verify manually',
  '固定利率缺少债券价格': 'The fixed-rate loan is missing a bond price',
  '利率缺少报价日期；仅作为手动假设。': 'The rate has no quote date; treated as a manual assumption.',
  '利率来源日期已过期或无效；不能当作当前报价。': 'The rate source date is stale or invalid; it is not a current quote.',
  '负债比高于 4 倍参考值；这不是拒贷判断。': 'Debt factor is above the 4× reference; this is not a rejection.',
  '未配置经授权且可公开再分发的数据源。请在官方页面核验并手动输入；未执行银行页面抓取。': 'No authorised, redistributable data source is configured. Verify on the official pages and enter values manually; bank pages are not scraped.',
  '经授权来源已获取。报价时点与获取时点不同，请核对产品条件；预测不代表当前报价。': 'Authorised source fetched. Quote time differs from fetch time; check product terms. Forecasts are not current quotes.',
  '价目表版本未经人工批准，未替换已有数据。请审阅原始文件后更新批准版本。': 'The price-list version has not been approved by a person, so existing data was kept. Review the original file and update the approved version.',
  '数据获取或严格校验失败。保留最后成功快照，仅作历史参考；请手动核验。': 'Fetching or strict validation failed. The last successful snapshot is kept for historical reference only; verify manually.',
  '仅支持 PNG、JPEG 或 WebP 图片': 'Only PNG, JPEG or WebP images are supported',
  '图片超过 15 MB': 'Image exceeds 15 MB',
}
const patterns: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^存在 (\d+) kr\. 未融资购房缺口.*$/, m => `There is an unfinanced gap of ${m[1]} kr.: enable the bank loan, raise the down payment or adjust the net loan.`],
  [/^LTV ([\d.]+)% 超过自住房 80% 上限.*$/, m => `LTV ${m[1]}% exceeds the 80% owner-occupied limit; reduce the net loan or raise the down payment. Financed fees also use the limit.`],
]
// Messages built at runtime from bilingual Txt values (e.g. income validation) register their English text here.
const runtime = new Map<string, string>()
export function registerMsg(text: Txt): string { runtime.set(text.zh, text.en); return text.zh }
export function trMsg(message: string, lang: Lang): string {
  if (lang === 'zh') return message
  if (exact[message]) return exact[message]
  const known = runtime.get(message)
  if (known) return known
  for (const [re, fn] of patterns) { const m = message.match(re); if (m) return fn(m) }
  return message
}
