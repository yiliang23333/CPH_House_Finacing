import { exportSchema, savedSchema, scenarioSchema, type Scenario } from './model'

export const keys = { auto: 'cph-finance:auto:v1', saved: 'cph-finance:saved:v1' }
export function parseImport(text: string): Scenario {
  if (new TextEncoder().encode(text).length > 1_000_000) throw new Error('导入文件超过 1 MB')
  const result = exportSchema.safeParse(JSON.parse(text))
  if (!result.success) throw new Error('文件格式或金额无效；请使用本工具导出的版本 1 JSON')
  return result.data.scenario
}
export function readAuto(): Scenario | null {
  const text = localStorage.getItem(keys.auto)
  return text === null ? null : scenarioSchema.parse(JSON.parse(text))
}
export function readSaved(): Scenario[] {
  const text = localStorage.getItem(keys.saved)
  return text === null ? [] : savedSchema.parse(JSON.parse(text))
}
export function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
