import { describe, expect, it } from 'vitest'
import { isUserProfileComplete } from './userProfile.js'

describe('isUserProfileComplete', () => {
  it('requires a full name and a valid phone number', () => {
    expect(isUserProfileComplete({ name: 'Ana Silva', phone: '(84) 99999-1234' })).toBe(true)
    expect(isUserProfileComplete({ name: 'Ana', phone: '(84) 99999-1234' })).toBe(false)
    expect(isUserProfileComplete({ name: 'Ana Silva', phone: '12345' })).toBe(false)
    expect(isUserProfileComplete({ name: 'Ana Silva' })).toBe(false)
  })
})
