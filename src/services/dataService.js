// Acesso ao Firestore: observação em tempo real e persistência das mudanças do app.
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { firestore, functions } from './firebase.js'

const requestWorkshopBookingCall = httpsCallable(functions, 'requestWorkshopBooking')
const decideWorkshopBookingCall = httpsCallable(functions, 'decideWorkshopBooking')
const updateWorkshopHoursCall = httpsCallable(functions, 'updateWorkshopHours')
const updateWorkshopOfferingsCall = httpsCallable(functions, 'updateWorkshopOfferings')
const setWorkshopDateBlockCall = httpsCallable(functions, 'setWorkshopDateBlock')

export async function requestWorkshopBooking(details) {
  const response = await requestWorkshopBookingCall(details)
  return response.data
}

export async function decideWorkshopBooking(requestId, decision) {
  const response = await decideWorkshopBookingCall({ requestId, decision })
  return response.data
}

export async function updateWorkshopHours(weekdays, saturday) {
  const response = await updateWorkshopHoursCall({ weekdays, saturday })
  return response.data
}

export async function updateWorkshopOfferings(offerings) {
  const response = await updateWorkshopOfferingsCall({ offerings })
  return response.data
}

export async function setWorkshopDateBlock(date, blocked, reason = '') {
  const response = await setWorkshopDateBlockCall({ date, blocked, reason })
  return response.data
}

// Converte uma coleção de documentos em objetos que mantêm o ID usado pela interface.
function subscribeCollection(name, onData, onError, constraints = []) {
  const source = query(collection(firestore, name), ...constraints)
  return onSnapshot(source, snapshot => {
    onData(snapshot.docs.map(item => ({ id: item.id, ...item.data() })))
  }, error => {
    onError(new Error(`Coleção "${name}": ${error.message}`, { cause: error }))
  })
}

// Mantém os produtos e empréstimos sincronizados; usuários só são listados por administradores.
export function subscribeToAppData({ uid, isAdmin, onChange, onError }) {
  const state = {
    items: [],
    loans: [],
    availability: [],
    books: [],
    bookLoans: [],
    bookAvailability: [],
    users: [],
    cfg: { diasAviso: 1, maxDias: 30 },
  }
  const ready = {
    items: false,
    loans: false,
    availability: false,
    books: false,
    bookLoans: false,
    bookAvailability: false,
    users: !isAdmin,
    cfg: false,
  }
  const publish = () => onChange({
    ...state,
    items: [...state.items],
    loans: [...state.loans],
    availability: [...state.availability],
    books: [...state.books],
    bookLoans: [...state.bookLoans],
    bookAvailability: [...state.bookAvailability],
    users: [...state.users],
    ready: {
      ...ready,
      all: Object.values(ready).every(Boolean),
    },
  })
  const stop = []

  stop.push(subscribeCollection('items', value => {
    state.items = value
    ready.items = true
    publish()
  }, onError))
  stop.push(subscribeCollection(
    'itemAvailability',
    value => {
      state.availability = value
      ready.availability = true
      publish()
    },
    onError,
  ))
  const loanFilter = isAdmin ? [] : [where('userId', '==', uid)]
  stop.push(subscribeCollection('loans', value => {
    state.loans = value
    ready.loans = true
    publish()
  }, onError, loanFilter))

  stop.push(subscribeCollection('books', value => {
    state.books = value
    ready.books = true
    publish()
  }, onError))
  stop.push(subscribeCollection('bookAvailability', value => {
    state.bookAvailability = value
    ready.bookAvailability = true
    publish()
  }, onError))
  stop.push(subscribeCollection(
    'bookLoans',
    value => {
      state.bookLoans = value
      ready.bookLoans = true
      publish()
    },
    onError,
    loanFilter,
  ))

  if (isAdmin) stop.push(subscribeCollection('users', value => {
    // Mantém os nomes de campos esperados pelas telas legadas do painel.
    state.users = value.map(user => ({ ...user, nome: user.name, contato: user.email }))
    ready.users = true
    publish()
  }, onError))

  stop.push(onSnapshot(doc(firestore, 'settings', 'app'), snapshot => {
    state.cfg = { diasAviso: 1, maxDias: 30, ...(snapshot.exists() ? snapshot.data() : {}) }
    ready.cfg = true
    publish()
  }, error => {
    onError(new Error('Documento "settings/app": ' + error.message, { cause: error }))
  }))

  // Para todas as inscrições, devolve um único cancelador.
  return () => stop.forEach(unsubscribe => unsubscribe())
}

