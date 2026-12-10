import { describe, expect, it } from 'vitest'
import {
  findLoanOwner,
  formatLoanUsage,
  loanUsageMilliseconds,
  normalizeUserIdentity,
  rankLoanItems,
} from './loanAnalytics.js'

describe('loan usage analysis', () => {
  const now = Date.parse('2026-12-09T12:00:00Z')

  it('calculates elapsed time for open and returned loans but excludes reservations', () => {
    expect(loanUsageMilliseconds({
      status: 'emprestado',
      retirado: '2026-12-09T10:00:00Z',
    }, now)).toBe(2 * 60 * 60 * 1000)
    expect(loanUsageMilliseconds({
      status: 'devolvido',
      retirado: '2026-12-09T10:00:00Z',
      devolvidoEm: '2026-12-09T11:00:00Z',
    }, now)).toBe(60 * 60 * 1000)
    expect(loanUsageMilliseconds({
      status: 'reservado',
      inicio: '2026-12-09',
    }, now)).toBe(0)
  })

  it('ranks actual product checkouts and excludes cancelled loans', () => {
    const ranking = rankLoanItems([
      {
        status: 'devolvido',
        itemId: 'item-1',
        retirado: '2026-12-09T10:00:00Z',
        devolvidoEm: '2026-12-09T11:00:00Z',
      },
      {status: 'emprestado', itemId: 'item-1', retirado: '2026-12-09T11:00:00Z'},
      {status: 'cancelado', itemId: 'item-2'},
    ], 'product', new Map([
      ['item-1', {nome: 'Kit robótica'}],
      ['item-2', {nome: 'Arduino'}],
    ]), now)
    expect(ranking).toEqual([
      {label: 'Kit robótica', count: 2, usage: 2 * 60 * 60 * 1000},
    ])
  })

  it('normalizes names and only associates legacy loans to unique names', () => {
    expect(normalizeUserIdentity('  Ána Silva ')).toBe('ana silva')
    const user = {id: 'uid-1', name: 'Ana Silva', email: 'ana@example.com'}
    const uniqueNames = new Map([['ana silva', user]])
    expect(findLoanOwner({nome: 'Ana Silva'}, [user], uniqueNames)).toBe(user)
    expect(findLoanOwner({userId: 'uid-1'}, [user], new Map())).toBe(user)
    expect(findLoanOwner({nome: 'Ana Silva'}, [user], new Map())).toBeUndefined()
  })

  it('formats accumulated time in days and hours', () => {
    expect(formatLoanUsage(25 * 60 * 60 * 1000)).toBe('1 d 1 h')
    expect(formatLoanUsage(0)).toBe('—')
  })
})
