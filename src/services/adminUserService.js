import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { firestore, functions } from './firebase.js'

const manageUserAccountCall = httpsCallable(functions, 'manageUserAccount')
const updateOverduePolicyCall = httpsCallable(functions, 'updateOverduePolicy')

export async function manageUserAccount(details) {
  const response = await manageUserAccountCall(details)
  return response.data
}

export async function sendUserNotification({ userId, action, message }) {
  if (!['message', 'warn'].includes(action)) {
    throw new Error('Tipo de notificação inválido.')
  }
  const cleanMessage = message.trim()
  if (cleanMessage.length < 2 || cleanMessage.length > 1000) {
    throw new Error('A mensagem precisa ter entre 2 e 1000 caracteres.')
  }

  await addDoc(collection(firestore, 'userNotifications'), {
    userId,
    type: 'moderation',
    title: action === 'warn' ? 'Advertência do ESTEAMULAB' : 'Mensagem do administrador',
    message: cleanMessage,
    read: false,
    createdAt: serverTimestamp(),
  })
}

export async function updateOverduePolicy(policy) {
  const response = await updateOverduePolicyCall(policy)
  return response.data
}
