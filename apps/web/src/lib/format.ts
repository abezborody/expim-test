import type { Marketplace } from './api'

const integerFormat = new Intl.NumberFormat('ru-RU')

export function formatMoney(kopecks: number): string {
  const absolute = Math.abs(kopecks)
  const rubles = integerFormat.format(Math.floor(absolute / 100)).replace(/[\u00A0\u202F]/g, ' ')
  const fraction = absolute % 100
  return `${kopecks < 0 ? '−' : ''}${rubles}${fraction ? ',' + String(fraction).padStart(2, '0') : ''} ₽`
}

export function formatSummaryMoney(kopecks: number): string {
  const absolute = Math.abs(kopecks)
  if (absolute < 100_000_000) return formatMoney(kopecks)

  const units = ['млн', 'млрд', 'трлн']
  let index = 0
  let hundredths = Math.round(absolute / 1_000_000)
  while (hundredths >= 100_000 && index < units.length - 1) {
    index++
    hundredths = Math.round(absolute / (1_000_000 * 1000 ** index))
  }
  const amount = (hundredths / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
  return `${kopecks < 0 ? '−' : ''}${amount} ${units[index]} ₽`
}

export function formatQuantity(quantity: number): string {
  return `${quantity} шт.`
}

export function formatDate(date: string): string {
  const [year, month, day] = date.split('-')
  if (!year || !month || !day) return date
  return `${day}.${month}.${year}`
}

export function formatPercent(value: string | null): string {
  if (value === null) return '—'
  return `${value.replace('-', '−').replace('.', ',')}%`
}

export function formatMarketplace(marketplace: Marketplace): string {
  return marketplace === 'ozon' ? 'Ozon' : 'WB'
}

export function parseRublesToKopecks(input: string): number | null {
  const normalized = input.trim().replace(/\s+/g, '')
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(normalized)) return null
  const [whole = '', fraction = ''] = normalized.split(/[.,]/)
  const kopecks = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(kopecks) ? kopecks : null
}
