import type { Marketplace } from './api'

export function formatMoney(kopecks: number): string {
  const absolute = Math.abs(kopecks)
  const fractionDigits = absolute % 100 === 0 ? 0 : 2
  const amount = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: 2,
  })
    .format(absolute / 100)
    .replace(/[\u00A0\u202F]/g, ' ')
  return `${kopecks < 0 ? '−' : ''}${amount} ₽`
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
