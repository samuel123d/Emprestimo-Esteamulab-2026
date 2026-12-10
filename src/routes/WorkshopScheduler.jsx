import { useEffect, useMemo, useRef, useState } from 'react'
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore'
import {
  decideWorkshopBooking,
  requestWorkshopBooking,
  setWorkshopDateBlock,
  updateWorkshopHours,
  updateWorkshopOfferings,
} from '../services/dataService.js'
import { firestore } from '../services/firebase.js'
import { today } from '../utils/lib.jsx'
import LoadingState from '../components/LoadingState.jsx'

const DEFAULT_SETTINGS = {
  weekdays: { start: '08:00', end: '17:00' },
  saturday: { start: '13:00', end: '17:00' },
  blockedDates: [],
  offerings: [
    'Pensamento Computacional',
    'Concepção da Abordagem STEAM',
    'Placas Controladoras I',
    'Placas Controladoras II',
    'Prototipação, Modelagem Impressão 3D',
    'IA Generativa e Modelos de Linguagens (LLM)',
    'Robótica Educativa e IoT',
    'BNCC computação na Educação Básica',
    'Serra, Furadeira e Ferramentas de bancada',
    'Metodologias Ativas I: Aprendizagem Baseada em Projetos',
    'Metodologias Ativas I',
    'Metodologias Ativas II',
    'Workshop de IA para educação infantil e anos iniciais',
  ],
}
const SPACE_PRESENTATION_TITLE = 'Apresentação do espaço'

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function displayDate(value) {
  if (!value) return 'Data não informada'
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' })
    .format(new Date(`${value}T12:00:00Z`))
}

function getCalendarCells(month) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const mondayOffset = (firstDay.getDay() + 6) % 7
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - mondayOffset)
  return Array.from({ length: 42 }, (_, index) =>
    new Date(start.getFullYear(), start.getMonth(), start.getDate() + index),
  )
}

function normalizeSettings(data) {
  return {
    weekdays: {
      start: data?.weekdays?.start || DEFAULT_SETTINGS.weekdays.start,
      end: data?.weekdays?.end || DEFAULT_SETTINGS.weekdays.end,
    },
    saturday: {
      start: data?.saturday?.start || DEFAULT_SETTINGS.saturday.start,
      end: data?.saturday?.end || DEFAULT_SETTINGS.saturday.end,
    },
    blockedDates: Array.isArray(data?.blockedDates) ? data.blockedDates : [],
    offerings: Array.isArray(data?.offerings) && data.offerings.length
      ? data.offerings
      : DEFAULT_SETTINGS.offerings,
  }
}

function hoursForDate(value, settings) {
  if (!value) return null
  const weekday = new Date(`${value}T12:00:00Z`).getUTCDay()
  if (weekday === 0) return null
  return weekday === 6 ? settings.saturday : settings.weekdays
}

