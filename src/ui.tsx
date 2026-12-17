import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { useLang, type Lang, type Txt } from './i18n'

export const money = (n: number) => Number.isFinite(n) ? new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 }).format(Math.round(n)) : '—'
export const money2 = (n: number) => Number.isFinite(n) ? new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round(n * 100) / 100) : '—'
export const pct = (n: number) => Number.isFinite(n) ? new Intl.NumberFormat('da-DK', { maximumFractionDigits: 3 }).format(n) + '%' : '—'
export const stamp = (s: string | null, lang: Lang) => s
  ? new Date(s).toLocaleString(lang === 'en' ? 'en-GB' : 'zh-CN', { timeZone: 'Europe/Copenhagen', hour12: false })
  : lang === 'en' ? 'No record yet' : '尚无记录'
export const kindNames: Record<string, Txt> = {
  demo: { zh: '匿名假设 · 非报价', en: 'Anonymous assumption · not a quote' },
  manual: { zh: '手动假设', en: 'Manual assumption' },
  published: { zh: '来源公布值 · 非承诺', en: 'Published by source · not binding' },
  forecast: { zh: '预测情景 · 非当前报价', en: 'Forecast scenario · not a current quote' },
  historical: { zh: '历史值 · 非当前报价', en: 'Historical value · not a current quote' },
}
export const invalidContext = createContext<(id: string, value: boolean) => void>(() => undefined)

export function Icon({ name = 'home' }: { name?: string }) {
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
    back: <><path d="M20 12H4m6-6-6 6 6 6" /></>,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>,
  }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.home}</svg>
}

export function Field({ label, value, onChange, min = 0, max = 1e9, step = 'any', unit = 'kr.', hint, onClear, name }: {
  label: string; value: number | null; onChange: (n: number) => void;
  min?: number; max?: number; step?: string; unit?: string; hint?: string; onClear?: () => void; name?: string
}) {
  const id = useId()
  const { t } = useLang()
  const markInvalid = useContext(invalidContext)
  const [draft, setDraft] = useState(value === null ? '' : String(value))
  const [bad, setBad] = useState(false)
  // Values loaded from files, OCR or older versions are checked too, not only typed values.
  useEffect(() => {
    const out = value !== null && (!Number.isFinite(value) || value < min || value > max)
    setDraft(value === null ? '' : String(value)); setBad(out); markInvalid(id, out)
  }, [value, id, markInvalid, min, max])
  useEffect(() => () => markInvalid(id, false), [id, markInvalid])
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className={`input-shell ${bad ? 'invalid' : ''}`}>
      <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={draft} data-field={name}
        aria-invalid={bad} aria-describedby={hint || bad ? `${id}-hint` : undefined}
        onChange={e => {
          const text = e.target.value
          setDraft(text)
          // A Danish comma ("1234,56") makes the browser report an empty value with badInput; never treat it as "cleared".
          const malformed = e.target.validity.badInput
          const invalid = malformed || (text === '' ? !onClear : !e.target.validity.valid || !Number.isFinite(Number(text)))
          setBad(invalid)
          markInvalid(id, invalid)
          if (!invalid) {
            if (text === '') onClear?.()
            else onChange(Number(text))
          }
        }} />
      {unit && <span>{unit}</span>}
    </div>
    {(hint || bad) && <small id={`${id}-hint`} className={bad ? 'negative' : ''}>{bad ? t(`请输入 ${min}–${max} 范围内的有效数字（小数用点，如 1234.56）`, `Enter a valid number between ${min} and ${max} (use a dot for decimals, e.g. 1234.56)`) : hint}</small>}
  </div>
}

export function Check({ children, checked, onChange }: { children: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /><span>{children}</span></label>
}
export function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={e => onChange(e.target.value)}>{children}</select></div>
}
export function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<span aria-hidden="true"> ↗</span></a>
}
export function SectionTitle({ overline, title, children }: { overline?: string; title: string; children?: ReactNode }) {
  return <div className="section-title"><div>{overline && <span className="overline">{overline}</span>}<h2>{title}</h2></div>{children}</div>
}