export async function createLoanReservation({ itemId, inicio, devolucao, user }) {
  const loanRef = doc(collection(firestore, 'loans'))
  const availabilityRef = doc(firestore, 'itemAvailability', itemId)
  const itemRef = doc(firestore, 'items', itemId)
  const userRef = doc(firestore, 'users', user.id)
  const code = generateCode()
  const deliveryCode = generateCode(code)
  const loan = {
    itemId,
    userId: user.id,
    nome: user.nome,
    contato: user.contato,
    inicio,
    devolucao,
    codigo: code,
    codigoEntrega: deliveryCode,
    status: 'reservado',
    criado: new Date().toISOString().slice(0, 10),
  }

  await runTransaction(firestore, async transaction => {
    const [itemSnapshot, userSnapshot, availabilitySnapshot] = await Promise.all([
      transaction.get(itemRef),
      transaction.get(userRef),
      transaction.get(availabilityRef),
    ])
    if (!itemSnapshot.exists()) throw new Error('Este produto não existe mais.')
    if (!userSnapshot.exists() || userSnapshot.data().role !== 'user') {
      throw new Error('Seu perfil não permite criar reservas.')
    }
    assertBorrowingAllowed(userSnapshot.data(), 'productsUntil')

    const periods = availabilitySnapshot.exists()
      ? availabilitySnapshot.data().periods || []
      : []
    if (periods.some(period => inicio <= period.devolucao && devolucao >= period.inicio)) {
      const conflict = new Error('Esse período já foi reservado. Escolha outras datas.')
      conflict.code = 'reservation-conflict'
      throw conflict
    }

    transaction.set(loanRef, loan)
    transaction.set(availabilityRef, {
      periods: [...periods, {
        loanId: loanRef.id,
        inicio,
        devolucao,
        status: 'reservado',
      }],
      updatedAt: new Date().toISOString(),
    })
  })
  return { id: loanRef.id, ...loan }
}

export async function createBookLoanReservation({ bookId, inicio, devolucao, user }) {
  const [loan] = await createBookLoanReservations({ bookIds: [bookId], inicio, devolucao, user })
  return loan
}

