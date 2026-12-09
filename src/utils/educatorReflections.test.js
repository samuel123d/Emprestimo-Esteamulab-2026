import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('getPageReflectionIndex', () => {
  let savedIndex

  beforeEach(() => {
    savedIndex = null
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => savedIndex,
        setItem: (_key, value) => {
          savedIndex = value
        },
      },
    })
    vi.resetModules()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('chooses a different reflection after a page reload', async () => {
    const firstPage = await import('./educatorReflections.js')
    const firstIndex = firstPage.getPageReflectionIndex()

    vi.resetModules()
    const reloadedPage = await import('./educatorReflections.js')

    expect(reloadedPage.getPageReflectionIndex()).not.toBe(firstIndex)
  })
})
