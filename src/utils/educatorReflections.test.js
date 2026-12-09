import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('getPageReflectionIndex', () => {
  let storage

  beforeEach(() => {
    storage = new Map()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
    })
    vi.resetModules()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('keeps the existing references and includes at least twenty additional works', async () => {
    const { default: reflections } = await import('./educatorReflections.js')

    expect(reflections.length).toBeGreaterThanOrEqual(25)
    expect(reflections.some(reflection => reflection.url.includes('40532'))).toBe(true)
    expect(reflections.some(reflection => reflection.url.includes('rematec/article/view/510'))).toBe(true)
    expect(reflections.every(reflection => reflection.text && reflection.inspiration && reflection.source && reflection.url)).toBe(true)
    expect(reflections.some(reflection => reflection.award && reflection.awardUrl)).toBe(true)
  })

  it('chooses a different reflection after a page reload', async () => {
    const firstPage = await import('./educatorReflections.js')
    const firstIndex = firstPage.getPageReflectionIndex()

    vi.resetModules()
    const reloadedPage = await import('./educatorReflections.js')

    expect(reloadedPage.getPageReflectionIndex()).not.toBe(firstIndex)
  })

  it('shows every reflection once before repeating one', async () => {
    const reflectionsModule = await import('./educatorReflections.js')
    const shownIndexes = new Set([reflectionsModule.getPageReflectionIndex()])

    for (let count = 1; count < reflectionsModule.default.length; count += 1) {
      const nextIndex = reflectionsModule.getNextReflectionIndex()
      expect(shownIndexes.has(nextIndex)).toBe(false)
      shownIndexes.add(nextIndex)
    }

    expect(shownIndexes.size).toBe(reflectionsModule.default.length)
    expect(reflectionsModule.getNextReflectionIndex()).toBe(reflectionsModule.getPageReflectionIndex())
  })
})
