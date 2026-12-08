import { menu } from './data/menu'
import type { Quantities } from './types'

export const assetUrl = (path: string) => encodeURI(`${import.meta.env.BASE_URL}${path}`)

export const deadline = new Date('2026-12-10T14:00:00Z')

export function total(quantities: Quantities) {
  return Object.values(quantities).reduce((sum, quantity) => sum + quantity, 0)
}

export function ukrainianDumplingWord(quantity: number) {
  const lastTwo = quantity % 100
  const last = quantity % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 'вареників'
  if (last === 1) return 'вареник'
  if (last >= 2 && last <= 4) return 'вареники'
  return 'вареників'
}

export function menuTotal(quantities: Quantities, id: string) {
  return Math.max(0, quantities[id] ?? 0)
}

export function downloadCsv(quantities: Quantities) {
  const rows = [['Начинка', 'Кількість, шт.'], ...menu.map((item) => [item.name, String(menuTotal(quantities, item.id))])]
  const csv = `\uFEFF${rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\r\n')}`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'fuse-cafe-spilnyi-stil.csv'
  link.click()
  URL.revokeObjectURL(url)
}
