import { useEffect, useMemo, useState } from 'react'
import {
  addDaysTo,
  correspondeBusca,
  diff,
  fmt,
  fmtDataHora,
  quando,
  tempoEmprestimo,
  tempoRestante,
  today,
  uid,
} from '../utils/lib.jsx'
import {
  confirmBookLoanStatus,
  createBookLoanReservations,
  deleteLibraryBook,
  importLibraryBooks,
  saveLibraryBook,
} from '../services/dataService.js'
import { parseLibraryCsv } from '../utils/libraryImport.js'
import { classifyBookAreas } from '../utils/libraryCategories.js'
import LoadingState from '../components/LoadingState.jsx'
import SearchBar from '../components/SearchBar.jsx'

const SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/1QboXEZ6x3KmPsxHhAYkb8IHlVttQEY-rByIGAQavYW8/export?format=csv&gid=1231065567'
const bookCopyCount = book => Math.max(0, Number(book.totalCopies ?? book.quantidade) || 0)

export default function LibraryPortal({ db, toast, user, isAdmin }) {
  const [tab, setTab] = useState(isAdmin ? 'painel' : 'catalogo')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState([])
  const [cartOpen, setCartOpen] = useState(false)
  const [inicio, setInicio] = useState(today())
  const [devolucao, setDevolucao] = useState('')
  const [saving, setSaving] = useState(false)
  const [importIssue, setImportIssue] = useState('')
  const [importing, setImporting] = useState(false)
  const [code, setCode] = useState('')
  const [bookForm, setBookForm] = useState({ titulo: '', autor: '', quantidade: '1' })
  const [areaFilter, setAreaFilter] = useState('')

  useEffect(() => {
    if (!cartOpen) return undefined

    const previousOverflow = document.body.style.overflow
    const closeOnEscape = event => {
      if (event.key === 'Escape') setCartOpen(false)
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [cartOpen])

  const booksWithAreas = useMemo(() => db.books.map(book => ({
    ...book,
    areas: Array.isArray(book.areas) && book.areas.length ? book.areas : classifyBookAreas(book),
  })), [db.books])
  const availableAreas = useMemo(() => [...new Set(booksWithAreas.flatMap(book => book.areas))]
    .sort((left, right) => left.localeCompare(right, 'pt-BR')), [booksWithAreas])
  const filteredBooks = useMemo(() => booksWithAreas.filter(book =>
    (!areaFilter || book.areas.includes(areaFilter))
    && correspondeBusca(search, book.titulo, book.autor, book.subtitulo, book.editora, book.ano, book.localizacao),
  ), [booksWithAreas, areaFilter, search])

  async function requestCart() {
    if (cart.length === 0) return toast('Adicione ao menos um livro ao carrinho.')
    if (cart.length > 50) return toast('O carrinho aceita até 50 títulos por reserva.')
    if (!inicio || !devolucao) return toast('Escolha as datas de início e devolução.')
    const duration = Math.round((Date.parse(`${devolucao}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 864e5)
    if (duration < 1 || duration > db.cfg.maxDias) {
      return toast(`A devolução deve ocorrer entre 1 e ${db.cfg.maxDias} dias após o início.`)
    }

    setSaving(true)
    try {
      const loansCreated = await createBookLoanReservations({ bookIds: cart, inicio, devolucao, user })
      setCart([])
      setCartOpen(false)
      setDevolucao('')
      setTab('meus')
      toast(`${loansCreated.length} livro(s) reservado(s). Consulte “Meus livros emprestados” para ver os códigos.`)
    } catch (error) {
      if (error.code === 'reservation-conflict') {
        toast('Não há cópias disponíveis nesse período. Escolha outras datas.')
      } else if (error.code === 'permission-denied') {
        toast('O Firebase bloqueou a reserva. Publique as regras atualizadas do Firestore e tente novamente.')
      } else {
        toast(`Não foi possível reservar o livro: ${error.message}`)
      }
    } finally {
      setSaving(false)
    }
  }

  async function processCsv(text) {
    setImportIssue('')
    setImporting(true)
    try {
      const { books, loans: importedLoans, ignored, ignoredLoans } = parseLibraryCsv(text)
      const proceed = window.confirm(
        `Importar ${books.length} títulos e ${importedLoans.length} registros de empréstimo da planilha?`
        + (ignored ? ` ${ignored} linha(s) sem título serão ignoradas.` : ''),
      )
      if (!proceed) return
      await importLibraryBooks({
        books,
        loans: importedLoans,
        currentLoans: db.bookLoans,
        currentAvailability: db.bookAvailability,
      })
      toast(`${books.length} títulos e ${importedLoans.length} registros de empréstimo importados.`
        + (ignoredLoans ? ` ${ignoredLoans} registro(s) sem data válida foram ignorados.` : ''))
    } catch (error) {
      setImportIssue(error.message || 'Não foi possível importar a planilha.')
    } finally {
      setImporting(false)
    }
  }

  async function importFromSheet() {
    setImportIssue('')
    setImporting(true)
    try {
      const response = await fetch(SHEET_CSV_URL)
      if (!response.ok) throw new Error(`O Google Sheets respondeu com status ${response.status}.`)
      await processCsv(await response.text())
    } catch (error) {
      setImportIssue(
        `Não foi possível ler a planilha diretamente: ${error.message} ` +
        'Baixe a aba como CSV no Google Sheets e envie o arquivo abaixo.',
      )
    } finally {
      setImporting(false)
    }
  }

  async function uploadCsv(event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      await processCsv(await file.text())
    } catch (error) {
      setImportIssue(error.message || 'Não foi possível ler o arquivo CSV.')
    } finally {
      event.target.value = ''
    }
  }

  async function addBook(event) {
    event.preventDefault()
    const quantity = Number(bookForm.quantidade)
    if (!bookForm.titulo.trim() || !Number.isInteger(quantity) || quantity < 1) {
      return toast('Informe o título e uma quantidade válida de cópias.')
    }

    try {
      await saveLibraryBook({
        id: uid(),
        titulo: bookForm.titulo.trim(),
        autor: bookForm.autor.trim(),
        areas: classifyBookAreas({ titulo: bookForm.titulo, autor: bookForm.autor }),
        quantidade: quantity,
        totalCopies: quantity,
        encontrado: true,
        origem: 'cadastro',
      })
      setBookForm({ titulo: '', autor: '', quantidade: '1' })
      toast('Livro cadastrado.')
    } catch (error) {
      toast(`Não foi possível cadastrar o livro: ${error.message}`)
    }
  }

  async function removeBook(book) {
    const hasActiveLoan = db.bookLoans.some(loan =>
      loan.bookId === book.id && (loan.status === 'reservado' || loan.status === 'emprestado'),
    )
    if (hasActiveLoan) return toast('Não é possível remover um livro com reserva ou empréstimo em andamento.')
    if (!window.confirm(`Remover “${book.titulo}” do catálogo?`)) return
    try {
      await deleteLibraryBook(book.id)
      toast('Livro removido do catálogo.')
    } catch (error) {
      toast(`Não foi possível remover o livro: ${error.message}`)
    }
  }

  async function validateCode(event) {
    event.preventDefault()
    const value = code.trim().toUpperCase()
    const loan = db.bookLoans.find(item =>
      (item.status === 'reservado' && item.codigo === value)
      || (item.status === 'emprestado' && (item.codigoEntrega === value || item.codigo === value)),
    )
    if (!loan) return toast('Código não encontrado ou já finalizado.')
    const isPickup = loan.status === 'reservado' && loan.codigo === value
    if (!isPickup && loan.status !== 'emprestado') return toast('Código não corresponde à etapa atual.')
    if (isPickup && loan.inicio > today()) {
      return toast(`A retirada só poderá acontecer a partir de ${fmt(loan.inicio)}.`)
    }

    try {
      await confirmBookLoanStatus(
        loan.id,
        isPickup ? 'emprestado' : 'devolvido',
        isPickup ? 'retirado' : 'devolvidoEm',
        new Date().toISOString(),
      )
      setCode('')
      toast(isPickup ? 'Retirada do livro confirmada.' : 'Devolução do livro confirmada.')
    } catch (error) {
      toast(`Não foi possível atualizar o empréstimo: ${error.message}`)
    }
  }

  async function cancelReservation(loan) {
    try {
      await confirmBookLoanStatus(loan.id, 'cancelado', 'canceladoEm', new Date().toISOString())
      toast('Reserva cancelada.')
    } catch (error) {
      toast(`Não foi possível cancelar a reserva: ${error.message}`)
    }
  }

  async function returnImportedBook(loan) {
    try {
      await confirmBookLoanStatus(loan.id, 'devolvido', 'devolvidoEm', new Date().toISOString())
      toast(`Devolução confirmada: ${db.books.find(book => book.id === loan.bookId)?.titulo || 'livro'}.`)
    } catch (error) {
      toast(`Não foi possível registrar a devolução: ${error.message}`)
    }
  }

  const loans = isAdmin
    ? [...db.bookLoans].reverse()
    : [...db.bookLoans].filter(loan => loan.userId === user.id).reverse()

  const tabs = isAdmin
    ? [
      ['painel', 'Painel'],
      ['catalogo', 'Catálogo'],
      ['emprestimos', 'Empréstimos'],
      ['importar', 'Importar planilha'],
    ]
    : [
      ['catalogo', 'Catálogo'],
      ['meus', 'Meus livros emprestados'],
    ]

  return (
    <>
      <header className="mb-4">
        <span className="text-uppercase small text-muted">Biblioteca ESTEAMULAB</span>
        <h1 className="h3 mb-1">Empréstimo de livros</h1>
        <p className="text-muted mb-0">
          {isAdmin ? 'Gerencie o catálogo, importe a planilha e valide retiradas e devoluções.' : 'Consulte o catálogo e acompanhe suas reservas.'}
        </p>
      </header>

      <ul className="nav nav-tabs mb-3">
        {tabs.map(([key, label]) => (
          <li className="nav-item" key={key}>
            <button className={`nav-link ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>{label}</button>
          </li>
        ))}
      </ul>

      {tab === 'catalogo' && (
        <>
          <SearchBar
            id="library-book-search"
            value={search}
            onChange={setSearch}
            placeholder="Buscar livro por título, autor, editora..."
            suggestions={db.books.flatMap(book => [book.titulo, book.autor, book.editora])}
          />
          <div className="row mb-3">
            <div className="col-md-5 col-lg-4">
              <label className="form-label" htmlFor="library-area-filter">Filtrar por área STEM/STEAM</label>
              <select id="library-area-filter" className="form-select" value={areaFilter} onChange={event => setAreaFilter(event.target.value)}>
                <option value="">Todas as áreas</option>
                {availableAreas.map(area => <option key={area} value={area}>{area}</option>)}
              </select>
            </div>
            <div className="col-md-7 col-lg-8 d-flex align-items-end">
              <span className="small text-muted">{filteredBooks.length} livro(s)</span>
            </div>
          </div>
          {isAdmin && (
            <form className="card shadow-sm mb-3" onSubmit={addBook}>
              <div className="card-body">
                <h2 className="h6">Cadastrar livro</h2>
                <div className="row g-2">
                  <div className="col-md-5"><input className="form-control" placeholder="Título" value={bookForm.titulo} onChange={event => setBookForm({ ...bookForm, titulo: event.target.value })} required /></div>
                  <div className="col-md-4"><input className="form-control" placeholder="Autor (opcional)" value={bookForm.autor} onChange={event => setBookForm({ ...bookForm, autor: event.target.value })} /></div>
                  <div className="col-md-2"><input className="form-control" type="number" min="1" step="1" aria-label="Quantidade de cópias" value={bookForm.quantidade} onChange={event => setBookForm({ ...bookForm, quantidade: event.target.value })} /></div>
                  <div className="col-md-1"><button className="btn btn-dark w-100">Adicionar</button></div>
                </div>
              </div>
            </form>
          )}
          <div className="card shadow-sm mb-4">
            <div className="list-group list-group-flush">
              {!db.ready?.books && <div className="list-group-item"><LoadingState label="Carregando o catálogo..." /></div>}
              {db.ready?.books && filteredBooks.length === 0 && (
                <div className="list-group-item">
                  {db.books.length ? (
                    <span className="text-muted">Nenhum livro corresponde à busca.</span>
                  ) : isAdmin ? (
                    <div className="d-flex align-items-center justify-content-between gap-3 flex-wrap">
                      <span className="text-muted">O catálogo do Firebase ainda está vazio. Importe os livros da planilha para começar.</span>
                      <button className="btn btn-sm btn-dark" onClick={() => setTab('importar')}>Importar planilha</button>
                    </div>
                  ) : (
                    <span className="text-muted">O catálogo ainda não foi importado. Peça a um administrador para carregar os livros da planilha.</span>
                  )}
                </div>
              )}
              {db.ready?.books && filteredBooks.map(book => {
                const inCart = cart.includes(book.id)
                const periods = db.bookAvailability.find(item => item.id === book.id)?.periods || []
                const activePeriods = periods.filter(period =>
                  (period.status === 'reservado' || period.status === 'emprestado')
                  && period.devolucao >= today(),
                )
                const occupiedNow = activePeriods.filter(period => period.inicio <= today()).length
                const copiesAvailable = Math.max(0, bookCopyCount(book) - occupiedNow)
                const nextReturn = activePeriods
                  .sort((left, right) => left.devolucao.localeCompare(right.devolucao))[0]?.devolucao
                return (
                  <div className="list-group-item d-flex justify-content-between align-items-center gap-3" key={book.id}>
                    <div className="min-w-0">
                      <strong>{book.titulo}</strong>
                      {book.autor && <div className="small text-muted">{book.autor}</div>}
                      <div className="small text-muted">
                        {[book.editora, book.ano, book.localizacao].filter(Boolean).join(' · ')}
                        {book.subtitulo && ` — ${book.subtitulo}`}
                      </div>
                      <span className={`badge mt-1 text-bg-${copiesAvailable ? 'success' : 'secondary'}`}>
                        {copiesAvailable ? `${copiesAvailable} cópia(s) disponível(is)` : 'Indisponível'}
                      </span>
                      {!copiesAvailable && nextReturn && <div className="small text-muted">Próxima devolução prevista: {fmt(nextReturn)}</div>}
                    </div>
                    {isAdmin ? (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => removeBook(book)}>Remover</button>
                    ) : (
                      <button
                        className={`btn btn-sm flex-shrink-0 ${inCart ? 'btn-outline-secondary' : 'btn-dark'}`}
                        disabled={!inCart && (bookCopyCount(book) < 1 || cart.length >= 50)}
                        onClick={() => setCart(current => inCart
                          ? current.filter(id => id !== book.id)
                          : [...current, book.id])}
                      >
                        {inCart ? 'Remover do carrinho' : 'Adicionar ao carrinho'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

        </>
      )}

      {isAdmin && tab === 'painel' && (
        !db.ready?.bookLoans || !db.ready?.books
          ? <LoadingState label="Carregando o painel da biblioteca..." />
          : <LibraryDashboard loans={loans} books={db.books} onReturn={returnImportedBook} />
      )}

      {!isAdmin && tab === 'meus' && (
        <>
          <h2 className="h5">Meus livros emprestados</h2>
          {!db.ready?.bookLoans && <LoadingState label="Carregando seus empréstimos de livros..." />}
          {db.ready?.bookLoans && <LoanList loans={loans} books={db.books} />}
        </>
      )}

      {isAdmin && tab === 'importar' && (
        <section className="card shadow-sm"><div className="card-body">
          <h2 className="h5">Importar catálogo do Google Sheets</h2>
          <p>Importa os dados bibliográficos e os empréstimos preenchidos em NOME, EMPRESTIMO e DEVOLUÇÃO. Linhas com o mesmo título e autor são agrupadas como cópias do mesmo livro.</p>
          <button className="btn btn-dark mb-3" disabled={importing} onClick={importFromSheet}>
            {importing ? 'Lendo e importando...' : 'Importar da planilha compartilhada'}
          </button>
          <div className="mb-2"><label className="form-label" htmlFor="library-csv-upload">Ou envie o CSV baixado da aba “Livros”</label>
            <input id="library-csv-upload" className="form-control" type="file" accept=".csv,text/csv" disabled={importing} onChange={uploadCsv} />
          </div>
          <p className="small text-muted mb-0">No Google Sheets: Arquivo → Fazer download → Valores separados por vírgula (.csv). A importação atualiza os títulos do Firebase e pode ser repetida sem criar duplicatas.</p>
          {importIssue && <div className="alert alert-warning mt-3 mb-0" role="alert">{importIssue}</div>}
        </div></section>
      )}

      {isAdmin && tab === 'emprestimos' && (
        <>
          <form className="card shadow-sm mb-3" onSubmit={validateCode}><div className="card-body">
            <h2 className="h6">Validar retirada ou devolução</h2>
            <div className="input-group">
              <input className="form-control text-uppercase" maxLength={6} placeholder="Código do usuário" value={code} onChange={event => setCode(event.target.value)} />
              <button className="btn btn-dark">Validar</button>
            </div>
          </div></form>
          {!db.ready?.bookLoans || !db.ready?.books
            ? <LoadingState label="Carregando os empréstimos de livros..." />
            : <LoanList loans={loans} books={db.books} onCancel={cancelReservation} onReturn={returnImportedBook} isAdmin />}
        </>
      )}

      {!isAdmin && (
        <>
          <button
            type="button"
            className="library-cart-fab"
            aria-label={`Abrir carrinho com ${cart.length} livro(s)`}
            aria-expanded={cartOpen}
            onClick={() => setCartOpen(true)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 4h2l2.2 11.1a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 1.9-1.4L22 8H6" />
              <circle cx="10" cy="20" r="1.3" />
              <circle cx="18" cy="20" r="1.3" />
            </svg>
            <span className="library-cart-fab-count">{cart.length}</span>
          </button>

          {cartOpen && (
            <div className="library-cart-backdrop" onClick={() => setCartOpen(false)}>
              <aside
                className="library-cart-drawer"
                role="dialog"
                aria-modal="true"
                aria-labelledby="library-cart-title"
                onClick={event => event.stopPropagation()}
              >
                <header className="library-cart-header">
                  <div>
                    <h2 className="h5 mb-1" id="library-cart-title">Carrinho de livros</h2>
                    <span className="small text-muted">{cart.length}/50 títulos</span>
                  </div>
                  <button type="button" className="btn-close" aria-label="Fechar carrinho" onClick={() => setCartOpen(false)} />
                </header>

                <div className="library-cart-content">
                  {cart.length === 0 ? (
                    <p className="text-muted mb-0">Seu carrinho está vazio. Adicione livros pelo catálogo.</p>
                  ) : (
                    <>
                      <ul className="list-group mb-3">
                        {cart.map(bookId => {
                          const book = db.books.find(item => item.id === bookId)
                          return (
                            <li className="list-group-item d-flex justify-content-between align-items-center gap-2" key={bookId}>
                              <span className="min-w-0">{book?.titulo || '(livro removido)'}</span>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary flex-shrink-0"
                                onClick={() => setCart(current => current.filter(id => id !== bookId))}
                              >
                                Remover
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                      <p className="small text-muted">
                        As reservas serão feitas em nome de {user.nome} ({user.contato}). O período vale para todo o carrinho, por até {db.cfg.maxDias} dias. Para livros indisponíveis, selecione uma data posterior à devolução prevista.
                      </p>
                      <div className="row g-3">
                        <div className="col-sm-6">
                          <label className="form-label" htmlFor="book-loan-start">Início</label>
                          <input id="book-loan-start" className="form-control" type="date" min={today()} value={inicio} onChange={event => setInicio(event.target.value)} />
                        </div>
                        <div className="col-sm-6">
                          <label className="form-label" htmlFor="book-loan-return">Devolução</label>
                          <input id="book-loan-return" className="form-control" type="date" min={addDaysTo(inicio, 1)} max={addDaysTo(inicio, db.cfg.maxDias)} value={devolucao} onChange={event => setDevolucao(event.target.value)} />
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {cart.length > 0 && (
                  <footer className="library-cart-footer">
                    <button type="button" className="btn btn-dark w-100" disabled={saving} onClick={requestCart}>
                      {saving ? 'Reservando...' : `Confirmar reserva (${cart.length})`}
                    </button>
                    <button type="button" className="btn btn-outline-secondary w-100 mt-2" disabled={saving} onClick={() => setCart([])}>
                      Esvaziar carrinho
                    </button>
                  </footer>
                )}
              </aside>
            </div>
          )}
        </>
      )}
    </>
  )
}

function LibraryDashboard({ loans, books, onReturn }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(value => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  const borrowed = loans.filter(loan => loan.status === 'emprestado')
  const reserved = loans.filter(loan => loan.status === 'reservado')
  const overdue = borrowed.filter(loan => diff(loan.devolucao) < 0)
  const active = [...borrowed, ...reserved].sort((left, right) =>
    String(left.devolucao || '').localeCompare(String(right.devolucao || '')),
  )

  return (
    <>
      <div className="row g-3 mb-4">
        {[
          ['Com leitores', borrowed.length, 'primary'],
          ['Reservas pendentes', reserved.length, 'warning'],
          ['Atrasados', overdue.length, 'danger'],
        ].map(([label, count, color]) => (
          <div className="col-md-4" key={label}>
            <div className={`card h-100 border-${color} shadow-sm`}><div className="card-body">
              <div className="small text-muted">{label}</div>
              <div className={`h2 mb-0 text-${color}`}>{count}</div>
            </div></div>
          </div>
        ))}
      </div>
      <div className="card shadow-sm"><div className="card-body">
        <h2 className="h5">Livros emprestados e reservas</h2>
        {active.length === 0 ? <p className="text-muted mb-0">Nenhum livro está emprestado ou reservado.</p> : (
          <div className="table-responsive"><table className="table align-middle mb-0">
            <thead><tr><th>Livro</th><th>Quem está com o livro</th><th>Retirado em</th><th>Tempo com o livro</th><th>Devolução</th><th>Tempo restante</th><th /></tr></thead>
            <tbody>{active.map(loan => {
              const book = books.find(item => item.id === loan.bookId)
              const borrowedSince = loan.retirado || loan.inicio
              const isOverdue = loan.status === 'emprestado' && diff(loan.devolucao) < 0
              return (
                <tr key={loan.id} className={isOverdue ? 'table-warning' : ''}>
                  <td>
                    <strong>{book?.titulo || '(livro removido)'}</strong>
                    {book?.proprietario && <div className="small text-muted">Proprietário: {book.proprietario}</div>}
                    {loan.origem === 'planilha' && <div className="small text-muted">Importado da planilha · linha {loan.sheetRow}</div>}
                  </td>
                  <td>{loan.nome || '—'}{loan.contato && <div className="small text-muted">{loan.contato}</div>}</td>
                  <td>{loan.status === 'emprestado' ? fmtDataHora(borrowedSince) : 'Aguardando retirada'}</td>
                  <td>{loan.status === 'emprestado' ? tempoEmprestimo(borrowedSince, new Date()) : '—'}</td>
                  <td>{fmt(loan.devolucao) || '—'}</td>
                  <td className={isOverdue ? 'text-danger fw-semibold' : ''}>
                    {loan.status === 'emprestado'
                      ? isOverdue ? quando(diff(loan.devolucao)) : tempoRestante(loan.devolucao)
                      : '—'}
                  </td>
                  <td>{loan.origem === 'planilha' && loan.status === 'emprestado' && (
                    <button className="btn btn-sm btn-outline-success text-nowrap" onClick={() => onReturn(loan)}>Registrar devolução</button>
                  )}</td>
                </tr>
              )
            })}</tbody>
          </table></div>
        )}
      </div></div>
    </>
  )
}

function LoanList({ loans, books, onCancel, onReturn, isAdmin = false }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(value => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  if (!loans.length) return <p className="text-muted">{isAdmin ? 'Nenhum empréstimo de livro ainda.' : 'Você ainda não tem livros emprestados.'}</p>
  return (
    <div className="card shadow-sm"><div className="list-group list-group-flush">
      {loans.map(loan => (
        <div className="list-group-item" key={loan.id}>
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div>
              <strong>{books.find(book => book.id === loan.bookId)?.titulo || '(livro removido)'}</strong>
              {isAdmin && <div className="small">{loan.nome || 'Nome não informado'}{loan.contato && ` · ${loan.contato}`}</div>}
              {isAdmin && books.find(book => book.id === loan.bookId)?.proprietario && (
                <div className="small text-muted">Proprietário: {books.find(book => book.id === loan.bookId).proprietario}</div>
              )}
              {loan.origem === 'planilha' && <div className="small text-muted">Registro da planilha · linha {loan.sheetRow}</div>}
              <div className="small text-muted">Período: {fmt(loan.inicio)} a {fmt(loan.devolucao)}</div>
              <div className="small text-muted">Retirada: {loan.retirado ? fmtDataHora(loan.retirado) : '—'} · Devolução: {loan.devolvidoEm ? fmtDataHora(loan.devolvidoEm) : '—'}</div>
              <div className="small">Status: <strong>{loan.status}</strong></div>
              <div className="small text-muted">
                Tempo com o livro: {tempoEmprestimo(
                  loan.retirado || loan.inicio,
                  loan.devolvidoEm || (loan.status === 'emprestado' ? new Date() : null),
                )}
              </div>
              {loan.status === 'emprestado' && (
                <div className={`small fw-semibold ${diff(loan.devolucao) < 0 ? 'text-danger' : ''}`}>
                  {diff(loan.devolucao) < 0 ? 'Atraso: ' : 'Tempo restante: '}
                  {diff(loan.devolucao) < 0 ? quando(diff(loan.devolucao)) : tempoRestante(loan.devolucao)}
                </div>
              )}
              {!isAdmin && loan.status === 'reservado' && loan.codigo && <div className="small">Código de retirada: <strong>{loan.codigo}</strong></div>}
              {!isAdmin && loan.status === 'emprestado' && loan.codigoEntrega && <div className="small">Código de devolução: <strong>{loan.codigoEntrega}</strong></div>}
            </div>
            {isAdmin && loan.status === 'reservado' && <button className="btn btn-sm btn-outline-secondary" onClick={() => onCancel(loan)}>Cancelar</button>}
            {isAdmin && loan.status === 'emprestado' && loan.origem === 'planilha' && (
              <button className="btn btn-sm btn-outline-success text-nowrap" onClick={() => onReturn(loan)}>Registrar devolução</button>
            )}
          </div>
        </div>
      ))}
    </div></div>
  )
}
