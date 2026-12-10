export function isUserProfileComplete(profile) {
  const name = typeof profile?.name === 'string' ? profile.name.trim() : ''
  const phone = typeof profile?.phone === 'string' ? profile.phone.replace(/\D/g, '') : ''
  return name.split(/\s+/).filter(Boolean).length >= 2 && phone.length >= 10 && phone.length <= 15
}
