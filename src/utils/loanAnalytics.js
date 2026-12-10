function asDate(value) {
  if (!value) return null
  if (typeof value.toDate === 'function') return value.toDate()
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function normalizeUserIdentity(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase('pt-BR')
}

export function isUsageLoan(loan) {
  return loan.status === 'emprestado' || loan.status === 'devolvido'
}

export function loanUsageMilliseconds(loan, now = Date.now()) {
  if (!isUsageLoan(loan)) return 0
  const started = asDate(loan.retirado)
    || asDate(loan.inicio)
    || asDate(loan.criado)
  const ended = asDate(loan.devolvidoEm)
    || (loan.status === 'emprestado' ? new Date(now) : null)
  return started && ended ? Math.max(0, ended.getTime() - started.getTime()) : 0
}

export function formatLoanUsage(milliseconds) {
  if (!milliseconds) return '—'
  const totalHours = Math.floor(milliseconds / 3600000)
  const days = Math.floor(totalHours / 24)
  const hours = totalHours % 24
  if (days && hours) return `${days} d ${hours} h`
  if (days) return `${days} dia(s)`
  if (hours) return `${hours} h`
  return '< 1 h'
}

export function loanItemLabel(loan, type, itemById) {
  const itemId = type === 'product' ? loan.itemId : loan.bookId
  const item = itemById.get(itemId)
  if (type === 'product') return item?.nome || loan.nomeProduto || 'Produto não encontrado'
  return [item?.titulo || loan.titulo || 'Livro não encontrado', item?.autor || loan.autor]
    .filter(Boolean)
    .join(' — ')
}

export function findLoanOwner(loan, users, uniqueNames) {
  if (loan.userId) return users.find(user => user.id === loan.userId)
  const contact = normalizeUserIdentity(loan.contato)
  if (contact) {
    const matches = users.filter(user =>
      normalizeUserIdentity(user.email || user.contato) === contact,
    )
    if (matches.length === 1) return matches[0]
  }
  const name = normalizeUserIdentity(loan.nome)
  return name && uniqueNames.has(name) ? uniqueNames.get(name) : undefined
}

export function rankLoanItems(loanRows, type, itemById, now = Date.now()) {
  const itemField = type === 'product' ? 'itemId' : 'bookId'
  const ranked = new Map()
  for (const loan of loanRows) {
    if (!isUsageLoan(loan)) continue
    const key = loan[itemField] || loanItemLabel(loan, type, itemById)
    const entry = ranked.get(key) || {
      label: loanItemLabel(loan, type, itemById),
      count: 0,
      usage: 0,
    }
    entry.count += 1
    entry.usage += loanUsageMilliseconds(loan, now)
    ranked.set(key, entry)
  }
  return [...ranked.values()]
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'pt-BR'))
    .slice(0, 5)
}