export async function createBookLoanReservations({ bookIds, inicio, devolucao, user }) {
  const uniqueBookIds = [...new Set(bookIds)]
  if (uniqueBookIds.length === 0) throw new Error('Adicione ao menos um livro ao carrinho.')
  if (uniqueBookIds.length > 50) throw new Error('O carrinho aceita até 50 títulos por reserva.')

  const userRef = doc(firestore, 'users', user.id)
  const entries = uniqueBookIds.map(bookId => {
    const loanRef = doc(collection(firestore, 'bookLoans'))
    const bookRef = doc(firestore, 'books', bookId)
    const availabilityRef = doc(firestore, 'bookAvailability', bookId)
    const codigo = generateCode()
    return {
      bookId,
      loanRef,
      bookRef,
      availabilityRef,
      loan: {
        bookId,
        userId: user.id,
        nome: user.nome,
        contato: user.contato,
        inicio,
        devolucao,
        codigo,
        codigoEntrega: generateCode(codigo),
        status: 'reservado',
        criado: new Date().toISOString().slice(0, 10),
      },
    }
  })

  await runTransaction(firestore, async transaction => {
    const [userSnapshot, ...snapshots] = await Promise.all([
      transaction.get(userRef),
      ...entries.map(entry => transaction.get(entry.bookRef)),
      ...entries.map(entry => transaction.get(entry.availabilityRef)),
    ])
    if (!userSnapshot.exists() || userSnapshot.data().role !== 'user') {
      throw new Error('Seu perfil não permite criar reservas de livros.')
    }
    assertBorrowingAllowed(userSnapshot.data(), 'booksUntil')

    const bookSnapshots = snapshots.slice(0, entries.length)
    const availabilitySnapshots = snapshots.slice(entries.length)
    const reservations = entries.map((entry, index) => {
      const bookSnapshot = bookSnapshots[index]
      if (!bookSnapshot.exists()) throw new Error('Um dos livros do carrinho não existe mais.')
      const book = bookSnapshot.data()
      const quantity = Math.max(0, Number(book.totalCopies ?? book.quantidade) || 0)
      if (quantity < 1) {
        const unavailable = new Error(`“${book.titulo || 'Livro'}” não tem cópias cadastradas.`)
        unavailable.code = 'book-unavailable'
        unavailable.bookId = entry.bookId
        throw unavailable
      }

      const availabilitySnapshot = availabilitySnapshots[index]
      const periods = availabilitySnapshot.exists()
        ? availabilitySnapshot.data().periods || []
        : []
      const overlapping = periods.filter(period =>
        (period.status === 'reservado' || period.status === 'emprestado')
        && inicio <= period.devolucao
        && devolucao >= period.inicio,
      )
      if (overlapping.length >= quantity) {
        const conflict = new Error(`Não há cópia disponível de “${book.titulo || 'Livro'}” nesse período.`)
        conflict.code = 'reservation-conflict'
        conflict.bookId = entry.bookId
        throw conflict
      }

      return { ...entry, periods }
    })

    for (const reservation of reservations) {
      transaction.set(reservation.loanRef, reservation.loan)
      transaction.set(reservation.availabilityRef, {
        periods: [...reservation.periods, {
          loanId: reservation.loanRef.id,
          inicio,
          devolucao,
          status: 'reservado',
        }],
        updatedAt: new Date().toISOString(),
      })
    }
  })
  return entries.map(entry => ({ id: entry.loanRef.id, ...entry.loan }))
}

function assertBorrowingAllowed(profile, restrictionField) {
  if (profile.accountStatus && profile.accountStatus !== 'active') {
    throw new Error('Sua conta está desativada. Fale com a equipe do ESTEAMULAB.')
  }
  const until = profile.borrowingRestrictions?.[restrictionField]
  const endTime = typeof until?.toMillis === 'function'
    ? until.toMillis()
    : until instanceof Date
      ? until.getTime()
      : 0
  if (endTime > Date.now()) {
    throw new Error(`Novos empréstimos estão suspensos até ${new Date(endTime).toLocaleDateString('pt-BR')}.`)
  }
}

export async function importLibraryBooks({ books, loans = [], currentLoans = [], currentAvailability = [] }) {
  const operations = []
  for (const book of books) {
    const { id, ...data } = book
    operations.push(batch => batch.set(doc(firestore, 'books', id), data, { merge: true }))
  }

  const currentImportedLoans = new Map(currentLoans
    .filter(loan => loan.origem === 'planilha')
    .map(loan => [loan.id, loan]))
  const loansToImport = loans.map(loan => {
    const currentLoan = currentImportedLoans.get(loan.id)
    if (loan.status === 'emprestado' && currentLoan?.status === 'devolvido') {
      return { ...loan, status: 'devolvido', devolvidoEm: currentLoan.devolvidoEm }
    }
    return loan
  })

  const importedLoanIds = new Set(loansToImport.map(loan => loan.id))
  for (const loan of currentLoans) {
    if (loan.origem === 'planilha' && !importedLoanIds.has(loan.id)) {
      operations.push(batch => batch.delete(doc(firestore, 'bookLoans', loan.id)))
    }
  }
  for (const loan of loansToImport) {
    const { id, ...data } = loan
    operations.push(batch => batch.set(doc(firestore, 'bookLoans', id), data, { merge: true }))
  }

  const periodsByBook = new Map()
  for (const availability of currentAvailability) {
    const periods = availability.periods || []
    const retainedPeriods = periods.filter(period => !String(period.loanId || '').startsWith('sheet-loan-'))
    if (retainedPeriods.length !== periods.length) periodsByBook.set(availability.id, retainedPeriods)
  }
  for (const loan of loansToImport) {
    if (loan.status !== 'emprestado') continue
    const periods = periodsByBook.get(loan.bookId) || []
    periods.push({
      loanId: loan.id,
      inicio: loan.inicio,
      devolucao: loan.devolucao,
      status: loan.status,
    })
    periodsByBook.set(loan.bookId, periods)
  }
  for (const [bookId, periods] of periodsByBook) {
    operations.push(batch => batch.set(doc(firestore, 'bookAvailability', bookId), {
      periods,
      updatedAt: new Date().toISOString(),
    }))
  }

  for (let offset = 0; offset < operations.length; offset += 450) {
    const batch = writeBatch(firestore)
    for (const operation of operations.slice(offset, offset + 450)) operation(batch)
    await batch.commit()
  }
}

