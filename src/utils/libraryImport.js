import { classifyBookAreas } from './libraryCategories.js'

function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        cell += character
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true
    } else if (character === ',') {
      row.push(cell.trim())
      cell = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(cell.trim())
      if (row.some(value => value !== '')) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
  }

  row.push(cell.trim())
  if (row.some(value => value !== '')) rows.push(row)
  return rows
}

const normalizeHeader = value => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLocaleLowerCase('pt-BR')

function stableHash(value) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function stableBookId(value) {
  return `sheet-${stableHash(value)}`
}

function parseSheetDate(value) {
  const text = String(value || '').trim()
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`

  const parts = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (!parts) return ''

  const first = Number(parts[1])
  const second = Number(parts[2])
  const year = Number(parts[3])
  const month = first > 12 ? second : second > 12 ? first : second
  const day = first > 12 ? first : second > 12 ? second : first
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return ''
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseLibraryCsv(text) {
  const rows = parseCsv(String(text || '').replace(/^\uFEFF/, ''))
  if (rows.length < 2) throw new Error('A planilha não contém livros para importar.')

  const headers = rows[0].map(normalizeHeader)
  const column = (...names) => headers.findIndex(header => names.includes(header))
  const titleColumn = column('titulo', 'title')
  if (titleColumn < 0) throw new Error('Não encontrei a coluna TÍTULO no cabeçalho da planilha.')

  const columns = {
    author: column('autor', 'author'),
    subtitle: column('subtitulo', 'subtitle'),
    shelf: column('onde?', 'onde', 'localizacao', 'localização'),
    city: column('local'),
    publisher: column('editora', 'publisher'),
    year: column('ano', 'year'),
    owner: column('proprietario', 'proprietário'),
    found: column('encontrado', 'found'),
    borrower: column('nome', 'borrower'),
    loanDate: column('emprestimo', 'loan date'),
  }
  const returnColumns = headers.flatMap((header, index) => header === 'devolucao' ? [index] : [])
  const dueDateColumn = returnColumns[0] ?? -1
  const actualReturnColumn = returnColumns.length > 1 ? returnColumns[returnColumns.length - 1] : -1
  const booksByKey = new Map()
  const loans = []
  let ignored = 0
  let ignoredLoans = 0

  for (const [rowOffset, cells] of rows.slice(1).entries()) {
    const titulo = cells[titleColumn]?.trim()
    if (!titulo) {
      ignored += 1
      continue
    }

    const autor = columns.author >= 0 ? cells[columns.author]?.trim() || '' : ''
    const key = normalizeHeader(`${titulo}\u0000${autor}`)
    const id = stableBookId(key)
    const foundValue = columns.found >= 0
      ? String(cells[columns.found] || '').trim().toLocaleLowerCase('pt-BR')
      : ''
    const rowFound = !['false', 'não', 'nao', '0'].includes(foundValue)
    const current = booksByKey.get(id)

    if (current) {
      current.quantidade += 1
      current.totalCopies += 1
      current.encontrado = current.encontrado || rowFound
    } else {
      const value = (name, fallback = '') => columns[name] >= 0
        ? cells[columns[name]]?.trim() || fallback
        : fallback
      booksByKey.set(id, {
        id,
        titulo,
        autor,
        subtitulo: value('subtitle'),
        localizacao: value('shelf'),
        cidade: value('city'),
        editora: value('publisher'),
        ano: value('year'),
        proprietario: value('owner'),
        areas: classifyBookAreas({ titulo, autor, subtitulo: value('subtitle'), editora: value('publisher') }),
        quantidade: 1,
        totalCopies: 1,
        encontrado: rowFound,
        origem: 'planilha',
      })
    }

    if (columns.borrower < 0 || columns.loanDate < 0) continue
    const nome = cells[columns.borrower]?.trim() || ''
    if (!nome || ['?', '-', '—', 'n/a'].includes(normalizeHeader(nome))) continue
    const inicio = parseSheetDate(cells[columns.loanDate])
    if (!inicio) {
      ignoredLoans += 1
      continue
    }

    const devolvidoEm = actualReturnColumn >= 0
      ? parseSheetDate(cells[actualReturnColumn])
      : ''
    const sheetDueDate = dueDateColumn >= 0
      ? parseSheetDate(cells[dueDateColumn])
      : ''
    const devolucao = sheetDueDate || devolvidoEm || (() => {
      const date = new Date(`${inicio}T00:00:00Z`)
      date.setUTCDate(date.getUTCDate() + 30)
      return date.toISOString().slice(0, 10)
    })()
    const rowNumber = rowOffset + 2
    loans.push({
      id: `sheet-loan-${stableHash(`${id}\u0000${rowNumber}\u0000${nome}\u0000${inicio}`)}`,
      bookId: id,
      userId: '',
      nome,
      contato: '',
      inicio,
      devolucao,
      retirado: inicio,
      ...(devolvidoEm ? { devolvidoEm } : {}),
      status: devolvidoEm ? 'devolvido' : 'emprestado',
      criado: inicio,
      origem: 'planilha',
      sheetRow: rowNumber,
    })
  }

  if (booksByKey.size === 0) throw new Error('Não encontrei nenhuma linha com título de livro.')
  return { books: [...booksByKey.values()], loans, ignored, ignoredLoans }
}
