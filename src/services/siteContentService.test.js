import { describe, expect, it, vi } from 'vitest'

vi.mock('./firebase.js', () => ({ firestore: {}, storage: null }))
vi.mock('./imageService.js', () => ({ uploadProductPhoto: vi.fn() }))

import { DEFAULT_SITE_CONTENT, validateSiteContent } from './siteContentService.js'

describe('site content photos', () => {
  it('only exposes photos with a Firebase sitePhotos record', () => {
    const content = validateSiteContent({
      heroPhotos: [
        { id: 'local', photoUrl: '/lab-gallery/local.png', photoPath: '', alt: 'Local', caption: 'Local' },
        { id: 'firebase', photoUrl: '', photoPath: 'sitePhotos/hero', alt: 'Firebase', caption: 'Firebase' },
      ],
      members: [
        { id: 'local-member', name: 'Local', course: 'Curso', role: 'Atuação', photoUrl: '/local.png' },
        { id: 'firebase-member', name: 'Firebase', course: 'Curso', role: 'Atuação', photoUrl: '', photoPath: 'sitePhotos/member' },
      ],
    })

    expect(DEFAULT_SITE_CONTENT.heroPhotos).toEqual([])
    expect(content.heroPhotos.map(photo => photo.id)).toEqual(['firebase'])
    expect(content.members.map(member => member.id)).toEqual(['firebase-member'])
  })
})