export async function saveLibraryBook(book) {
  const { id, ...data } = book
  await setDoc(doc(firestore, 'books', id), data, { merge: true })
}

export async function deleteLibraryBook(id) {
  await deleteDoc(doc(firestore, 'books', id))
}

export async function syncItemAvailability(loans, items) {
  const periodsByItem = new Map()
  for (const item of items) periodsByItem.set(item.id, [])
  for (const loan of loans) {
    if (loan.status !== 'reservado' && loan.status !== 'emprestado') continue
    const periods = periodsByItem.get(loan.itemId) || []
    periods.push({
      loanId: loan.id,
      inicio: loan.inicio || loan.retirado?.slice(0, 10) || loan.criado,
      devolucao: loan.devolucao,
      status: loan.status,
    })
    periodsByItem.set(loan.itemId, periods)
  }

  const existing = await getDocs(collection(firestore, 'itemAvailability'))
  const operations = []
  for (const [itemId, periods] of periodsByItem) {
    operations.push({type: 'set', ref: doc(firestore, 'itemAvailability', itemId), data: {
      periods: periods.sort((left, right) => left.inicio.localeCompare(right.inicio)),
      updatedAt: new Date().toISOString(),
    }})
  }
  for (const snapshot of existing.docs) {
    if (!periodsByItem.has(snapshot.id)) {
      operations.push({type: 'delete', ref: doc(firestore, 'itemAvailability', snapshot.id)})
    }
  }
  for (let offset = 0; offset < operations.length; offset += 450) {
    const batch = writeBatch(firestore)
    for (const operation of operations.slice(offset, offset + 450)) {
      if (operation.type === 'set') batch.set(operation.ref, operation.data)
      else batch.delete(operation.ref)
    }
    await batch.commit()
  }
}

function generateCode(excluded = '') {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code
  do {
    code = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
  } while (code === excluded)
  return code
}

// Persiste um produto antes de confirmar o cadastro na interface.
export async function saveProduct(item) {
  const { id, ...data } = item
  await setDoc(doc(firestore, 'items', id), data)
}

// Remove um produto diretamente para que o painel confirme a exclusao real no Firestore.
export async function deleteProduct(id) {
  await deleteDoc(doc(firestore, 'items', id))
}