function addMinutesToTime(value, minutesToAdd) {
  if (!value) return ''
  const [hours, minutes] = value.split(':').map(Number)
  const total = hours * 60 + minutes + minutesToAdd
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function defaultEndTime(start, hours, title) {
  const duration = title === SPACE_PRESENTATION_TITLE ? 120 : 240
  const preferredEnd = addMinutesToTime(start, duration)
  return preferredEnd <= hours.end ? preferredEnd : hours.end
}

function bookingDurationMinutes(start, end) {
  if (!start || !end) return 0
  const toMinutes = value => value.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  return toMinutes(end) - toMinutes(start)
}

function statusLabel(status) {
  if (status === 'pending') return 'Aguardando confirmação'
  if (status === 'confirmed') return 'Confirmado'
  if (status === 'rejected') return 'Recusado'
  if (status === 'cancelled') return 'Cancelado'
  return status || 'Desconhecido'
}

function requestTime(request) {
  return `${request.startTime || '--:--'}–${request.endTime || '--:--'}`
}

export default function WorkshopScheduler({ user, isAdmin, onLogin, toast, instagramUrl }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [schedule, setSchedule] = useState([])
  const [requests, setRequests] = useState([])
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [selectedDate, setSelectedDate] = useState('')
  const [title, setTitle] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [participantCount, setParticipantCount] = useState('1')
  const [school, setSchool] = useState('')
  const [notes, setNotes] = useState('')
  const [hoursForm, setHoursForm] = useState(DEFAULT_SETTINGS)
  const [newOffering, setNewOffering] = useState('')
  const [blockedDate, setBlockedDate] = useState('')
  const [blockReason, setBlockReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [hoursSaving, setHoursSaving] = useState(false)
  const [offeringsSaving, setOfferingsSaving] = useState(false)
  const [blockSaving, setBlockSaving] = useState(false)
  const [busyRequest, setBusyRequest] = useState('')
  const [scheduleReady, setScheduleReady] = useState(false)
  const [settingsReady, setSettingsReady] = useState(false)
  const [requestsReady, setRequestsReady] = useState(!user)
  const [loadIssue, setLoadIssue] = useState('')
  const selectionRef = useRef(null)

  const monthStart = dateKey(month)
  const monthEnd = dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0))
  const cells = useMemo(() => getCalendarCells(month), [month])
  const bookingsByDate = useMemo(() => {
    const grouped = new Map()
    for (const booking of schedule) {
      const current = grouped.get(booking.date) || []
      current.push(booking)
      grouped.set(booking.date, current)
    }
    for (const bookings of grouped.values()) {
      bookings.sort((left, right) => String(left.startTime).localeCompare(String(right.startTime)))
    }
    return grouped
  }, [schedule])
  const sortedRequests = useMemo(
    () => [...requests].sort((left, right) =>
      `${right.date}${right.startTime || ''}`.localeCompare(`${left.date}${left.startTime || ''}`),
    ),
    [requests],
  )
  const selectedBookings = bookingsByDate.get(selectedDate) || []
  const selectedHours = hoursForDate(selectedDate, settings)
  const selectedBlock = settings.blockedDates.find(item => item.date === selectedDate)
  const pendingRequests = sortedRequests.filter(request => request.status === 'pending')
  const confirmedRequests = sortedRequests.filter(request => request.status === 'confirmed')
  const safeInstagramUrl = typeof instagramUrl === 'string'
    && /^https:\/\/(www\.)?instagram\.com\//i.test(instagramUrl)
    ? instagramUrl
    : ''

  useEffect(() => {
    setScheduleReady(false)
    const source = query(
      collection(firestore, 'workshopSchedule'),
      where('date', '>=', monthStart),
      where('date', '<=', monthEnd),
    )
    return onSnapshot(source, snapshot => {
      setSchedule(snapshot.docs.map(item => ({ id: item.id, ...item.data() })))
      setScheduleReady(true)
      setLoadIssue('')
    }, error => {
      setLoadIssue(`Não foi possível carregar a agenda: ${error.message}`)
      setScheduleReady(true)
    })
  }, [monthStart, monthEnd])

  useEffect(() => onSnapshot(doc(firestore, 'workshopSettings', 'schedule'), snapshot => {
    const next = normalizeSettings(snapshot.exists() ? snapshot.data() : undefined)
    setSettings(next)
    setHoursForm(next)
    setSettingsReady(true)
    setLoadIssue('')
  }, error => {
    setLoadIssue(`Não foi possível carregar os horários: ${error.message}`)
    setSettingsReady(true)
  }), [])

  useEffect(() => {
    if (!selectedDate) return
    const hours = hoursForDate(selectedDate, settings)
    setStartTime(hours?.start || '')
    setEndTime(hours ? defaultEndTime(hours.start, hours, title) : '')
  }, [selectedDate, settings])

  useEffect(() => {
    if (!selectedDate || !window.matchMedia('(max-width: 767px)').matches) return
    selectionRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    })
  }, [selectedDate])

  useEffect(() => {
    if (!user) {
      setRequests([])
      setRequestsReady(true)
      return undefined
    }

    setRequestsReady(false)
    const source = isAdmin
      ? collection(firestore, 'workshopRequests')
      : query(collection(firestore, 'workshopRequests'), where('requesterId', '==', user.id))
    return onSnapshot(source, snapshot => {
      setRequests(snapshot.docs.map(item => ({ id: item.id, ...item.data() })))
      setRequestsReady(true)
      setLoadIssue('')
    }, error => {
      setLoadIssue(`Não foi possível carregar as solicitações: ${error.message}`)
      setRequestsReady(true)
    })
  }, [isAdmin, user])

  async function submitRequest(event) {
    event.preventDefault()
    if (!user) {
      onLogin()
      return
    }
    if (!selectedDate || !title.trim() || !school.trim() || !startTime || !endTime) {
      toast('Preencha oficina, horário e escola.')
      return
    }
    if (startTime >= endTime) {
      toast('O horário final precisa ser depois do horário inicial.')
      return
    }
    const duration = bookingDurationMinutes(startTime, endTime)
    if (title === SPACE_PRESENTATION_TITLE ? duration < 60 || duration > 120 : duration < 120) {
      toast(title === SPACE_PRESENTATION_TITLE
        ? 'A apresentação do espaço deve durar entre 1 e 2 horas.'
        : 'A reserva de uma oficina deve ter no mínimo 2 horas. A formação costuma durar cerca de 4 horas.')
      return
    }
    if (!Number.isInteger(Number(participantCount)) || Number(participantCount) < 1 || Number(participantCount) > 40) {
      toast('O número de pessoas deve ser entre 1 e 40.')
      return
    }

    setSaving(true)
    try {
      await requestWorkshopBooking({
        date: selectedDate,
        title: title.trim(),
        startTime,
        endTime,
        participantCount: Number(participantCount),
        school: school.trim(),
        notes: notes.trim(),
      })
      setTitle('')
      setSchool('')
      setNotes('')
      setParticipantCount('1')
      setSelectedDate('')
      toast('Solicitação enviada. O horário ficará pendente até a confirmação do administrador.')
    } catch (error) {
      toast(error.code === 'functions/already-exists'
        ? 'Este horário acabou de ser solicitado ou confirmado. Escolha outro período.'
        : `Não foi possível solicitar a oficina: ${error.message}`)
    } finally {
      setSaving(false)
    }
  }

  async function decideRequest(request, decision) {
    setBusyRequest(request.id)
    try {
      await decideWorkshopBooking(request.id, decision)
      const message = decision === 'approve'
        ? 'Oficina confirmada.'
        : decision === 'reject'
          ? 'Solicitação recusada; o horário foi liberado.'
          : 'Agendamento cancelado; o horário foi liberado.'
      toast(message)
    } catch (error) {
      toast(`Não foi possível atualizar o agendamento: ${error.message}`)
    } finally {
      setBusyRequest('')
    }
  }

  async function saveHours(event) {
    event.preventDefault()
    setHoursSaving(true)
    try {
      await updateWorkshopHours(hoursForm.weekdays, hoursForm.saturday)
      toast('Horários da agenda atualizados.')
    } catch (error) {
      toast(`Não foi possível salvar os horários: ${error.message}`)
    } finally {
      setHoursSaving(false)
    }
  }

  async function addOffering(event) {
    event.preventDefault()
    const offering = newOffering.trim()
    if (offering.length < 2 || offering.length > 100) {
      toast('Informe o nome da oficina com 2 a 100 caracteres.')
      return
    }
    if (settings.offerings.some(item => item.toLocaleLowerCase('pt-BR') === offering.toLocaleLowerCase('pt-BR'))) {
      toast('Essa oficina já está na lista.')
      return
    }
    if (settings.offerings.length >= 40) {
      toast('A lista pode ter até 40 oficinas.')
      return
    }

    setOfferingsSaving(true)
    try {
      await updateWorkshopOfferings([...settings.offerings, offering])
      setNewOffering('')
      toast('Oficina adicionada à lista.')
    } catch (error) {
      toast(`Não foi possível adicionar a oficina: ${error.message}`)
    } finally {
      setOfferingsSaving(false)
    }
  }

  async function removeOffering(offering) {
    if (settings.offerings.length <= 1) {
      toast('Mantenha pelo menos uma oficina oferecida.')
      return
    }
    setOfferingsSaving(true)
    try {
      await updateWorkshopOfferings(settings.offerings.filter(item => item !== offering))
      toast('Oficina removida da lista.')
    } catch (error) {
      toast(`Não foi possível remover a oficina: ${error.message}`)
    } finally {
      setOfferingsSaving(false)
    }
  }

  async function saveDateBlock(event) {
    event.preventDefault()
    if (!blockedDate) {
      toast('Escolha a data que deseja bloquear.')
      return
    }
    setBlockSaving(true)
    try {
      await setWorkshopDateBlock(blockedDate, true, blockReason.trim())
      setBlockedDate('')
      setBlockReason('')
      toast('Data bloqueada na agenda.')
    } catch (error) {
      toast(`Não foi possível bloquear a data: ${error.message}`)
    } finally {
      setBlockSaving(false)
    }
  }

  async function releaseDate(date) {
    setBlockSaving(true)
    try {
      await setWorkshopDateBlock(date, false)
      toast('Data liberada na agenda.')
    } catch (error) {
      toast(`Não foi possível liberar a data: ${error.message}`)
    } finally {
      setBlockSaving(false)
    }
  }

  return (
    <>
      <header className="workshop-hero mb-4">
        <div className="workshop-hero-copy">
          <span className="workshop-hero-eyebrow">AGENDA ESTEAMULAB</span>
          <h1>Planeje sua próxima oficina</h1>
          <p>Encontre um horário livre, envie sua proposta e acompanhe a confirmação da equipe.</p>
          {safeInstagramUrl && (
            <a className="workshop-instagram-link" href={safeInstagramUrl} target="_blank" rel="noopener noreferrer">
              Dúvidas? Fale com a gente pelo Instagram <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>
        <div className="workshop-hero-note">
          <span aria-hidden="true">01</span>
          <div><strong>Agendamento por horário</strong><small>Solicitações são confirmadas pelo administrador.</small></div>
        </div>
      </header>

      {loadIssue && <div className="alert alert-danger" role="alert">{loadIssue}</div>}

      <div className="workshop-main-grid">
        <section className="card workshop-calendar-card" aria-label="Calendário de oficinas">
          <div className="card-body">
            <div className="workshop-calendar-heading">
              <div>
                <span className="workshop-section-kicker">DISPONIBILIDADE</span>
                <h2 className="h5 mb-0 text-capitalize">
                  {new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(month)}
                </h2>
              </div>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="workshop-month-button"
                  aria-label="Mês anterior"
                  onClick={() => setMonth(current => new Date(current.getFullYear(), current.getMonth() - 1, 1))}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="workshop-month-button"
                  aria-label="Próximo mês"
                  onClick={() => setMonth(current => new Date(current.getFullYear(), current.getMonth() + 1, 1))}
                >
                  ›
                </button>
              </div>
            </div>

            {!scheduleReady || !settingsReady ? <LoadingState label="Carregando os dias e horários..." /> : (
              <div className="workshop-calendar-grid">
                {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(day => (
                  <div className="workshop-calendar-weekday" key={day}>{day}</div>
                ))}
                {cells.map(date => {
                  const key = dateKey(date)
                  const dayBookings = bookingsByDate.get(key) || []
                  const block = settings.blockedDates.find(item => item.date === key)
                  const dayHours = hoursForDate(key, settings)
                  const inMonth = date.getMonth() === month.getMonth()
                  const isPast = key < today()
                  const isClosed = !dayHours || Boolean(block)
                  const hasPending = dayBookings.some(booking => booking.status === 'pending')
                  const hasConfirmed = dayBookings.some(booking => booking.status === 'confirmed')
                  const stateClass = isClosed
                    ? 'is-closed'
                    : hasPending && hasConfirmed
                      ? 'is-mixed'
                      : hasPending
                        ? 'is-pending'
                        : hasConfirmed ? 'is-booked' : 'is-free'
                  const label = isPast
                    ? 'Data passada'
                    : block
                      ? 'Data bloqueada'
                      : !dayHours
                        ? 'Sem expediente'
                        : dayBookings.length
                          ? `${dayBookings.length} horário(s) reservado(s)`
                          : 'Disponível'
                  return (
                    <button
                      type="button"
                      className={`workshop-calendar-day ${stateClass} ${inMonth ? '' : 'is-outside'} ${selectedDate === key ? 'is-selected' : ''}`}
                      key={key}
                      disabled={!inMonth || isPast}
                      onClick={() => setSelectedDate(key)}
                      aria-label={`${displayDate(key)}: ${label}`}
                      aria-pressed={selectedDate === key}
                    >
                      <span className="workshop-day-number">{date.getDate()}</span>
                      <small>
                        {isPast ? 'Passou' : block ? 'Fechado' : !dayHours ? 'Fechado' : dayBookings.length ? `${dayBookings.length} reserva(s)` : 'Livre'}
                      </small>
                    </button>
                  )
                })}
              </div>
            )}

            <div className="workshop-calendar-legend" aria-label="Legenda">
              <span><i className="is-free" />Livre</span>
              <span><i className="is-pending" />Pendente</span>
              <span><i className="is-booked" />Com reserva</span>
              <span><i className="is-closed" />Fechado</span>
            </div>
            {settingsReady && (
              <p className="workshop-hours-summary mb-0">
                Seg–sex {settings.weekdays.start}–{settings.weekdays.end} · Sáb {settings.saturday.start}–{settings.saturday.end} · Dom fechado
              </p>
            )}
          </div>
        </section>

        <section className="card workshop-selection-card" ref={selectionRef}>
          <div className="card-body">
            <span className="workshop-section-kicker">AGENDAR HORÁRIO</span>
            {!selectedDate ? (
              <div className="workshop-selection-empty">
                <span className="workshop-selection-icon" aria-hidden="true">✦</span>
                <h2 className="h5">Escolha um dia</h2>
                <p className="text-muted mb-0">Selecione uma data para consultar os horários e fazer sua solicitação.</p>
              </div>
            ) : (
              <>
                <h2 className="workshop-selected-date">{displayDate(selectedDate)}</h2>
                {selectedBookings.length > 0 && (
                  <div className="workshop-day-bookings mb-3">
                    <span className="workshop-detail-heading">Horários já reservados</span>
                    {selectedBookings.map(booking => (
                      <div className={`workshop-booking-detail ${booking.status === 'pending' ? 'is-pending' : 'is-confirmed'}`} key={booking.id}>
                        <span className="workshop-detail-status">{requestTime(booking)} · {statusLabel(booking.status)}</span>
                        <strong>{booking.title}</strong>
                        <small>Responsável: {booking.responsible || 'não informado'}</small>
                      </div>
                    ))}
                  </div>
                )}

                {selectedBlock ? (
                  <div className="workshop-closed-note">
                    <strong>Data bloqueada</strong>
                    <span>{selectedBlock.reason || 'Indisponível para agendamentos.'}</span>
                  </div>
                ) : !selectedHours ? (
                  <div className="workshop-closed-note"><strong>Sem expediente</strong><span>Não são aceitos agendamentos aos domingos.</span></div>
                ) : !user ? (
                  <div className="workshop-selection-empty">
                    <span className="workshop-available-mark">Horário sujeito à disponibilidade</span>
                    <p className="text-muted">Entre para solicitar a oficina neste dia.</p>
                    <button type="button" className="btn btn-dark w-100" onClick={onLogin}>Entrar para solicitar</button>
                  </div>
                ) : isAdmin ? (
                  <div className="workshop-selection-empty">
                    <span className="workshop-available-mark">Expediente {selectedHours.start}–{selectedHours.end}</span>
                    <p className="text-muted mb-0">O administrador pode aprovar, recusar ou cancelar pedidos abaixo.</p>
                  </div>
                ) : (
                  <form className="workshop-booking-form" onSubmit={submitRequest}>
                    <div className="workshop-form-time-row">
                      <div>
                        <label className="form-label" htmlFor="workshop-start-time">Início</label>
                        <input id="workshop-start-time" className="form-control" type="time" min={selectedHours.start} max={selectedHours.end} value={startTime} onChange={event => {
                          const nextStart = event.target.value
                          setStartTime(nextStart)
                          setEndTime(defaultEndTime(nextStart, selectedHours, title))
                        }} required />
                      </div>
                      <div>
                        <label className="form-label" htmlFor="workshop-end-time">Fim</label>
                        <input id="workshop-end-time" className="form-control" type="time" min={addMinutesToTime(startTime, title === SPACE_PRESENTATION_TITLE ? 60 : 120)} max={selectedHours.end} value={endTime} onChange={event => setEndTime(event.target.value)} required />
                      </div>
                    </div>
                    <label className="form-label" htmlFor="workshop-title">Oficina oferecida</label>
                    <select id="workshop-title" className="form-select workshop-title-input" value={title} onChange={event => {
                      const nextTitle = event.target.value
                      setTitle(nextTitle)
                      setEndTime(defaultEndTime(startTime, selectedHours, nextTitle))
                    }} required>
                      <option value="">Selecione uma oficina</option>
                      {settings.offerings
                        .filter(offering => offering.toLocaleLowerCase('pt-BR') !== SPACE_PRESENTATION_TITLE.toLocaleLowerCase('pt-BR'))
                        .map(offering => <option key={offering} value={offering}>{offering}</option>)}
                      <option value={SPACE_PRESENTATION_TITLE}>{SPACE_PRESENTATION_TITLE} (1 a 2 horas)</option>
                    </select>
                    <p className="small text-muted mb-2">
                      Oficinas: mínimo de 2 horas (formações costumam durar cerca de 4 horas). Apresentação do espaço: de 1 a 2 horas.
                    </p>
                    <div className="workshop-form-time-row">
                      <div>
                        <label className="form-label" htmlFor="workshop-participants">Número de pessoas</label>
                        <input id="workshop-participants" className="form-control" type="number" min="1" max="40" step="1" value={participantCount} onChange={event => setParticipantCount(event.target.value)} required />
                      </div>
                      <div>
                        <label className="form-label" htmlFor="workshop-school">Escola</label>
                        <input id="workshop-school" className="form-control" value={school} onChange={event => setSchool(event.target.value)} maxLength={120} required placeholder="Nome da escola" />
                      </div>
                    </div>
                    <label className="form-label" htmlFor="workshop-notes">Outras informações <span className="text-muted">(opcional)</span></label>
                    <textarea id="workshop-notes" className="form-control workshop-notes-input" rows="3" maxLength={1000} value={notes} onChange={event => setNotes(event.target.value)} placeholder="Conte algo importante sobre a oficina..." />
                    <p className="small text-muted mt-3">
                      Responsável: <strong>{user.nome}</strong>. O pedido segura esse intervalo enquanto aguarda aprovação.
                    </p>
                    <button className="btn btn-dark w-100" disabled={saving}>
                      {saving ? 'Enviando...' : 'Solicitar horário'}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {user && !requestsReady && <LoadingState label="Carregando solicitações de oficinas..." />}

      {user && requestsReady && !isAdmin && requests.length > 0 && (
        <section className="card workshop-admin-card mb-4">
          <div className="card-body">
            <span className="workshop-section-kicker">ACOMPANHAMENTO</span>
            <h2 className="h5">Minhas solicitações</h2>
            <div className="list-group list-group-flush">
              {sortedRequests.map(request => (
                <div className="list-group-item workshop-request-row" key={request.id}>
                  <div><strong>{request.title}</strong><div className="small text-muted">{displayDate(request.date)} · {requestTime(request)}</div></div>
                  <span className={`workshop-status-pill is-${request.status}`}>{statusLabel(request.status)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {isAdmin && requestsReady && (
        <section className="card workshop-admin-card mb-4">
          <div className="card-body">
            <span className="workshop-section-kicker">PAINEL ADMINISTRATIVO</span>
            <h2 className="h5">Solicitações pendentes <span className="badge rounded-pill text-bg-warning">{pendingRequests.length}</span></h2>
            {pendingRequests.length === 0 ? <p className="text-muted mb-0">Não há solicitações aguardando aprovação.</p> : (
              <div className="workshop-request-list">
                {pendingRequests.map(request => (
                  <article className="workshop-request-card" key={request.id}>
                    <div className="workshop-request-card-heading">
                      <div><span className="workshop-status-pill is-pending">Aguardando</span><h3>{request.title}</h3></div>
                      <span className="workshop-request-time">{displayDate(request.date)}<strong>{requestTime(request)}</strong></span>
                    </div>
                    <div className="workshop-request-facts">
                      <span><small>Responsável</small><strong>{request.requesterName || 'Não informado'}</strong></span>
                      <span><small>Escola</small><strong>{request.school || 'Não informada'}</strong></span>
                      <span><small>Participantes</small><strong>{request.participantCount ?? '—'}</strong></span>
                      <span><small>E-mail da conta</small><strong>{request.requesterEmail || 'Não informado'}</strong></span>
                    </div>
                    {request.notes && <p className="workshop-request-notes">{request.notes}</p>}
                    <div className="d-flex gap-2 justify-content-end">
                      <button type="button" className="btn btn-sm btn-success" disabled={busyRequest === request.id} onClick={() => decideRequest(request, 'approve')}>Aprovar</button>
                      <button type="button" className="btn btn-sm btn-outline-danger" disabled={busyRequest === request.id} onClick={() => decideRequest(request, 'reject')}>Recusar</button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <h2 className="h5 mt-4">Horários confirmados</h2>
            {confirmedRequests.length === 0 ? <p className="text-muted mb-0">Nenhuma oficina confirmada.</p> : (
              <div className="workshop-request-list">
                {confirmedRequests.map(request => (
                  <article className="workshop-request-card workshop-request-card-confirmed" key={request.id}>
                    <div className="workshop-request-card-heading">
                      <div><span className="workshop-status-pill is-confirmed">Confirmado</span><h3>{request.title}</h3></div>
                      <span className="workshop-request-time">{displayDate(request.date)}<strong>{requestTime(request)}</strong></span>
                    </div>
                    <div className="workshop-request-facts">
                      <span><small>Responsável</small><strong>{request.requesterName || 'Não informado'}</strong></span>
                      <span><small>Escola</small><strong>{request.school || 'Não informada'}</strong></span>
                      <span><small>Participantes</small><strong>{request.participantCount ?? '—'}</strong></span>
                    </div>
                    <button type="button" className="btn btn-sm btn-outline-danger mt-3" disabled={busyRequest === request.id} onClick={() => decideRequest(request, 'cancel')}>Cancelar agendamento</button>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {isAdmin && settingsReady && (
        <section className="card workshop-admin-card mb-4">
          <div className="card-body">
            <span className="workshop-section-kicker">CONFIGURAÇÕES</span>
            <h2 className="h5">Administrar dias e horários</h2>
            <form className="workshop-settings-form" onSubmit={saveHours}>
              <div className="workshop-settings-hours">
                <fieldset>
                  <legend>Segunda a sexta</legend>
                  <div className="workshop-form-time-row">
                    <label>Abre<input className="form-control" type="time" value={hoursForm.weekdays.start} onChange={event => setHoursForm(current => ({ ...current, weekdays: { ...current.weekdays, start: event.target.value } }))} required /></label>
                    <label>Fecha<input className="form-control" type="time" value={hoursForm.weekdays.end} onChange={event => setHoursForm(current => ({ ...current, weekdays: { ...current.weekdays, end: event.target.value } }))} required /></label>
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Sábado à tarde</legend>
                  <div className="workshop-form-time-row">
                    <label>Abre (a partir das 12h)<input className="form-control" type="time" min="12:00" value={hoursForm.saturday.start} onChange={event => setHoursForm(current => ({ ...current, saturday: { ...current.saturday, start: event.target.value } }))} required /></label>
                    <label>Fecha<input className="form-control" type="time" value={hoursForm.saturday.end} onChange={event => setHoursForm(current => ({ ...current, saturday: { ...current.saturday, end: event.target.value } }))} required /></label>
                  </div>
                </fieldset>
                <div className="workshop-sunday-closed"><strong>Domingo</strong><span>Fechado</span></div>
              </div>
              <button className="btn btn-dark" disabled={hoursSaving}>{hoursSaving ? 'Salvando...' : 'Salvar horários'}</button>
            </form>

            <section className="workshop-offerings-panel mt-4" aria-labelledby="workshop-offerings-heading">
              <div className="workshop-offerings-heading">
                <div>
                  <span className="workshop-section-kicker">CATÁLOGO DE ATIVIDADES</span>
                  <h3 className="h5 mb-1" id="workshop-offerings-heading">Oficinas oferecidas</h3>
                  <p className="small text-muted mb-0">Estas opções aparecem para as pessoas ao solicitar um horário.</p>
                </div>
                <span className="workshop-offerings-count">{settings.offerings.length}/40</span>
              </div>

              <form className="workshop-offering-add" onSubmit={addOffering}>
                <label className="visually-hidden" htmlFor="workshop-new-offering">Nome da nova oficina</label>
                <input
                  id="workshop-new-offering"
                  className="form-control"
                  value={newOffering}
                  onChange={event => setNewOffering(event.target.value)}
                  maxLength={100}
                  placeholder="Nome da nova oficina"
                  required
                />
                <button className="btn btn-dark" disabled={offeringsSaving || !newOffering.trim() || settings.offerings.length >= 40}>
                  {offeringsSaving ? 'Salvando...' : 'Adicionar'}
                </button>
              </form>

              <div className="workshop-offerings-list">
                {settings.offerings.map((offering, index) => (
                  <div className="workshop-offering-item" key={offering}>
                    <span className="workshop-offering-index">{String(index + 1).padStart(2, '0')}</span>
                    <strong>{offering}</strong>
                    <button
                      type="button"
                      className="workshop-offering-remove"
                      aria-label={`Remover ${offering}`}
                      title={`Remover ${offering}`}
                      disabled={offeringsSaving || settings.offerings.length <= 1}
                      onClick={() => removeOffering(offering)}
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <hr className="my-4" />
            <h3 className="h6">Bloquear ou liberar uma data</h3>
            <form className="workshop-block-date-form" onSubmit={saveDateBlock}>
              <label>Data<input className="form-control" type="date" min={today()} value={blockedDate} onChange={event => setBlockedDate(event.target.value)} required /></label>
              <label>Motivo (opcional)<input className="form-control" value={blockReason} onChange={event => setBlockReason(event.target.value)} maxLength={120} placeholder="Feriado, evento interno..." /></label>
              <button className="btn btn-outline-danger" disabled={blockSaving}>{blockSaving ? 'Salvando...' : 'Bloquear data'}</button>
            </form>
            {settings.blockedDates.length > 0 && (
              <div className="workshop-blocked-dates">
                <h3 className="h6">Datas bloqueadas</h3>
                {settings.blockedDates
                  .slice()
                  .sort((left, right) => left.date.localeCompare(right.date))
                  .map(item => (
                    <div className="workshop-blocked-date" key={item.date}>
                      <span><strong>{displayDate(item.date)}</strong>{item.reason && <small>{item.reason}</small>}</span>
                      <button type="button" className="btn btn-sm btn-outline-success" disabled={blockSaving} onClick={() => releaseDate(item.date)}>Liberar</button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </section>
      )}
    </>
  )
}
