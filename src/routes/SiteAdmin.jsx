import { useEffect, useRef, useState } from 'react'
import { deleteSitePhoto, uploadSitePhoto } from '../services/siteContentService.js'
import Photo from '../components/Photo.jsx'
import AdminUserManagement from '../components/AdminUserManagement.jsx'

function createId() {
  return crypto.randomUUID()
}

function storedPhotoPaths(content) {
  return [...content.heroPhotos, ...content.members]
    .map(entry => entry.photoPath)
    .filter(Boolean)
}

function PhotoEditor({ photo, label, uploading, onUpload }) {
  const inputId = `site-photo-${photo.id}`

  return (
    <div className="site-photo-editor">
      <Photo
        className="site-photo-preview-image"
        wrapperClassName="site-photo-preview"
        src={photo.photoUrl}
        alt={photo.alt || label}
      />
      <label className="btn btn-outline-secondary btn-sm" htmlFor={inputId}>
        {uploading ? 'Enviando foto...' : 'Escolher foto'}
      </label>
      <input
        id={inputId}
        className="visually-hidden"
        type="file"
        accept="image/*"
        capture="environment"
        disabled={uploading}
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onUpload(file)
        }}
      />
      <small className="text-muted">A foto é otimizada antes do envio.</small>
    </div>
  )
}

