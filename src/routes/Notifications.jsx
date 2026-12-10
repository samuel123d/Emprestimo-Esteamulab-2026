import { useEffect, useMemo, useState } from 'react'
import { collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore'
import { firestore } from '../services/firebase.js'

function notificationDate(value) {
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : null
  if (!date || Number.isNaN(date.getTime())) return 'Data não informada'
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export default function Notifications({ user, toast }) {
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [issue, setIssue] = useState('')
  const [busyNotification, setBusyNotification] = useState('')
  const [clearingRead, setClearingRead] = useState(false)

  useEffect(() => {
    setLoading(true)
    const source = query(
      collection(firestore, 'userNotifications'),
      where('userId', '==', user.id),
    )
    return onSnapshot(source, snapshot => {
      setNotifications(snapshot.docs.map(item => ({ id: item.id, ...item.data() })))
      setIssue('')
      setLoading(false)
    }, error => {
      setIssue(`Não foi possível carregar as notificações: ${error.message}`)
      setLoading(false)
    })
  }, [user.id])

  const sortedNotifications = useMemo(() => [...notifications].sort((left, right) => {
    const getMillis = value => typeof value?.toMillis === 'function' ? value.toMillis() : 0
    return getMillis(right.createdAt) - getMillis(left.createdAt)
  }), [notifications])
  const readNotifications = notifications.filter(notification => notification.read)

  async function markAsRead(notification) {
    if (notification.read) return
    setBusyNotification(notification.id)
    try {
      await updateDoc(doc(firestore, 'userNotifications', notification.id), { read: true })
      toast('Notificação marcada como lida.')
    } catch (error) {
      toast(`Não foi possível atualizar a notificação: ${error.message}`)
    } finally {
      setBusyNotification('')
    }
  }

  async function removeNotification(notification) {
    setBusyNotification(notification.id)
    try {
      await deleteDoc(doc(firestore, 'userNotifications', notification.id))
      toast('Notificação apagada.')
    } catch (error) {
      toast(`Não foi possível apagar a notificação: ${error.message}`)
    } finally {
      setBusyNotification('')
    }
  }

  async function removeReadNotifications() {
    if (!readNotifications.length) return
    setClearingRead(true)
    try {
      await Promise.all(readNotifications.map(notification =>
        deleteDoc(doc(firestore, 'userNotifications', notification.id)),
      ))
      toast('Notificações lidas apagadas.')
    } catch (error) {
      toast(`Não foi possível apagar todas as notificações lidas: ${error.message}`)
    } finally {
      setClearingRead(false)
    }
  }

  return (
    <main className="container pb-5 app-content notification-page" style={{ maxWidth: 900 }}>
      <header className="notification-page-heading">
        <div>
          <span className="workshop-section-kicker">CENTRAL DE AVISOS</span>
          <h1 className="h3 mb-1">Notificações</h1>
          <p className="text-muted mb-0">Novidades do ESTEAMULAB e atualizações das suas solicitações.</p>
        </div>
        <button
          type="button"
          className="btn btn-outline-secondary"
          onClick={removeReadNotifications}
          disabled={clearingRead || readNotifications.length === 0}
        >
          {clearingRead ? 'Apagando...' : 'Apagar notificações lidas'}
        </button>
      </header>

      {issue && <div className="alert alert-danger" role="alert">{issue}</div>}
      {loading && <div className="alert alert-light" role="status">Carregando notificações...</div>}
      {!loading && !issue && sortedNotifications.length === 0 && (
        <div className="card notification-empty">
          <div className="card-body">
            <strong>Você está em dia!</strong>
            <p className="text-muted mb-0">Suas notificações aparecerão aqui.</p>
          </div>
        </div>
      )}

      <div className="notification-list">
        {sortedNotifications.map(notification => (
          <article className={`card notification-item ${notification.read ? '' : 'is-unread'}`} key={notification.id}>
            <div className="card-body">
              <div className="notification-copy">
                <div className="notification-title-row">
                  <h2 className="h6 mb-0">{notification.title || 'Notificação'}</h2>
                  {!notification.read && <span className="notification-unread-label">Nova</span>}
                </div>
                <p>{notification.message || ''}</p>
                <time>{notificationDate(notification.createdAt)}</time>
              </div>
              <div className="notification-actions">
                {!notification.read && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary"
                    onClick={() => markAsRead(notification)}
                    disabled={busyNotification === notification.id}
                  >
                    Marcar como lida
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger"
                  onClick={() => removeNotification(notification)}
                  disabled={busyNotification === notification.id}
                >
                  Apagar
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}
