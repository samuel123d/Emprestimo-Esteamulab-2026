import { updateProfile } from 'firebase/auth'
import { doc, setDoc } from 'firebase/firestore'
import { auth, firestore } from './firebase.js'
import { uploadProductPhoto } from './imageService.js'

const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL
  || 'https://script.google.com/a/macros/imd.ufrn.br/s/AKfycbxAgWJubYz5SqsWvGMqLAFH7_08sOfvlbCVkGUvlUpegl95OebwZJexv3PspXh55yix/exec'

export async function saveUserProfile({ name, phone, photoFile }) {
  const user = auth.currentUser
  if (!user) throw new Error('Entre novamente para atualizar seu perfil.')

  let photoUrl
  if (photoFile) {
    const uploadedPhoto = await uploadProductPhoto(photoFile, user.uid)
    photoUrl = uploadedPhoto.photoUrl
  }

  const updates = {
    name: name.trim(),
    phone: phone.trim(),
  }
  if (photoUrl) updates.photoUrl = photoUrl

  await updateProfile(user, { displayName: updates.name })
  await setDoc(doc(firestore, 'users', user.uid), updates, { merge: true })
}

async function requestAppsScript(action) {
  const user = auth.currentUser
  if (!user) throw new Error('Entre novamente para solicitar o envio de e-mails.')

  const idToken = await user.getIdToken()
  await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: {'Content-Type': 'text/plain;charset=UTF-8'},
    body: JSON.stringify({action, idToken}),
  })
  return {queued: true}
}

export async function notifyUserMessages() {
  return requestAppsScript('notify-user')
}

export async function sendPendingUpdateCampaign() {
  return requestAppsScript('send-pending-campaign')
}
