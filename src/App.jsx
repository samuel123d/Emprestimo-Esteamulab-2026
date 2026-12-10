// Componente principal: controla sessão, perfil, dados compartilhados e telas.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Analytics } from '@vercel/analytics/react'
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore'
import { firestore } from './services/firebase.js'
import { ensureUserProfile, logoutUser, watchAuth } from './services/authService.js'
import { notifyUserMessages } from './services/profileService.js'
import { startPresence } from './services/presenceService.js'
import { isUserProfileComplete } from './utils/userProfile.js'
import { persistDbChanges, subscribeToAppData, syncItemAvailability } from './services/dataService.js'
import Auth from './routes/Auth.jsx'
import Admin from './routes/Admin.jsx'
import { Meus, Pedir } from './routes/User.jsx'
import Navbar from './components/Navbar.jsx'
import Footer from './components/Footer.jsx'
import LoadingState from './components/LoadingState.jsx'
import Photo from './components/Photo.jsx'
import InstitutionalHome from './components/InstitutionalHome.jsx'
import InstitutionalLibrary from './components/InstitutionalLibrary.jsx'
import InstitutionalLoans from './components/InstitutionalLoans.jsx'
import SiteAdmin from './routes/SiteAdmin.jsx'
import LibraryPortal from './routes/LibraryPortal.jsx'
import WorkshopScheduler from './routes/WorkshopScheduler.jsx'
import UserProfile from './routes/UserProfile.jsx'
import Notifications from './routes/Notifications.jsx'
import CookieConsent from './components/CookieConsent.jsx'
import { localConsentKey, parseLocalConsent, PRIVACY_POLICY_VERSION } from './utils/privacyConsent.js'
import { DEFAULT_SITE_CONTENT, saveSiteContent, subscribeToSiteContent } from './services/siteContentService.js'

// Valores iniciais exibidos enquanto as coleções do Firestore carregam.
const EMPTY_DB = {
  items: [],
  loans: [],
  availability: [],
  books: [],
  bookLoans: [],
  bookAvailability: [],
  users: [],
  cfg: { diasAviso: 1, maxDias: 30 },
}

function isDisabledUser(profile) {
  return profile?.role === 'user'
    && Boolean(profile.accountStatus)
    && profile.accountStatus !== 'active'
}

