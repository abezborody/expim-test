import { expect, test } from 'vitest'

import { formatMoney, formatSummaryMoney } from './format'

test.each([
  [99_999_999, '999 999,99 ₽'],
  [100_000_000, '1 млн ₽'],
  [-125_000_000, '−1,25 млн ₽'],
  [1_234_567_890, '12,35 млн ₽'],
  [99_999_500_000, '1 млрд ₽'],
  [124_000_000_000, '1,24 млрд ₽'],
  [Number.MAX_SAFE_INTEGER, '90,07 трлн ₽'],
] as const)('formats %i kopecks for the overview', (amount, expected) => {
  expect(formatSummaryMoney(amount)).toBe(expected)
})

test('preserves the last kopeck in the exact amount', () => {
  expect(formatMoney(Number.MAX_SAFE_INTEGER)).toBe('90 071 992 547 409,91 ₽')
  expect(formatMoney(-101)).toBe('−1,01 ₽')
})
