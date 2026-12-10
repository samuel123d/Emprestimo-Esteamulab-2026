import { describe, expect, it } from 'vitest'
import {
  localConsentKey,
  parseLocalConsent,
  PRIVACY_POLICY_VERSION,
} from './privacyConsent.js'

describe('privacy consent', () => {
  it('keeps preferences separate for signed-in accounts and visitors', () => {
    expect(localConsentKey('user-123')).not.toBe(localConsentKey('user-456'))
    expect(localConsentKey('')).toContain('visitor')
  })

  it('reads only a current, explicit analytics choice', () => {
    expect(parseLocalConsent(JSON.stringify({
      version: PRIVACY_POLICY_VERSION,
      analytics: true,
    }))).toBe(true)
    expect(parseLocalConsent(JSON.stringify({
      version: PRIVACY_POLICY_VERSION,
      analytics: false,
    }))).toBe(false)
    expect(parseLocalConsent(JSON.stringify({version: 'older', analytics: true}))).toBeNull()
    expect(parseLocalConsent('invalid')).toBeNull()
    expect(parseLocalConsent(null)).toBeNull()
  })
})