export default function App() {
  const [authUser, setAuthUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  const [analyticsConsent, setAnalyticsConsent] = useState(null)
  const [privacyConsentReady, setPrivacyConsentReady] = useState(false)
  const [cookieSettingsOpen, setCookieSettingsOpen] = useState(false)
  const [savingCookieChoice, setSavingCookieChoice] = useState(false)
  const [db, setDb] = useState(EMPTY_DB)
  const [siteContent, setSiteContent] = useState(DEFAULT_SITE_CONTENT)
  const [siteContentLoading, setSiteContentLoading] = useState(true)
  const [siteContentIssue, setSiteContentIssue] = useState(null)
  const [loadedHeroPhotoUrl, setLoadedHeroPhotoUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState('home')
  const [view, setView] = useState('pedir')
  const [message, setMessage] = useState('')
  const [repairingProfile, setRepairingProfile] = useState(false)
  const [profileIssue, setProfileIssue] = useState(null)
  const [creatorEgg, setCreatorEgg] = useState(false)
  const dbRef = useRef(EMPTY_DB)
  const syncedLoansRef = useRef('')
  const toastTimerRef = useRef(null)
  const authDestinationRef = useRef(null)
  const profileReminderAttemptedRef = useRef('')
  const firstHeroPhotoUrl = siteContent.heroPhotos[0]?.photoUrl || ''
  const waitingForHeroPhoto = Boolean(
    firstHeroPhotoUrl
    && !siteContentIssue
    && loadedHeroPhotoUrl !== firstHeroPhotoUrl,
  )

  // Acompanha login e logout feitos pelo Firebase Authentication.
  useEffect(() => {
    let previousUid = null
    return watchAuth(user => {
      if ((user?.uid || null) !== previousUid) {
        previousUid = user?.uid || null
        setAnalyticsConsent(null)
        setPrivacyConsentReady(false)
        setCookieSettingsOpen(false)
      }
      setAuthUser(user)
      setProfile(null)
      setProfileIssue(null)
      setLoading(Boolean(user))
      setMessage('')
      if (!user) {
        profileReminderAttemptedRef.current = ''
        dbRef.current = EMPTY_DB
        setDb(EMPTY_DB)
      }
    })
  }, [])

  useEffect(() => subscribeToSiteContent(
    content => {
      setSiteContent(content)
      setSiteContentIssue(null)
      setSiteContentLoading(false)
    },
    issue => {
      setSiteContentIssue(issue)
      setSiteContentLoading(false)
    },
  ), [])

  useEffect(() => {
    if (siteContentLoading || siteContentIssue || !firstHeroPhotoUrl) return undefined

    let active = true
    const image = new window.Image()
    const markReady = () => {
      if (active) setLoadedHeroPhotoUrl(firstHeroPhotoUrl)
    }

    image.onload = markReady
    image.onerror = markReady
    image.src = firstHeroPhotoUrl

    return () => {
      active = false
      image.onload = null
      image.onerror = null
    }
  }, [firstHeroPhotoUrl, siteContentIssue, siteContentLoading])

  useEffect(() => {
    if (page === 'auth' && authUser && (!loading || profile)) {
      setPage(authDestinationRef.current || 'loans')
      authDestinationRef.current = null
    }
  }, [authUser, loading, page, profile])

  // Lê o papel da conta no Firestore; o usuário não pode alterar o próprio papel.
  useEffect(() => {
    if (!authUser) return undefined
    return onSnapshot(doc(firestore, 'users', authUser.uid), snapshot => {
      if (!snapshot.exists()) {
        setProfile(null)
        setProfileIssue('missing')
        setLoading(false)
        return
      }

      const data = snapshot.data()
      if (!['user', 'admin'].includes(data.role)) {
        setProfile(null)
        setProfileIssue('invalid-role')
        setLoading(false)
        return
      }
      setProfileIssue(null)
      setProfile({
        id: authUser.uid,
        ...data,
        photoUrl: data.photoUrl || authUser.photoURL || '',
        nome: data.name,
        contato: data.email,
      })
    }, error => {
      setProfileIssue(error.code || 'read-error')
      setMessage(`Não foi possível carregar seu perfil: ${error.message}`)
      setLoading(false)
    })
  }, [authUser])

  useEffect(() => {
    setPrivacyConsentReady(false)
    let choice = null
    if (
      profile?.privacyConsent?.version === PRIVACY_POLICY_VERSION
      && typeof profile.privacyConsent.analytics === 'boolean'
    ) {
      choice = profile.privacyConsent.analytics
    } else {
      try {
        const key = localConsentKey(profile?.id || authUser?.uid)
        choice = parseLocalConsent(window.localStorage.getItem(key))
      } catch (error) {
        console.error('Não foi possível ler a preferência de privacidade.', error)
      }
    }
    setAnalyticsConsent(choice)
    setPrivacyConsentReady(true)
  }, [authUser, profile?.id, profile?.privacyConsent])

  useEffect(() => {
    if (!profile?.id) return undefined
    if (isDisabledUser(profile)) return undefined
    return startPresence(profile.id, error => {
      console.error('Não foi possível atualizar a presença no Realtime Database.', error)
      setMessage(`Não foi possível atualizar sua presença: ${error.message}`)
    })
  }, [profile?.accountStatus, profile?.id])

  useEffect(() => {
    if (!profile?.id) {
      setUnreadNotifications(0)
      return undefined
    }
    const source = query(
      collection(firestore, 'userNotifications'),
      where('userId', '==', profile.id),
    )
    return onSnapshot(source, snapshot => {
      setUnreadNotifications(snapshot.docs.filter(item => !item.data().read).length)
    }, error => {
      console.error('Não foi possível carregar a contagem de notificações.', error)
      setMessage(`Não foi possível carregar as notificações: ${error.message}`)
    })
  }, [profile?.id])

  useEffect(() => {
    if (
      !['user', 'admin'].includes(profile?.role)
      || !authUser
      || profileReminderAttemptedRef.current === authUser.uid
    ) return

    profileReminderAttemptedRef.current = authUser.uid
    notifyUserMessages().catch(error => {
      console.error('Não foi possível solicitar os comunicados pelo Apps Script.', error)
      setMessage('Não foi possível acessar o serviço de e-mail. Você ainda pode acompanhar as novidades e atualizar seu perfil pelo site.')
    })
  }, [authUser, profile?.id, profile?.role])

  // Assina apenas os dados permitidos para o papel atual e recebe atualizações em tempo real.
  useEffect(() => {
    if (!authUser || !profile) return undefined
    if (isDisabledUser(profile)) {
      setLoading(false)
      return undefined
    }
    setLoading(true)
    const unsubscribe = subscribeToAppData({
      uid: authUser.uid,
      isAdmin: profile.role === 'admin',
      onChange: next => {
        dbRef.current = next
        setDb(next)
        setLoading(!next.ready.all)
        if (profile.role === 'admin' && next.ready.all) {
          const serializedLoans = JSON.stringify([next.items, next.loans])
          if (serializedLoans !== syncedLoansRef.current) {
            syncedLoansRef.current = serializedLoans
            syncItemAvailability(next.loans, next.items).catch(error => {
              syncedLoansRef.current = ''
              setMessage(`Não foi possível sincronizar a disponibilidade: ${error.message}`)
            })
          }
        }
      },
      onError: error => {
        const permissionDenied = error.cause?.code === 'permission-denied'
        setMessage(permissionDenied
          ? `A leitura foi bloqueada em ${error.message}. Publique as regras atualizadas com: firebase deploy --only firestore:rules --project emprestimo-2026`
          : `Erro ao sincronizar dados: ${error.message}`)
        setLoading(false)
      },
    })
    return unsubscribe
  }, [authUser, profile])

  // Atualiza o estado da interface e grava somente as mudanças no Firestore.
  const update = useCallback(change => {
    const previous = dbRef.current
    const next = structuredClone(previous)
    change(next)
    dbRef.current = next
    setDb(next)
    persistDbChanges(previous, next).catch(error => {
      setMessage(`Não foi possível salvar: ${error.message}`)
    })
  }, [])

  // Exibe uma mensagem temporária para confirmar ações ou informar erros.
  const toast = useCallback(text => {
    window.clearTimeout(toastTimerRef.current)
    setMessage(text)
    toastTimerRef.current = window.setTimeout(() => setMessage(''), 3500)
  }, [])

  function playCreatorJingle() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if (!AudioContextClass) return
    const audio = new AudioContextClass()
    const notes = [587.33, 392, 659.25, 783.99, 523.25]
    let start = audio.currentTime
    notes.forEach((frequency, index) => {
      const oscillator = audio.createOscillator()
      const volume = audio.createGain()
      const length = index === notes.length - 1 ? 0.32 : 0.16
      oscillator.type = index % 2 ? 'square' : 'triangle'
      oscillator.frequency.setValueAtTime(frequency * 1.12, start)
      oscillator.frequency.exponentialRampToValueAtTime(frequency, start + 0.07)
      volume.gain.setValueAtTime(0.0001, start)
      volume.gain.exponentialRampToValueAtTime(0.11, start + 0.025)
      volume.gain.exponentialRampToValueAtTime(0.0001, start + length)
      oscillator.connect(volume); volume.connect(audio.destination)
      oscillator.start(start); oscillator.stop(start + length + 0.02)
      start += length + 0.035
    })
    const boing = audio.createOscillator()
    const boingVolume = audio.createGain()
    boing.type = 'sine'
    boing.frequency.setValueAtTime(240, start)
    boing.frequency.exponentialRampToValueAtTime(85, start + 0.36)
    boingVolume.gain.setValueAtTime(0.0001, start)
    boingVolume.gain.exponentialRampToValueAtTime(0.12, start + 0.02)
    boingVolume.gain.exponentialRampToValueAtTime(0.0001, start + 0.38)
    boing.connect(boingVolume); boingVolume.connect(audio.destination)
    boing.start(start); boing.stop(start + 0.4)
    window.setTimeout(() => audio.close().catch(() => {}), 1800)
  }

  const surpriseCreator = useCallback(() => {
    setCreatorEgg(true)
    playCreatorJingle()
  }, [])

  // Repara um perfil ausente sempre com o papel comum; o Firestore valida a criação.
  async function repairProfile() {
    if (!authUser) return
    setRepairingProfile(true)
    try {
      await ensureUserProfile(authUser)
      toast('Perfil criado. Carregando o aplicativo...')
    } catch (error) {
      const detail = error.code === 'permission-denied'
        ? 'O Firestore negou a criação. Confira se o banco existe e publique firestore.rules.'
        : `Não foi possível criar o perfil: ${error.message}`
      setMessage(detail)
    } finally {
      setRepairingProfile(false)
    }
  }

  // Encerra a sessão para permitir que a pessoa volte à tela de entrada.
  async function returnToLogin() {
    try {
      await logoutUser()
    } catch (error) {
      setMessage(`Não foi possível sair: ${error.message}`)
    }
  }

  async function saveCookieChoice(analytics) {
    setSavingCookieChoice(true)
    const userId = profile?.id || authUser?.uid
    const key = localConsentKey(userId)
    const localChoice = JSON.stringify({
      version: PRIVACY_POLICY_VERSION,
      analytics,
    })
    try {
      if (profile?.id) {
        try {
          await updateDoc(doc(firestore, 'users', profile.id), {
            privacyConsent: {
              version: PRIVACY_POLICY_VERSION,
              analytics,
              updatedAt: serverTimestamp(),
            },
          })
        } catch (error) {
          try {
            window.localStorage.setItem(key, localChoice)
          } catch (storageError) {
            throw new Error(`${error.message} Também não foi possível salvar neste navegador: ${storageError.message}`)
          }
          setMessage('A preferência foi salva neste navegador, mas não sincronizada com seu perfil.')
        }
      } else {
        window.localStorage.setItem(key, localChoice)
      }
      setAnalyticsConsent(analytics)
      setPrivacyConsentReady(true)
      setCookieSettingsOpen(false)
    } catch (error) {
      setMessage(`Não foi possível salvar sua preferência: ${error.message}`)
    } finally {
      setSavingCookieChoice(false)
    }
  }

  function navigate(destination) {
    if (destination === 'auth') authDestinationRef.current = null
    setPage(destination)
  }

  function requestLogin(destination) {
    authDestinationRef.current = destination
    setPage('auth')
  }

  // Aguarda a validação da sessão, do perfil e das permissões antes de mostrar a tela.
  if (loading || siteContentLoading || waitingForHeroPhoto) {
    return <LoadingState fullScreen label="Preparando suas descobertas..." />
  }

  const props = { db, update, toast, user: profile }

  return (
    <>
      <Navbar
        profile={profile}
        page={page}
        onNavigate={navigate}
        onLogout={logoutUser}
        unreadNotifications={unreadNotifications}
      />

      {profile?.role === 'user' && !isUserProfileComplete(profile) && page !== 'profile' && (
        <div className="container app-content">
          <div className="alert alert-warning profile-completion-notice" role="status">
            <div>
              <strong>Complete seu cadastro</strong>
              <span>Informe seu nome completo e celular para manter seus dados atualizados.</span>
            </div>
            <button type="button" className="btn btn-sm btn-dark" onClick={() => navigate('profile')}>
              Atualizar meus dados
            </button>
          </div>
        </div>
      )}

      {page === 'profile' && profile ? (
        <UserProfile profile={profile} authUser={authUser} toast={toast} />
      ) : page === 'notifications' && profile ? (
        <Notifications user={profile} toast={toast} />
      ) : isDisabledUser(profile) && page !== 'notifications' ? (
        <main className="container app-content py-5" style={{ maxWidth: 760 }}>
          <div className="alert alert-danger" role="alert">
            <h1 className="h4">Acesso à conta desativado</h1>
            <p className="mb-3">Sua conta foi desativada pela administração. O histórico de empréstimos foi preservado. Consulte suas notificações ou entre em contato com a equipe do ESTEAMULAB.</p>
            <div className="d-flex flex-wrap gap-2">
              <button className="btn btn-outline-dark" type="button" onClick={() => navigate('notifications')}>Ver notificações</button>
              <button className="btn btn-dark" type="button" onClick={returnToLogin}>Sair</button>
            </div>
          </div>
        </main>
      ) : page === 'site-admin' && profile?.role === 'admin' ? (
        <SiteAdmin content={siteContent} issue={siteContentIssue} onSave={saveSiteContent} toast={toast} db={db} />
      ) : page === 'home' ? (
        <InstitutionalHome
          onExplore={() => navigate('loans')}
          onLibrary={() => navigate('library')}
          onSchedule={() => navigate('workshops')}
          content={siteContent}
          photosLoading={siteContentLoading}
          photosError={Boolean(siteContentIssue)}
        />
      ) : page === 'auth' ? (
        <main className="auth-page">
          {!authUser && <Auth toast={toast} onCreatorClick={surpriseCreator} />}
        </main>
      ) : page === 'loans' && !authUser ? (
        <InstitutionalLoans onNavigate={navigate} onLogin={() => requestLogin('loans')} />
      ) : page === 'library' && profile ? (
        <main className="container pb-5 app-content library-portal" style={{ maxWidth: 1100 }}>
          <LibraryPortal db={db} toast={toast} user={profile} isAdmin={profile.role === 'admin'} />
        </main>
      ) : page === 'library' && !authUser ? (
        <InstitutionalLibrary onNavigate={navigate} onLogin={() => requestLogin('library')} content={siteContent} />
      ) : page === 'workshops' && (!authUser || profile) ? (
        <main className="container pb-5 app-content" style={{ maxWidth: 1100 }}>
          <WorkshopScheduler
            user={profile}
            isAdmin={profile?.role === 'admin'}
            onLogin={() => requestLogin('workshops')}
            toast={toast}
            instagramUrl={siteContent.instagramUrl}
          />
        </main>
      ) : (
        <main className="container pb-5 app-content" style={{ maxWidth: 960 }}>
          {authUser && !profile && (
            <div className="alert alert-danger">
              <p className="mb-2">
                {profileIssue === 'missing'
                  ? 'A conta existe no Authentication, mas falta o perfil correspondente no Firestore.'
                  : profileIssue === 'invalid-role'
                    ? 'O perfil existe, mas o campo role precisa ser user ou admin.'
                    : 'Não foi possível ler o perfil no Firestore. Confira as regras e o documento da conta.'}
              </p>
              <p className="small mb-2">No Firestore, o documento precisa estar em <code>users/{authUser.uid}</code>. Conta: {authUser.email || 'sem e-mail'}.</p>
              {profileIssue === 'permission-denied' && <p className="small mb-2">A leitura foi bloqueada pelas regras. Publique as regras atualizadas do arquivo <code>firestore.rules</code>.</p>}
              <div className="d-flex flex-wrap gap-2">
                {profileIssue === 'missing' && (
                  <button className="btn btn-sm btn-danger" onClick={repairProfile} disabled={repairingProfile}>
                    {repairingProfile ? 'Tentando...' : 'Criar perfil comum de usuário'}
                  </button>
                )}
                <button className="btn btn-sm btn-outline-dark" onClick={returnToLogin}>
                  Voltar para o login
                </button>
              </div>
            </div>
          )}
          {profile?.role === 'admin' && <Admin {...props} />}
          {profile?.role === 'user' && (
            <>
              <ul className="nav nav-pills mb-4">
                {[
                  ['pedir', 'Pedir empréstimo'],
                  ['meus', 'Meus empréstimos'],
                ].map(([key, label]) => (
                  <li className="nav-item" key={key}>
                    <button className={`nav-link ${view === key ? 'active' : ''}`} onClick={() => setView(key)}>
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
              {view === 'pedir' ? <Pedir {...props} /> : <Meus {...props} />}
            </>
          )}
        </main>
      )}

      <Footer
        profile={profile}
        showPartners={page !== 'auth'}
        onManageCookies={() => setCookieSettingsOpen(true)}
      />
      <CookieConsent
        analyticsConsent={analyticsConsent}
        ready={privacyConsentReady}
        settingsOpen={cookieSettingsOpen}
        saving={savingCookieChoice}
        onSave={saveCookieChoice}
        onClose={() => setCookieSettingsOpen(false)}
      />
      {privacyConsentReady && analyticsConsent === true && <Analytics />}

      {creatorEgg && <div className="creator-egg-backdrop" role="presentation">
        <section className="creator-egg" role="dialog" aria-modal="true" aria-labelledby="creator-egg-title">
          <button className="creator-egg-close" type="button" aria-label="Fechar surpresa" onClick={() => setCreatorEgg(false)}>×</button>
          <div className="egg-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <i key={index} style={{ '--left': `${index * 5.55}%`, '--duration': `${1.6 + index % 5 * 0.25}s`, '--delay': `${index % 7 * -0.4}s` }} />)}</div>
          <img className="egg-cashew" src="/caju-favicon.png" alt="" />
          <Photo
            className="egg-portrait-image"
            wrapperClassName="egg-portrait"
            src="/creator/samuel.webp"
            alt="Samuel, criador do ESTEAMULAB"
          />
          <span className="egg-kicker">SEGREDO DESBLOQUEADO</span>
          <h2 id="creator-egg-title">O criador apareceu!</h2>
          <p>Samuel Anderson Machado Lopes<br /><strong>Gênio do empréstimo. Lenda do caju.</strong></p>
          <span className="egg-jingle-note">♪ plim-plim · boing! ♪</span>
          <button className="btn btn-dark egg-ok" type="button" onClick={() => setCreatorEgg(false)}>Voltar à missão</button>
        </section>
      </div>}

      {message && (
        <div className="toast-box" role="status" aria-live="polite">
          <div className="toast-notice" key={message}>
            <span className="notice-icon" aria-hidden="true"><img src="/caju-favicon.png" alt="" /></span>
            <div className="notice-copy"><span className="notice-label">ESTEAMULAB · AVISO</span><span>{message}</span></div>
            <button className="notice-close" type="button" aria-label="Fechar aviso" onClick={() => { window.clearTimeout(toastTimerRef.current); setMessage('') }}>×</button>
            <span className="notice-progress" />
          </div>
        </div>
      )}
    </>
  )
}
