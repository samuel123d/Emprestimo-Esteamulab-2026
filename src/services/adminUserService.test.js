import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  addDoc: vi.fn(),
  collection: vi.fn(() => ({collection: 'userNotifications'})),
  doc: vi.fn((...parts) => ({parts})),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => 'server-time'),
  Timestamp: {
    fromMillis: vi.fn(milliseconds => ({
      milliseconds,
      toMillis: () => milliseconds,
    })),
  },
  httpsCallable: vi.fn(() => vi.fn()),
  firestore: {},
  functions: {},
}))

vi.mock('firebase/firestore', () => ({
  addDoc: mocks.addDoc,
  collection: mocks.collection,
  doc: mocks.doc,
  runTransaction: mocks.runTransaction,
  serverTimestamp: mocks.serverTimestamp,
  Timestamp: mocks.Timestamp,
}))

vi.mock('firebase/functions', () => ({
  httpsCallable: mocks.httpsCallable,
}))

vi.mock('./firebase.js', () => ({
  firestore: mocks.firestore,
  functions: mocks.functions,
}))

import { sendUserNotification } from './adminUserService.js'

describe('admin user moderation', () => {
  let profile
  let transaction

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-01-01T12:00:00Z'))
    profile = {role: 'user', moderationWarningCount: 2}
    transaction = {
      get: vi.fn(async () => ({
        exists: () => true,
        data: () => profile,
      })),
      update: vi.fn(),
      set: vi.fn(),
    }
    mocks.runTransaction.mockImplementation(async (_database, callback) => callback(transaction))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends free-text messages to the recipient notification inbox', async () => {
    await sendUserNotification({
      userId: 'user-1',
      action: 'message',
      message: 'A biblioteca estará fechada amanhã.',
    })

    expect(mocks.addDoc).toHaveBeenCalledWith(
      {collection: 'userNotifications'},
      expect.objectContaining({
        userId: 'user-1',
        type: 'moderation',
        title: 'Mensagem do administrador',
        message: 'A biblioteca estará fechada amanhã.',
        read: false,
      }),
    )
  })

  it('suspends the selected loan category on the third warning', async () => {
    await sendUserNotification({
      userId: 'user-1',
      action: 'warn',
      message: 'Atenção ao prazo do empréstimo.',
      scope: 'books',
      durationDays: 14,
    })

    const update = transaction.update.mock.calls[0][1]
    expect(update.moderationWarningCount).toBe(3)
    expect(update.borrowingRestrictions.booksUntil.toMillis())
      .toBe(Date.now() + 14 * 86400000)
    expect(update.borrowingRestrictions.productsUntil).toBeUndefined()
    expect(transaction.set).toHaveBeenCalledTimes(2)
    expect(transaction.set.mock.calls[1][1].title)
      .toBe('Suspensão temporária de empréstimos')
  })

  it('does not suspend again before the next group of three warnings', async () => {
    profile.moderationWarningCount = 3

    await sendUserNotification({
      userId: 'user-1',
      action: 'warn',
      message: 'Atenção ao prazo do empréstimo.',
      scope: 'both',
      durationDays: 7,
    })

    expect(transaction.update.mock.calls[0][1]).toEqual({moderationWarningCount: 4})
    expect(transaction.set).toHaveBeenCalledTimes(1)
  })

  it('applies a manual suspension for the selected category and duration', async () => {
    await sendUserNotification({
      userId: 'user-1',
      action: 'block',
      scope: 'products',
      durationDays: 10,
    })

    const update = transaction.update.mock.calls[0][1]
    expect(update.borrowingRestrictions.productsUntil.toMillis())
      .toBe(Date.now() + 10 * 86400000)
    expect(update.borrowingRestrictions.booksUntil).toBeUndefined()
    expect(transaction.set.mock.calls[0][1]).toEqual(expect.objectContaining({
      userId: 'user-1',
      title: 'Suspensão temporária de empréstimos',
      read: false,
    }))
  })

  it('unbans only the selected category and preserves other restrictions', async () => {
    profile.borrowingRestrictions = {
      booksUntil: {toMillis: () => Date.now() + 86400000},
      productsUntil: {toMillis: () => Date.now() + 2 * 86400000},
    }

    await sendUserNotification({
      userId: 'user-1',
      action: 'unblock',
      scope: 'books',
    })

    expect(transaction.update.mock.calls[0][1].borrowingRestrictions)
      .toEqual({productsUntil: profile.borrowingRestrictions.productsUntil})
    expect(transaction.set.mock.calls[0][1].title).toBe('Suspensão removida')
  })
})
