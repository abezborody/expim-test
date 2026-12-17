import { parseJournalMetric } from './journal-view'

export function legacyHashTarget(hash: string): string | null {
  if (!hash.startsWith('#')) return null
  const raw = hash.slice(1)
  if (raw === 'overview') return '/'
  if (raw === 'inventory') return '/inventory'
  if (raw === 'report') return '/report'
  if (raw === 'journal' || raw.startsWith('journal?')) {
    const query = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : ''
    const metric = parseJournalMetric(new URLSearchParams(query).get('metric'))
    return metric ? `/journal?metric=${metric}` : '/journal'
  }
  return null
}

export function migrateLegacyHash() {
  if (typeof window === 'undefined') return
  if (window.location.pathname !== '/' && window.location.pathname !== '') return
  const target = legacyHashTarget(window.location.hash)
  if (!target) return
  window.history.replaceState(null, '', target)
}
