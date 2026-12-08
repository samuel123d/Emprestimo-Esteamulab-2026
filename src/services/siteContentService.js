import { deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { deleteObject as deleteStorageObject, ref } from 'firebase/storage'
import { firestore, storage } from './firebase.js'
import { uploadProductPhoto } from './imageService.js'

export const DEFAULT_SITE_CONTENT = {
  heroPhotos: [],
  members: [],
  aboutTitle: 'Um lugar onde a curiosidade encontra espaço para crescer.',
  aboutText: 'Valorizamos o processo de perguntar, explorar e construir conhecimento por meio da experiência.',
  instagramUrl: 'https://www.instagram.com/esteamulab/',
  instagramText: 'Novidades e atividades no nosso perfil.',
  libraryTitle: 'Um espaço para consultar e compartilhar conhecimento.',
  libraryText: 'A biblioteca está em desenvolvimento. Em breve, reunirá referências e materiais para apoiar novas ideias.',
}

function validateSiteContent(data) {
  const content = { ...DEFAULT_SITE_CONTENT, ...data }
  if (!Array.isArray(content.heroPhotos) || !Array.isArray(content.members)) {
    throw new Error('O conteúdo do site está inválido: galerias de fotos ausentes.')
  }

  for (const field of ['aboutTitle', 'aboutText', 'instagramUrl', 'instagramText', 'libraryTitle', 'libraryText']) {
    if (typeof content[field] !== 'string') {
      throw new Error(`O conteúdo do site está inválido: o campo "${field}" precisa ser um texto.`)
    }
  }

  for (const photo of content.heroPhotos) {
    if (!photo || typeof photo.photoUrl !== 'string' || typeof photo.caption !== 'string' || typeof photo.alt !== 'string') {
      throw new Error('O conteúdo do site está inválido: há uma foto principal incompleta.')
    }
  }

  for (const member of content.members) {
    if (!member || ['id', 'name', 'course', 'role', 'photoUrl'].some(field => typeof member[field] !== 'string')) {
      throw new Error('O conteúdo do site está inválido: há um perfil de integrante incompleto.')
    }
  }

  return {
    ...content,
    heroPhotos: content.heroPhotos.filter(photo => photo.photoPath?.startsWith('sitePhotos/')),
    members: content.members.filter(member => member.photoPath?.startsWith('sitePhotos/')),
  }
}

export function subscribeToSiteContent(onChange, onError) {
  let active = true
  let revision = 0
  const unsubscribe = onSnapshot(doc(firestore, 'siteContent', 'home'), snapshot => {
    const currentRevision = ++revision
    try {
      const content = validateSiteContent(snapshot.exists() ? snapshot.data() : DEFAULT_SITE_CONTENT)
      Promise.all([content.heroPhotos, content.members].flat().map(async entry => {
        if (!entry.photoPath?.startsWith('sitePhotos/')) return entry
        const photoSnapshot = await getDoc(doc(firestore, entry.photoPath))
        if (!photoSnapshot.exists()) {
          throw new Error('Uma foto do site não foi encontrada no Firestore.')
        }
        return { ...entry, photoUrl: photoSnapshot.data().photoUrl }
      })).then(entries => {
        if (!active || currentRevision !== revision) return
        onChange({
          ...content,
          heroPhotos: entries.slice(0, content.heroPhotos.length),
          members: entries.slice(content.heroPhotos.length),
        })
      }).catch(error => {
        if (active && currentRevision === revision) onError(error)
      })
    } catch (error) {
      onError(error)
    }
  }, onError)

  return () => {
    active = false
    unsubscribe()
  }
}

export function saveSiteContent(content) {
  const omitFirestorePhotoData = entries => entries.map(entry => (
    entry.photoPath?.startsWith('sitePhotos/')
      ? { ...entry, photoUrl: '' }
      : entry
  ))

  return setDoc(doc(firestore, 'siteContent', 'home'), {
    heroPhotos: omitFirestorePhotoData(content.heroPhotos),
    members: omitFirestorePhotoData(content.members),
    aboutTitle: content.aboutTitle,
    aboutText: content.aboutText,
    instagramUrl: content.instagramUrl,
    instagramText: content.instagramText,
    libraryTitle: content.libraryTitle,
    libraryText: content.libraryText,
    updatedAt: serverTimestamp(),
  })
}

export async function uploadSitePhoto(file) {
  const imageId = crypto.randomUUID()
  const { photoUrl } = await uploadProductPhoto(file, imageId)
  const photoPath = `sitePhotos/${imageId}`
  await setDoc(doc(firestore, photoPath), { photoUrl })
  return { photoUrl, photoPath }
}

export function deleteSitePhoto(photoPath) {
  if (!photoPath) return Promise.resolve()
  if (photoPath.startsWith('sitePhotos/')) {
    return deleteDoc(doc(firestore, photoPath))
  }
  if (!storage) {
    throw new Error('Configure VITE_FIREBASE_STORAGE_BUCKET para remover fotos antigas que ainda estão no Storage.')
  }
  return deleteStorageObject(ref(storage, photoPath))
}

export { validateSiteContent }