// Confirma o avanço de status do empréstimo diretamente no Firestore.
export async function confirmLoanStatus(id, status, timestampField, timestamp) {
  if (status === 'emprestado') {
    const loanRef = doc(firestore, 'loans', id)
    await runTransaction(firestore, async transaction => {
      const loanSnapshot = await transaction.get(loanRef)
      if (!loanSnapshot.exists()) throw new Error('Este empréstimo não existe mais.')
      const loan = loanSnapshot.data()
      const availabilityRef = doc(firestore, 'itemAvailability', loan.itemId)
      const availabilitySnapshot = await transaction.get(availabilityRef)
      const periods = availabilitySnapshot.exists()
        ? availabilitySnapshot.data().periods || []
        : []
      if (periods.some(period => period.status === 'emprestado' && period.loanId !== id)) {
        const conflict = new Error('Este produto já está emprestado.')
        conflict.code = 'item-already-loaned'
        throw conflict
      }

      const periodIndex = periods.findIndex(period => period.loanId === id)
      const updatedPeriods = [...periods]
      const loanPeriod = {
        loanId: id,
        inicio: loan.inicio || loan.retirado?.slice(0, 10) || loan.criado,
        devolucao: loan.devolucao,
        status: 'emprestado',
      }
      if (periodIndex >= 0) updatedPeriods[periodIndex] = loanPeriod
      else updatedPeriods.push(loanPeriod)

      transaction.update(loanRef, {
        status,
        [timestampField]: timestamp,
      })
      transaction.set(availabilityRef, {
        periods: updatedPeriods,
        updatedAt: new Date().toISOString(),
      })
    })
    return
  }

  await updateDoc(doc(firestore, 'loans', id), {
    status,
    [timestampField]: timestamp,
  })
}

export async function confirmBookLoanStatus(id, status, timestampField, timestamp) {
  const loanRef = doc(firestore, 'bookLoans', id)
  await runTransaction(firestore, async transaction => {
    const loanSnapshot = await transaction.get(loanRef)
    if (!loanSnapshot.exists()) throw new Error('Este empréstimo de livro não existe mais.')
    const loan = loanSnapshot.data()
    const bookRef = doc(firestore, 'books', loan.bookId)
    const availabilityRef = doc(firestore, 'bookAvailability', loan.bookId)
    const [bookSnapshot, availabilitySnapshot] = await Promise.all([
      transaction.get(bookRef),
      transaction.get(availabilityRef),
    ])
    const periods = availabilitySnapshot.exists()
      ? availabilitySnapshot.data().periods || []
      : []

    if (status === 'emprestado') {
      const book = bookSnapshot.data()
      const quantity = Math.max(0, Number(book?.totalCopies ?? book?.quantidade) || 0)
      const overlapping = periods.filter(period =>
        period.loanId !== id
        && (period.status === 'reservado' || period.status === 'emprestado')
        && loan.inicio <= period.devolucao
        && loan.devolucao >= period.inicio,
      )
      if (!bookSnapshot.exists() || overlapping.length >= quantity) {
        const conflict = new Error('Este livro já está emprestado.')
        conflict.code = 'book-already-loaned'
        throw conflict
      }

      const periodIndex = periods.findIndex(period => period.loanId === id)
      const updatedPeriods = [...periods]
      const loanPeriod = { loanId: id, inicio: loan.inicio, devolucao: loan.devolucao, status }
      if (periodIndex >= 0) updatedPeriods[periodIndex] = loanPeriod
      else updatedPeriods.push(loanPeriod)
      transaction.set(availabilityRef, {
        periods: updatedPeriods,
        updatedAt: new Date().toISOString(),
      })
    } else {
      transaction.set(availabilityRef, {
        periods: periods.filter(period => period.loanId !== id),
        updatedAt: new Date().toISOString(),
      })
    }

    transaction.update(loanRef, { status, [timestampField]: timestamp })
  })
}

// Persiste diferenças do estado local sem substituir coleções inteiras no banco.
export async function persistDbChanges(previous, next) {
  const writes = []

  for (const key of ['items', 'loans', 'users']) {
    const before = new Map((previous[key] || []).map(item => [item.id, item]))
    const after = new Map((next[key] || []).map(item => [item.id, item]))

    for (const [id, item] of after) {
      if (JSON.stringify(before.get(id)) !== JSON.stringify(item)) {
        const { id: documentId, ...data } = item
        writes.push(setDoc(doc(firestore, key, documentId), data))
      }
    }

    for (const id of before.keys()) {
      if (!after.has(id)) writes.push(deleteDoc(doc(firestore, key, id)))
    }
  }

  if (JSON.stringify(previous.cfg) !== JSON.stringify(next.cfg)) {
    writes.push(setDoc(doc(firestore, 'settings', 'app'), next.cfg))
  }

  await Promise.all(writes)
}
