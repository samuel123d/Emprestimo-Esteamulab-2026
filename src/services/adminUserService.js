import {
  addDoc,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { firestore, functions } from './firebase.js'

const manageUserAccountCall = httpsCallable(functions, 'manageUserAccount')
const updateOverduePolicyCall = httpsCallable(functions, 'updateOverduePolicy')
const WARNING_BAN_INTERVAL = 3
const RESTRICTION_FIELDS = {
  products: ['productsUntil'],
  books: ['booksUntil'],
  both: ['productsUntil', 'booksUntil'],
}

export async function manageUserAccount(details) {
  const response = await manageUserAccountCall(details)
  return response.data
}

export async function sendUserNotification({
  userId,
  action,
  message = '',
  scope = 'both',
  durationDays = 7,
}) {
  if (!['message', 'warn', 'block', 'unblock'].includes(action)) {
    throw new Error('Tipo de notificação inválido.')
  }

  if (action === 'message' || action === 'warn') {
    const cleanMessage = message.trim()
    if (cleanMessage.length < 2 || cleanMessage.length > 1000) {
      throw new Error('A mensagem precisa ter entre 2 e 1000 caracteres.')
    }

    if (action === 'message') {
      await addDoc(collection(firestore, 'userNotifications'), {
        userId,
        type: 'moderation',
        title: 'Mensagem do administrador',
        message: cleanMessage,
        read: false,
        createdAt: serverTimestamp(),
      })
      return
    }

    validateRestriction(scope, durationDays)
    await registerWarning({userId, message: cleanMessage, scope, durationDays})
    return
  }

  if (action === 'block') validateRestriction(scope, durationDays)
  if (action === 'unblock' && !RESTRICTION_FIELDS[scope]) {
    throw new Error('Selecione um tipo de empréstimo válido.')
  }
  await updateBorrowingRestriction({userId, action, scope, durationDays})
}

export async function updateOverduePolicy(policy) {
  const response = await updateOverduePolicyCall(policy)
  return response.data
}

function validateRestriction(scope, durationDays) {
  if (!RESTRICTION_FIELDS[scope]) {
    throw new Error('Selecione um tipo de empréstimo válido.')
  }
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) {
    throw new Error('A duração precisa ser de 1 a 365 dias.')
  }
}

function getRestrictionsWithDuration(currentRestrictions, scope, durationDays) {
  const restrictions = {...(currentRestrictions || {})}
  const untilMillis = Date.now() + durationDays * 86400000
  for (const field of RESTRICTION_FIELDS[scope]) {
    const currentUntil = restrictions[field]
    const currentMillis = typeof currentUntil?.toMillis === 'function'
      ? currentUntil.toMillis()
      : currentUntil instanceof Date
        ? currentUntil.getTime()
        : 0
    restrictions[field] = Timestamp.fromMillis(Math.max(untilMillis, currentMillis))
  }
  return restrictions
}

async function registerWarning({userId, message, scope, durationDays}) {
  const userRef = doc(firestore, 'users', userId)
  const warningRef = doc(collection(firestore, 'userNotifications'))
  const suspensionRef = doc(collection(firestore, 'userNotifications'))

  await runTransaction(firestore, async transaction => {
    const userSnapshot = await transaction.get(userRef)
    if (!userSnapshot.exists() || userSnapshot.data().role !== 'user') {
      throw new Error('Usuário não encontrado ou não elegível para advertência.')
    }

    const user = userSnapshot.data()
    const previousCount = Number.isInteger(user.moderationWarningCount)
      ? user.moderationWarningCount
      : 0
    const warningCount = previousCount + 1
    const automaticSuspension = warningCount % WARNING_BAN_INTERVAL === 0

    const update = {moderationWarningCount: warningCount}
    if (automaticSuspension) {
      update.borrowingRestrictions = getRestrictionsWithDuration(
        user.borrowingRestrictions,
        scope,
        durationDays,
      )
    }
    transaction.update(userRef, update)
    transaction.set(warningRef, {
      userId,
      type: 'moderation',
      title: 'Advertência do ESTEAMULAB',
      message,
      read: false,
      createdAt: serverTimestamp(),
    })

    if (automaticSuspension) {
      const restrictionLabel = scope === 'both'
        ? 'produtos e livros'
        : scope === 'books' ? 'livros' : 'empréstimos de produtos'
      transaction.set(suspensionRef, {
        userId,
        type: 'moderation',
        title: 'Suspensão temporária de empréstimos',
        message: `Após ${warningCount} advertências, novos empréstimos de ${restrictionLabel} foram suspensos por ${durationDays} dia(s).`,
        read: false,
        createdAt: serverTimestamp(),
      })
    }
  })
}

async function updateBorrowingRestriction({userId, action, scope, durationDays}) {
  const userRef = doc(firestore, 'users', userId)
  const notificationRef = doc(collection(firestore, 'userNotifications'))

  await runTransaction(firestore, async transaction => {
    const userSnapshot = await transaction.get(userRef)
    if (!userSnapshot.exists() || userSnapshot.data().role !== 'user') {
      throw new Error('Usuário não encontrado ou não elegível para esta ação.')
    }

    const user = userSnapshot.data()
    let restrictions
    let title
    let message

    if (action === 'block') {
      restrictions = getRestrictionsWithDuration(
        user.borrowingRestrictions,
        scope,
        durationDays,
      )
      title = 'Suspensão temporária de empréstimos'
      message = `Novos empréstimos de ${scope === 'both'
        ? 'produtos e livros'
        : scope === 'books' ? 'livros' : 'empréstimos de produtos'} foram suspensos por ${durationDays} dia(s).`
    } else {
      restrictions = {...(user.borrowingRestrictions || {})}
      for (const field of RESTRICTION_FIELDS[scope]) delete restrictions[field]
      title = 'Suspensão removida'
      message = `A suspensão de ${scope === 'both'
        ? 'produtos e livros'
        : scope === 'books' ? 'livros' : 'empréstimos de produtos'} foi removida pelo administrador.`
    }

    transaction.update(userRef, {borrowingRestrictions: restrictions})
    transaction.set(notificationRef, {
      userId,
      type: 'moderation',
      title,
      message,
      read: false,
      createdAt: serverTimestamp(),
    })
  })
}
