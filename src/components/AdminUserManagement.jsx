import { useEffect, useMemo, useRef, useState } from 'react'
import { doc, onSnapshot } from 'firebase/firestore'
import { firestore } from '../services/firebase.js'
import { subscribeToPresence } from '../services/presenceService.js'
import {
  manageUserAccount,
  sendUserNotification,
  updateOverduePolicy,
} from '../services/adminUserService.js'
import { sendPendingUpdateCampaign } from '../services/profileService.js'
import {
  findLoanOwner,
  formatLoanUsage,
  isUsageLoan,
  loanItemLabel,
  loanUsageMilliseconds,
  normalizeUserIdentity,
  rankLoanItems,
} from '../utils/loanAnalytics.js'

const DEFAULT_POLICY = {
  warnAfterDays: 1,
  blockAfterDays: 7,
  baseSuspensionDays: 7,
  extraDaysPerOverdueLoan: 7,
  maxSuspensionDays: 30,
  scope: 'both',
}

function dateValue(value) {
  if (!value) return null
  if (typeof value.toDate === 'function') return value.toDate()
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatLoanDate(value) {
  if (!value) return '—'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-')
    return `${day}/${month}/${year}`
  }
  return dateValue(value)?.toLocaleDateString('pt-BR') || '—'
}

function todayInSaoPaulo() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function isOverdue(loan) {
  return loan.status === 'emprestado'
    && typeof loan.devolucao === 'string'
    && loan.devolucao < todayInSaoPaulo()
}

