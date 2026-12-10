export const PRIVACY_POLICY_VERSION = '2026-12-09'

export function localConsentKey(userId) {
  return `esteamulab-privacy-consent:${userId || 'visitor'}`
}

export function parseLocalConsent(value) {
  if (typeof value !== 'string') return null
  try {
    const consent = JSON.parse(value)
    if (
      consent?.version !== PRIVACY_POLICY_VERSION
      || typeof consent.analytics !== 'boolean'
    ) return null
    return consent.analytics
  } catch {
    return null
  }
}
