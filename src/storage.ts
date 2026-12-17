import { z } from 'zod'
import { exportSchema, migrateScenario, savedSchema, scenarioSchema, type Scenario } from './model'
import { incomeSchema, type IncomeInput } from './income'

export const keys = { auto: 'cph-finance:auto:v1', saved: 'cph-finance:saved:v1', salary: 'cph-finance:salary-presets:v1' }
export function parseImport(text: string): Scenario {
  if (new TextEncoder().encode(text).length > 1_000_000) throw new Error('导入文件超过 1 MB')
  const raw: unknown = JSON.parse(text)
  const upgraded = raw && typeof raw === 'object' && (raw as { version?: unknown }).version === 1
    ? { ...raw, version: 2, scenario: migrateScenario((raw as { scenario?: unknown }).scenario) } : raw
  const result = exportSchema.safeParse(upgraded)
  if (!result.success) throw new Error('文件格式或金额无效；请使用本工具导出的 JSON')
  return result.data.scenario
}
export function readAuto(): Scenario | null {
  const text = localStorage.getItem(keys.auto)
  return text === null ? null : scenarioSchema.parse(migrateScenario(JSON.parse(text)))
}
export function readSaved(): Scenario[] {
  const text = localStorage.getItem(keys.saved)
  if (text === null) return []
  const raw: unknown = JSON.parse(text)
  return savedSchema.parse(Array.isArray(raw) ? raw.map(migrateScenario) : raw)
}

export interface SalaryPreset { name: string; income: IncomeInput }
export const salaryPresetSchema = z.array(z.object({ name: z.string().trim().min(1).max(60), income: incomeSchema }).strict()).max(20)
export function readSalaryPresets(): SalaryPreset[] {
  const text = localStorage.getItem(keys.salary)
  return text === null ? [] : salaryPresetSchema.parse(JSON.parse(text))
}
export function writeSalaryPresets(list: SalaryPreset[]) {
  localStorage.setItem(keys.salary, JSON.stringify(salaryPresetSchema.parse(list)))
}
export function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