export default function AdminUserManagement({ users, loans, bookLoans, items, books, toast }) {
  const [usersPanelOpen, setUsersPanelOpen] = useState(false)
  const [presence, setPresence] = useState({})
  const [presenceError, setPresenceError] = useState('')
  const [policy, setPolicy] = useState(DEFAULT_POLICY)
  const [policySaving, setPolicySaving] = useState(false)
  const [policyError, setPolicyError] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const [action, setAction] = useState('message')
  const actionFormRef = useRef(null)
  const messageInputRef = useRef(null)
  const [message, setMessage] = useState('')
  const [scope, setScope] = useState('both')
  const [durationDays, setDurationDays] = useState(7)
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [campaignSending, setCampaignSending] = useState(false)
  const [campaignError, setCampaignError] = useState('')
  const [analysisNow, setAnalysisNow] = useState(Date.now())

  useEffect(() => {
    const interval = window.setInterval(() => setAnalysisNow(Date.now()), 60 * 1000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => subscribeToPresence(snapshot => {
    setPresence(snapshot)
    setPresenceError('')
  }, error => {
    setPresenceError(`Não foi possível ler presenças no Realtime Database: ${error.message}`)
  }), [])

  useEffect(() => onSnapshot(doc(firestore, 'moderationSettings', 'overduePolicy'), snapshot => {
    setPolicy({...DEFAULT_POLICY, ...(snapshot.exists() ? snapshot.data() : {})})
    setPolicyError('')
  }, error => {
    setPolicyError(`Não foi possível carregar a política de atraso: ${error.message}`)
  }), [])

  useEffect(() => {
    if (!selected) return
    actionFormRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'})
    if (action === 'message' || action === 'warn') {
      messageInputRef.current?.focus({preventScroll: true})
    }
  }, [action, selected])

  const userAccounts = useMemo(
    () => users.filter(user => user.role === 'user'),
    [users],
  )
  const onlineUserCount = userAccounts.filter(user => presence[user.id]?.online === true).length

  const filteredUsers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR')
    return userAccounts
      .filter(user => !term || `${user.name || ''} ${user.email || ''} ${user.phone || ''}`.toLocaleLowerCase('pt-BR').includes(term))
      .sort((left, right) => String(left.name || left.email || '').localeCompare(String(right.name || right.email || ''), 'pt-BR'))
  }, [search, userAccounts])

  const overdueByUser = useMemo(() => {
    const counts = {}
    for (const loan of [...loans, ...bookLoans]) {
      if (isOverdue(loan)) counts[loan.userId] = (counts[loan.userId] || 0) + 1
    }
    return counts
  }, [bookLoans, loans])

  const itemById = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const bookById = useMemo(() => new Map(books.map(book => [book.id, book])), [books])
  const uniqueNames = useMemo(() => {
    const counts = new Map()
    for (const user of userAccounts) {
      const name = normalizeUserIdentity(user.name)
      if (name) counts.set(name, (counts.get(name) || 0) + 1)
    }
    return new Map(userAccounts
      .filter(user => {
        const name = normalizeUserIdentity(user.name)
        return name && counts.get(name) === 1
      })
      .map(user => [normalizeUserIdentity(user.name), user]))
  }, [userAccounts])
  const historyByUser = useMemo(() => {
    const histories = new Map(userAccounts.map(user => [user.id, []]))
    for (const [type, source, itemMap] of [
      ['product', loans, itemById],
      ['book', bookLoans, bookById],
    ]) {
      for (const loan of source) {
        const owner = findLoanOwner(loan, userAccounts, uniqueNames)
        if (!owner || !histories.has(owner.id)) continue
        histories.get(owner.id).push({
          ...loan,
          type,
          itemLabel: loanItemLabel(loan, type, itemMap),
          duration: loanUsageMilliseconds(loan, analysisNow),
        })
      }
    }
    for (const history of histories.values()) {
      history.sort((left, right) => {
        const leftDate = dateValue(left.retirado || left.inicio || left.criado)?.getTime() || 0
        const rightDate = dateValue(right.retirado || right.inicio || right.criado)?.getTime() || 0
        return rightDate - leftDate
      })
    }
    return histories
  }, [analysisNow, bookById, bookLoans, itemById, loans, uniqueNames, userAccounts])

  const productUsage = useMemo(
    () => loans.filter(isUsageLoan).reduce((total, loan) => total + loanUsageMilliseconds(loan, analysisNow), 0),
    [analysisNow, loans],
  )
  const bookUsage = useMemo(
    () => bookLoans.filter(isUsageLoan).reduce((total, loan) => total + loanUsageMilliseconds(loan, analysisNow), 0),
    [analysisNow, bookLoans],
  )
  const topProducts = useMemo(
    () => rankLoanItems(loans, 'product', itemById, analysisNow),
    [analysisNow, itemById, loans],
  )
  const topBooks = useMemo(
    () => rankLoanItems(bookLoans, 'book', bookById, analysisNow),
    [analysisNow, bookById, bookLoans],
  )

  function openAction(user, nextAction) {
    setSelected(user)
    setAction(nextAction)
    setMessage('')
    setScope('both')
    setDurationDays(7)
    setActionError('')
  }

  async function submitAction(event) {
    event.preventDefault()
    if (!selected) return
    setSubmitting(true)
    setActionError('')
    try {
      if (['message', 'warn', 'block', 'unblock'].includes(action)) {
        await sendUserNotification({
          userId: selected.id,
          action,
          message,
          scope,
          durationDays: Number(durationDays),
        })
      } else {
        await manageUserAccount({
          userId: selected.id,
          action,
        })
      }
      toast(action === 'deactivate'
        ? 'A conta foi desativada sem apagar o histórico.'
        : action === 'reactivate'
          ? 'A conta foi reativada.'
          : action === 'warn'
            ? 'Advertência registrada. A cada 3 advertências, a suspensão configurada é aplicada automaticamente.'
            : action === 'block'
              ? 'Suspensão de empréstimos aplicada.'
              : action === 'unblock'
                ? 'Suspensão de empréstimos removida.'
                : 'A mensagem foi enviada.')
      setSelected(null)
    } catch (error) {
      const detail = error.code === 'permission-denied'
        ? 'O Firestore recusou a ação. Publique as regras atualizadas de firestore.rules e confirme que sua conta tem role "admin" no documento /users/{UID}.'
        : error.message
      setActionError(`Não foi possível concluir a ação: ${detail}`)
    } finally {
      setSubmitting(false)
    }
  }

  async function savePolicy(event) {
    event.preventDefault()
    setPolicySaving(true)
    setPolicyError('')
    try {
      await updateOverduePolicy({
        ...policy,
        warnAfterDays: Number(policy.warnAfterDays),
        blockAfterDays: Number(policy.blockAfterDays),
        baseSuspensionDays: Number(policy.baseSuspensionDays),
        extraDaysPerOverdueLoan: Number(policy.extraDaysPerOverdueLoan),
        maxSuspensionDays: Number(policy.maxSuspensionDays),
      })
      toast('Política automática de atrasos salva.')
    } catch (error) {
      setPolicyError(`Não foi possível salvar a política: ${error.message}`)
    } finally {
      setPolicySaving(false)
    }
  }

  async function sendCampaign() {
    setCampaignSending(true)
    setCampaignError('')
    try {
      await sendPendingUpdateCampaign()
      toast('Solicitação encaminhada ao Apps Script. Consulte as execuções do script para confirmar; envios já concluídos não serão repetidos.')
    } catch (error) {
      setCampaignError(`Não foi possível solicitar a campanha: ${error.message}`)
    } finally {
      setCampaignSending(false)
    }
  }

  return (
    <section className="site-admin-section admin-user-management" aria-labelledby="admin-users-title">
      <div className="site-admin-section-heading">
        <div>
          <h2 id="admin-users-title">Usuários, presença e penalidades</h2>
          <p>Há <strong>{onlineUserCount} usuário(s) online agora</strong>. A presença atualiza em tempo real; desativar preserva a conta e todo o histórico.</p>
        </div>
        <button
          className="btn btn-outline-primary"
          type="button"
          aria-expanded={usersPanelOpen}
          aria-controls="admin-users-panel"
          onClick={() => setUsersPanelOpen(open => !open)}
        >
          {usersPanelOpen ? 'Fechar painel' : `Abrir painel (${userAccounts.length} usuários)`}
        </button>
      </div>
      {presenceError && (
        <div className="alert alert-warning" role="alert">
          {presenceError} Confirme que o UID desta conta admin está cadastrado em <code>/admins</code> no Realtime Database e que as regras foram publicadas.
        </div>
      )}

      <div id="admin-users-panel" hidden={!usersPanelOpen}>
      <section className="admin-loan-analytics" aria-labelledby="admin-loan-analytics-title">
        <h3 id="admin-loan-analytics-title">Visão geral — produtos e biblioteca</h3>
        <p>Contagem de empréstimos com retirada confirmada; o tempo soma o período retirado até a devolução, ou até agora se ainda estiver emprestado. Registros antigos sem UID/e-mail são associados por nome somente quando ele é único.</p>
        <div className="admin-analytics-metrics">
          <article><span>Retiradas de produtos</span><strong>{loans.filter(isUsageLoan).length}</strong><small>Tempo de uso: {formatLoanUsage(productUsage)}</small></article>
          <article><span>Retiradas de livros</span><strong>{bookLoans.filter(isUsageLoan).length}</strong><small>Tempo de uso: {formatLoanUsage(bookUsage)}</small></article>
          <article><span>Em andamento</span><strong>{loans.filter(loan => loan.status === 'emprestado').length + bookLoans.filter(loan => loan.status === 'emprestado').length}</strong><small>Produtos e livros</small></article>
          <article><span>Usuários com histórico</span><strong>{[...historyByUser.values()].filter(history => history.length > 0).length}</strong><small>Registros associados às contas</small></article>
        </div>
        <div className="site-admin-card">
          <h4>Comunicado por e-mail</h4>
          <p>Qualquer administrador pode enviar as novidades e os lembretes de cadastro incompleto. O Google limita cada solicitação a 50 mensagens; repita para continuar, sem reenviar mensagens já concluídas.</p>
          {campaignError && <div className="alert alert-danger" role="alert">{campaignError}</div>}
          <button className="btn btn-primary" type="button" onClick={sendCampaign} disabled={campaignSending}>
            {campaignSending ? 'Enviando solicitação...' : 'Enviar comunicados pendentes'}
          </button>
        </div>
        <div className="admin-analytics-rankings">
          {[
            ['Produtos mais retirados', topProducts],
            ['Livros que mais saem', topBooks],
          ].map(([heading, ranking]) => (
            <article className="site-admin-card" key={heading}>
              <h4>{heading}</h4>
              {ranking.length ? (
                <ol className="admin-ranking-list">
                  {ranking.map((entry, index) => (
                    <li key={`${entry.label}-${index}`}>
                      <span>{entry.label}</span>
                      <strong>{entry.count} retirada(s)</strong>
                      <small>Tempo acumulado: {formatLoanUsage(entry.usage)}</small>
                    </li>
                  ))}
                </ol>
              ) : <p className="text-muted mb-0">Ainda não há retiradas confirmadas.</p>}
            </article>
          ))}
        </div>
      </section>

      <form className="admin-overdue-policy site-admin-card" onSubmit={savePolicy}>
        <h3>Regras automáticas para atrasos</h3>
        <p>Advertências e suspensões são registradas uma vez por empréstimo atrasado; não são reaplicadas diariamente.</p>
        {policyError && <div className="alert alert-danger" role="alert">{policyError}</div>}
        <div className="admin-policy-grid">
          <label>Advertir após (dias)
            <input className="form-control" type="number" min="1" max="30" value={policy.warnAfterDays} onChange={event => setPolicy(current => ({...current, warnAfterDays: event.target.value}))} />
          </label>
          <label>Suspender após (dias)
            <input className="form-control" type="number" min="2" max="365" value={policy.blockAfterDays} onChange={event => setPolicy(current => ({...current, blockAfterDays: event.target.value}))} />
          </label>
          <label>Suspensão inicial (dias)
            <input className="form-control" type="number" min="1" max="30" value={policy.baseSuspensionDays} onChange={event => setPolicy(current => ({...current, baseSuspensionDays: event.target.value}))} />
          </label>
          <label>Dias adicionais por item atrasado
            <input className="form-control" type="number" min="0" max="30" value={policy.extraDaysPerOverdueLoan} onChange={event => setPolicy(current => ({...current, extraDaysPerOverdueLoan: event.target.value}))} />
          </label>
          <label>Limite máximo (dias)
            <input className="form-control" type="number" min="1" max="365" value={policy.maxSuspensionDays} onChange={event => setPolicy(current => ({...current, maxSuspensionDays: event.target.value}))} />
          </label>
          <label>Aplicar bloqueio em
            <select className="form-select" value={policy.scope} onChange={event => setPolicy(current => ({...current, scope: event.target.value}))}>
              <option value="products">Produtos</option>
              <option value="books">Livros</option>
              <option value="both">Produtos e livros</option>
            </select>
          </label>
        </div>
        <button className="btn btn-primary mt-3" type="submit" disabled={policySaving}>
          {policySaving ? 'Salvando...' : 'Salvar regras de atraso'}
        </button>
      </form>

      <label className="admin-user-search">
        Buscar usuário ({filteredUsers.length} de {userAccounts.length})
        <input className="form-control" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome, e-mail ou celular" />
      </label>

      {actionError && !selected && <div className="alert alert-danger" role="alert">{actionError}</div>}
      {selected && (
        <form ref={actionFormRef} className="admin-user-action site-admin-card" onSubmit={submitAction}>
          <div className="site-admin-card-heading">
            <h3>{action === 'message' ? 'Enviar mensagem' : action === 'warn' ? 'Registrar advertência' : action === 'block' ? 'Suspender empréstimos' : action === 'unblock' ? 'Desbanir empréstimos' : action === 'deactivate' ? 'Desativar conta' : 'Reativar conta'} — {selected.name || selected.email}</h3>
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setSelected(null)}>Cancelar</button>
          </div>
          {actionError && <div className="alert alert-danger" role="alert">{actionError}</div>}
          {(action === 'message' || action === 'warn') && (
            <label className="form-label" htmlFor="admin-user-message">Mensagem enviada para a central de notificações</label>
          )}
          {(action === 'message' || action === 'warn') && (
            <textarea ref={messageInputRef} id="admin-user-message" className="form-control" rows="3" maxLength="1000" required value={message} onChange={event => setMessage(event.target.value)} />
          )}
          {action === 'warn' && (
            <p className="text-muted">A cada 3 advertências, os novos empréstimos do tipo selecionado serão suspensos pelo período definido abaixo. A contagem continua após o desbanimento.</p>
          )}
          {['warn', 'block', 'unblock'].includes(action) && (
            <div className="admin-action-fields">
              <label>Tipo de empréstimo
                <select className="form-select" value={scope} onChange={event => setScope(event.target.value)}>
                  <option value="products">Empréstimos de produtos</option>
                  <option value="books">Livros</option>
                  <option value="both">Produtos e livros</option>
                </select>
              </label>
              {action !== 'unblock' && (
                <label>{action === 'warn' ? 'Duração da suspensão ao completar 3 (dias)' : 'Duração (dias)'}
                  <input className="form-control" type="number" min="1" max="365" value={durationDays} onChange={event => setDurationDays(event.target.value)} />
                </label>
              )}
            </div>
          )}
          {action === 'unblock' && <p>Remove a suspensão somente do tipo selecionado. O histórico de advertências será mantido.</p>}
          {action === 'deactivate' && <p>A pessoa perderá acesso aos recursos do usuário, mas seus dados e empréstimos serão preservados.</p>}
          <button className={`btn ${action === 'deactivate' ? 'btn-danger' : 'btn-primary'} mt-3`} type="submit" disabled={submitting}>
            {submitting ? 'Processando...' : action === 'message' ? 'Enviar mensagem' : action === 'warn' ? 'Registrar advertência' : 'Confirmar'}
          </button>
        </form>
      )}

      <div className="admin-user-list">
        {filteredUsers.length === 0 && <p className="site-admin-empty">Nenhum usuário encontrado.</p>}
        {filteredUsers.map(user => {
          const online = presence[user.id]?.online === true
          const disabled = user.accountStatus === 'disabled'
          const restrictions = user.borrowingRestrictions || {}
          const activeRestrictions = [
            ['productsUntil', 'Produtos'],
            ['booksUntil', 'Livros'],
          ].flatMap(([field, label]) => {
            const until = dateValue(restrictions[field])
            return until && until.getTime() > Date.now()
              ? [`${label} até ${until.toLocaleDateString('pt-BR')}`]
              : []
          })
          const userHistory = historyByUser.get(user.id) || []
          const currentLoanPeriods = userHistory.filter(loan =>
            loan.status === 'reservado' || loan.status === 'emprestado',
          )
          return (
            <article className="admin-user-card site-admin-card" key={user.id}>
              <div className="admin-user-summary">
                {user.photoUrl && <img className="admin-user-avatar" src={user.photoUrl} alt="" />}
                <div className="admin-user-identity">
                  <strong>{user.name || 'Nome não informado'}</strong>
                  <span>{user.email || 'E-mail não informado'}</span>
                  <span>{user.phone || 'Celular não informado'}</span>
                </div>
                <div className="admin-user-status">
                  <span className={`admin-online-indicator ${online ? 'is-online' : ''}`}>{online ? 'Online' : 'Offline'}</span>
                  <span className={disabled ? 'text-danger' : 'text-success'}>{disabled ? 'Conta desativada' : 'Conta ativa'}</span>
                  <span>{overdueByUser[user.id] || 0} empréstimo(s) atrasado(s)</span>
                  <span>{user.moderationWarningCount || 0} advertência(s)</span>
                  {activeRestrictions.length > 0 && <span className="text-danger">Suspensão: {activeRestrictions.join(' · ')}</span>}
                </div>
              </div>
              <div className="admin-user-loan-periods">
                <strong>Períodos de empréstimos atuais</strong>
                {currentLoanPeriods.length ? (
                  <ul>
                    {currentLoanPeriods.map(loan => (
                      <li key={`${loan.type}-${loan.id}`}>
                        <span>{loan.itemLabel} · {loan.type === 'book' ? 'Livro' : 'Produto'} · {loan.status}</span>
                        <span>{formatLoanDate(loan.inicio || loan.criado)} a {formatLoanDate(loan.devolucao)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <span className="text-muted">Nenhuma reserva ou empréstimo em andamento.</span>}
              </div>
              <div className="admin-user-actions">
                <button className="btn btn-outline-primary btn-sm" type="button" onClick={() => openAction(user, 'message')}>Mensagem</button>
                <button className="btn btn-outline-warning btn-sm" type="button" onClick={() => openAction(user, 'warn')}>Advertir</button>
                <button className="btn btn-outline-danger btn-sm" type="button" onClick={() => openAction(user, 'block')}>Suspender empréstimos</button>
                {activeRestrictions.length > 0 && <button className="btn btn-outline-success btn-sm" type="button" onClick={() => openAction(user, 'unblock')}>Desbanir empréstimos</button>}
                <button className={`btn btn-sm ${disabled ? 'btn-outline-success' : 'btn-outline-dark'}`} type="button" onClick={() => openAction(user, disabled ? 'reactivate' : 'deactivate')}>
                  {disabled ? 'Reativar' : 'Desativar conta'}
                </button>
              </div>
              <details className="admin-user-history">
                <summary>
                  Histórico integrado: {userHistory.length} registro(s) ·
                  Produtos: {formatLoanUsage(userHistory
                    .filter(loan => loan.type === 'product')
                    .reduce((total, loan) => total + loan.duration, 0))} ·
                  Livros: {formatLoanUsage(userHistory
                    .filter(loan => loan.type === 'book')
                    .reduce((total, loan) => total + loan.duration, 0))}
                </summary>
                {userHistory.length ? (
                  <ul className="admin-history-list">
                    {userHistory.map(loan => (
                      <li key={`${loan.type}-${loan.id}`}>
                        <div>
                          <strong>{loan.itemLabel}</strong>
                          <span>{loan.type === 'book' ? 'Livro' : 'Produto'} · {loan.status}</span>
                        </div>
                        <div>
                          <span>Período: {loan.inicio || loan.criado || '—'} a {loan.devolucao || '—'}</span>
                          <span>Retirada: {loan.retirado ? dateValue(loan.retirado)?.toLocaleString('pt-BR') : '—'}</span>
                          <span>Devolução: {loan.devolvidoEm ? dateValue(loan.devolvidoEm)?.toLocaleString('pt-BR') : '—'}</span>
                          <span>Tempo de uso: {formatLoanUsage(loan.duration)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-muted mt-2 mb-0">Não há empréstimos associados a este perfil.</p>}
              </details>
            </article>
          )
        })}
      </div>
      </div>
    </section>
  )
}