export default function SiteAdmin({ content, issue, onSave, toast, db }) {
  const [draft, setDraft] = useState(() => structuredClone(content))
  const [uploadingId, setUploadingId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const uploadedPaths = useRef(new Set())

  useEffect(() => {
    setDraft(structuredClone(content))
  }, [content])

  function updateField(field, value) {
    setDraft(current => ({ ...current, [field]: value }))
  }

  function updateEntry(field, id, key, value) {
    setDraft(current => ({
      ...current,
      [field]: current[field].map(entry => entry.id === id ? { ...entry, [key]: value } : entry),
    }))
  }

  async function uploadPhoto(field, id, file) {
    setUploadingId(id)
    setError('')
    try {
      const photo = await uploadSitePhoto(file)
      uploadedPaths.current.add(photo.photoPath)
      updateEntry(field, id, 'photoUrl', photo.photoUrl)
      updateEntry(field, id, 'photoPath', photo.photoPath)
      toast('Foto enviada. Salve as alterações para publicar.')
    } catch (uploadError) {
      setError(`Não foi possível enviar a foto: ${uploadError.message}`)
    } finally {
      setUploadingId('')
    }
  }

  function validateDraft() {
    if (!draft.heroPhotos.length || draft.heroPhotos.some(photo => !photo.photoUrl || !photo.caption.trim() || !photo.alt.trim())) {
      return 'Adicione ao menos uma foto principal e preencha sua legenda e descrição.'
    }
    if (draft.members.some(member => !member.name.trim() || !member.course.trim() || !member.role.trim() || !member.photoUrl)) {
      return 'Complete nome, curso, atuação e foto de todos os integrantes.'
    }
    if (['aboutTitle', 'aboutText', 'instagramText', 'libraryTitle', 'libraryText'].some(field => !draft[field].trim())) {
      return 'Preencha todos os textos institucionais antes de salvar.'
    }

    try {
      const instagramUrl = new URL(draft.instagramUrl)
      if (!['http:', 'https:'].includes(instagramUrl.protocol)) return 'Informe um endereço válido para o Instagram.'
    } catch {
      return 'Informe um endereço válido para o Instagram.'
    }
    return ''
  }

  async function save() {
    const validationError = validateDraft()
    if (validationError) {
      setError(validationError)
      return
    }

    setSaving(true)
    setError('')
    try {
      await onSave(draft)
      const savedPaths = new Set(storedPhotoPaths(draft))
      const pathsToDelete = new Set([...storedPhotoPaths(content), ...uploadedPaths.current])
      for (const path of savedPaths) pathsToDelete.delete(path)

      const deleted = await Promise.allSettled([...pathsToDelete].map(deleteSitePhoto))
      uploadedPaths.current.clear()
      const failedDeletes = deleted.filter(result => result.status === 'rejected')
      if (failedDeletes.length) {
        setError(`Conteúdo salvo, mas não foi possível remover ${failedDeletes.length} foto(s) substituída(s).`)
      } else {
        toast('Conteúdo do site salvo.')
      }
    } catch (saveError) {
      setError(`Não foi possível salvar as alterações: ${saveError.message}`)
    } finally {
      setSaving(false)
    }
  }

  function addHeroPhoto() {
    setDraft(current => ({
      ...current,
      heroPhotos: [...current.heroPhotos, { id: createId(), photoUrl: '', photoPath: '', alt: '', caption: '' }],
    }))
  }

  function addMember() {
    setDraft(current => ({
      ...current,
      members: [...current.members, { id: createId(), name: '', course: '', role: '', photoUrl: '', photoPath: '' }],
    }))
  }

  return (
    <main className="container site-admin-page pb-5">
      <header className="site-admin-heading">
        <span className="home-eyebrow">ÁREA ADMINISTRATIVA</span>
        <h1>Gerenciar conteúdo do site</h1>
        <p>Edite as fotos, a equipe e os textos exibidos nas páginas públicas do ESTEAMULAB.</p>
      </header>

      {issue && (
        <div className="alert alert-warning" role="alert">
          Não foi possível sincronizar o conteúdo do site: {issue.message}
          <br />
          Publique as regras atualizadas com <code>firebase deploy --only firestore:rules --project emprestimo-2026</code>.
        </div>
      )}

      <div className="site-admin-savebar">
        <div className="site-admin-feedback" aria-live="polite">
          {error && <div className="alert alert-danger mb-0" role="alert">{error}</div>}
          {saving && <span>Salvando alterações do site...</span>}
        </div>
        <button className="btn btn-dark site-admin-save" type="button" onClick={save} disabled={saving || Boolean(uploadingId)}>
          {saving ? 'Salvando...' : 'Salvar alterações do site'}
        </button>
      </div>

      <AdminUserManagement
        users={db.users}
        loans={db.loans}
        bookLoans={db.bookLoans}
        items={db.items}
        books={db.books}
        toast={toast}
      />

      <section className="site-admin-section" aria-labelledby="admin-gallery-title">
        <div className="site-admin-section-heading">
          <div>
            <h2 id="admin-gallery-title">Carrossel principal</h2>
            <p>Fotos que aparecem no início da página. Arraste para reordenar não está disponível; a sequência segue esta lista.</p>
          </div>
          <button className="btn btn-outline-primary btn-sm" type="button" onClick={addHeroPhoto}>Adicionar foto</button>
        </div>
        <div className="site-admin-grid">
          {draft.heroPhotos.map((photo, index) => (
            <article className="site-admin-card" key={photo.id}>
              <div className="site-admin-card-heading">
                <h3>Foto {index + 1}</h3>
                <button className="btn btn-outline-danger btn-sm" type="button" onClick={() => updateField('heroPhotos', draft.heroPhotos.filter(item => item.id !== photo.id))}>
                  Remover
                </button>
              </div>
              <PhotoEditor
                photo={photo}
                label={`Foto ${index + 1} do carrossel`}
                uploading={uploadingId === photo.id}
                onUpload={file => uploadPhoto('heroPhotos', photo.id, file)}
              />
              <label className="form-label" htmlFor={`slide-caption-${photo.id}`}>Legenda</label>
              <input id={`slide-caption-${photo.id}`} className="form-control mb-2" value={photo.caption} onChange={event => updateEntry('heroPhotos', photo.id, 'caption', event.target.value)} />
              <label className="form-label" htmlFor={`slide-alt-${photo.id}`}>Descrição da foto</label>
              <input id={`slide-alt-${photo.id}`} className="form-control" value={photo.alt} onChange={event => updateEntry('heroPhotos', photo.id, 'alt', event.target.value)} />
            </article>
          ))}
        </div>
      </section>

      <section className="site-admin-section" aria-labelledby="admin-team-title">
        <div className="site-admin-section-heading">
          <div>
            <h2 id="admin-team-title">Integrantes da equipe</h2>
            <p>Preencha nome, curso, atuação e escolha uma foto para cada integrante antes de salvar.</p>
          </div>
          <button className="btn btn-outline-primary btn-sm" type="button" onClick={addMember}>Adicionar integrante</button>
        </div>
        {draft.members.length ? (
          <div className="site-admin-grid">
            {draft.members.map((member, index) => (
              <article className="site-admin-card" key={member.id}>
                <div className="site-admin-card-heading">
                  <h3>Integrante {index + 1}</h3>
                  <button className="btn btn-outline-danger btn-sm" type="button" onClick={() => updateField('members', draft.members.filter(item => item.id !== member.id))}>
                    Remover
                  </button>
                </div>
                <PhotoEditor
                  photo={member}
                  label={`Foto do integrante ${index + 1}`}
                  uploading={uploadingId === member.id}
                  onUpload={file => uploadPhoto('members', member.id, file)}
                />
                <label className="form-label" htmlFor={`member-name-${member.id}`}>Nome</label>
                <input id={`member-name-${member.id}`} className="form-control mb-2" value={member.name} onChange={event => updateEntry('members', member.id, 'name', event.target.value)} />
                <label className="form-label" htmlFor={`member-course-${member.id}`}>Curso</label>
                <input id={`member-course-${member.id}`} className="form-control mb-2" value={member.course} onChange={event => updateEntry('members', member.id, 'course', event.target.value)} />
                <label className="form-label" htmlFor={`member-role-${member.id}`}>Atuação no ESTEAMULAB</label>
                <input id={`member-role-${member.id}`} className="form-control" value={member.role} onChange={event => updateEntry('members', member.id, 'role', event.target.value)} />
              </article>
            ))}
          </div>
        ) : <p className="site-admin-empty">Ainda não há integrantes cadastrados.</p>}
      </section>

      <section className="site-admin-section" aria-labelledby="admin-copy-title">
        <div className="site-admin-section-heading">
          <div>
            <h2 id="admin-copy-title">Textos e links</h2>
            <p>Essas informações aparecem nas seções Sobre, Instagram e Biblioteca.</p>
          </div>
        </div>
        <div className="site-admin-card site-admin-copy-card">
          <label className="form-label" htmlFor="site-about-title">Título da seção Sobre</label>
          <input id="site-about-title" className="form-control mb-2" value={draft.aboutTitle} onChange={event => updateField('aboutTitle', event.target.value)} />
          <label className="form-label" htmlFor="site-about-text">Texto da seção Sobre</label>
          <textarea id="site-about-text" className="form-control mb-3" rows="3" value={draft.aboutText} onChange={event => updateField('aboutText', event.target.value)} />

          <label className="form-label" htmlFor="site-instagram-url">Link do Instagram</label>
          <input id="site-instagram-url" className="form-control mb-2" type="url" value={draft.instagramUrl} onChange={event => updateField('instagramUrl', event.target.value)} />
          <label className="form-label" htmlFor="site-instagram-text">Texto do Instagram</label>
          <input id="site-instagram-text" className="form-control mb-3" value={draft.instagramText} onChange={event => updateField('instagramText', event.target.value)} />

          <label className="form-label" htmlFor="site-library-title">Título da Biblioteca</label>
          <input id="site-library-title" className="form-control mb-2" value={draft.libraryTitle} onChange={event => updateField('libraryTitle', event.target.value)} />
          <label className="form-label" htmlFor="site-library-text">Texto da Biblioteca</label>
          <textarea id="site-library-text" className="form-control" rows="3" value={draft.libraryText} onChange={event => updateField('libraryText', event.target.value)} />
        </div>
      </section>

    </main>
  )
}
