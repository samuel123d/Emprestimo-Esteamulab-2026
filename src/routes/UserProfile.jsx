import { useEffect, useState } from 'react'
import Photo from '../components/Photo.jsx'
import { saveUserProfile } from '../services/profileService.js'
import { isUserProfileComplete } from '../utils/userProfile.js'

export default function UserProfile({ profile, authUser, toast }) {
  const [name, setName] = useState(profile.name || '')
  const [phone, setPhone] = useState(profile.phone || '')
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreview, setPhotoPreview] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setName(profile.name || '')
    setPhone(profile.phone || '')
  }, [profile.id, profile.name, profile.phone])

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview('')
      return undefined
    }

    const previewUrl = URL.createObjectURL(photoFile)
    setPhotoPreview(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [photoFile])

  async function submit(event) {
    event.preventDefault()
    if (!isUserProfileComplete({ name, phone })) {
      toast('Informe seu nome completo e um número de celular válido.')
      return
    }

    setSaving(true)
    try {
      await saveUserProfile({ name, phone, photoFile })
      setPhotoFile(null)
      toast('Seus dados pessoais foram atualizados.')
    } catch (error) {
      toast(`Não foi possível atualizar o perfil: ${error.message}`)
    } finally {
      setSaving(false)
    }
  }

  const photoUrl = photoPreview || profile.photoUrl || authUser.photoURL || ''

  return (
    <main className="container pb-5 app-content user-profile-page" style={{ maxWidth: 760 }}>
      <section className="card user-profile-card">
        <div className="card-body">
          <span className="workshop-section-kicker">SUA CONTA</span>
          <h1 className="h3 mb-2">Meu perfil</h1>
          <p className="text-muted mb-4">Atualize seus dados pessoais e sua foto.</p>

          {!isUserProfileComplete(profile) && (
            <div className="alert alert-info" role="status">
              Complete seu nome e celular para manter seus dados atualizados no ESTEAMULAB.
            </div>
          )}

          <form onSubmit={submit}>
            <div className="user-profile-photo-section">
              <Photo
                src={photoUrl}
                alt={`Foto de ${name || 'perfil'}`}
                className="user-profile-photo"
                wrapperClassName="user-profile-photo-frame"
                loading="eager"
              />
              <div>
                <label className="form-label" htmlFor="profile-photo">Foto de perfil</label>
                <input
                  id="profile-photo"
                  className="form-control"
                  type="file"
                  accept="image/*"
                  onChange={event => setPhotoFile(event.target.files?.[0] || null)}
                />
                <small className="text-muted">
                  A foto da sua conta Google aparece automaticamente. Selecione uma imagem para substituí-la.
                </small>
              </div>
            </div>

            <label className="form-label mt-3" htmlFor="profile-name">Nome completo</label>
            <input
              id="profile-name"
              className="form-control mb-3"
              autoComplete="name"
              maxLength={120}
              value={name}
              onChange={event => setName(event.target.value)}
              required
            />

            <label className="form-label" htmlFor="profile-phone">Número do celular</label>
            <input
              id="profile-phone"
              className="form-control mb-3"
              type="tel"
              autoComplete="tel"
              placeholder="(00) 00000-0000"
              maxLength={30}
              value={phone}
              onChange={event => setPhone(event.target.value)}
              required
            />

            <label className="form-label" htmlFor="profile-email">E-mail</label>
            <input id="profile-email" className="form-control mb-4" type="email" value={profile.email || authUser.email || ''} readOnly />

            <button className="btn btn-dark user-profile-save" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar dados'}
            </button>
          </form>
        </div>
      </section>
    </main>
  )
}
