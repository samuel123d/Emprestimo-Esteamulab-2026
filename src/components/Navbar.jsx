import { useState } from 'react'
import Photo from './Photo.jsx'

export default function Navbar({ profile, page, onNavigate, onLogout, unreadNotifications = 0 }) {
  const [menuOpen, setMenuOpen] = useState(false)

  function navigate(destination) {
    setMenuOpen(false)
    onNavigate(destination)
  }

  return (
    <nav className="navbar navbar-dark mb-4 site-navbar">
      <div className="container site-navbar-container">
        <button className="navbar-brand fw-semibold navbar-home-link" type="button" onClick={() => navigate('home')} aria-label="Ir para a página inicial">
          <img className="navbar-logo" src="/logos/esteamulab-logo.png" alt="ESTEAMULAB — Espaço para pensar, criar e inovar" />
        </button>
        <button
          className="site-nav-toggle"
          type="button"
          aria-label={menuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
          aria-expanded={menuOpen}
          aria-controls="site-nav-actions"
          onClick={() => setMenuOpen(open => !open)}
        >
          <span>{menuOpen ? 'Fechar' : 'Menu'}</span>
          <span className={`site-nav-toggle-icon ${menuOpen ? 'is-open' : ''}`} aria-hidden="true"><i /><i /><i /></span>
        </button>
        <div className={`site-nav-actions ${menuOpen ? 'is-open' : ''}`} id="site-nav-actions">
          <div className="site-nav-links" aria-label="Navegação principal">
            <button className={`site-nav-link ${page === 'home' ? 'active' : ''}`} type="button" onClick={() => navigate('home')} aria-current={page === 'home' ? 'page' : undefined}>
              Início
            </button>
            <button className={`site-nav-link ${page === 'loans' ? 'active' : ''}`} type="button" onClick={() => navigate('loans')} aria-current={page === 'loans' ? 'page' : undefined}>
              Empréstimos
            </button>
            <button className={`site-nav-link ${page === 'library' ? 'active' : ''}`} type="button" onClick={() => navigate('library')} aria-current={page === 'library' ? 'page' : undefined}>
              Biblioteca
            </button>
            <button className={`site-nav-link ${page === 'workshops' ? 'active' : ''}`} type="button" onClick={() => navigate('workshops')} aria-current={page === 'workshops' ? 'page' : undefined}>
              Agendamento
            </button>
            {!profile && (
              <button className={`site-nav-link site-nav-auth ${page === 'auth' ? 'active' : ''}`} type="button" onClick={() => navigate('auth')} aria-current={page === 'auth' ? 'page' : undefined}>
                Login / Cadastre-se
              </button>
            )}
            {profile && (
              <button className={`site-nav-link ${page === 'profile' ? 'active' : ''}`} type="button" onClick={() => navigate('profile')} aria-current={page === 'profile' ? 'page' : undefined}>
                Meu perfil
              </button>
            )}
            {profile && (
              <button className={`site-nav-link ${page === 'notifications' ? 'active' : ''}`} type="button" onClick={() => navigate('notifications')} aria-current={page === 'notifications' ? 'page' : undefined}>
                Notificações
                {unreadNotifications > 0 && (
                  <span className="notification-nav-count" aria-label={`${unreadNotifications} não lidas`}>
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </button>
            )}
            {profile?.role === 'admin' && (
              <button className={`site-nav-link ${page === 'site-admin' ? 'active' : ''}`} type="button" onClick={() => navigate('site-admin')} aria-current={page === 'site-admin' ? 'page' : undefined}>
                Gerenciar site
              </button>
            )}
          </div>
          {profile && (
            <span className="text-white-50 small d-flex align-items-center gap-3 site-nav-profile">
              <Photo
                src={profile.photoUrl}
                alt=""
                className="site-nav-avatar"
                wrapperClassName="site-nav-avatar-frame"
              />
              <span>{profile.nome} ({profile.role === 'admin' ? 'administrador' : 'usuário'})</span>
              <button className="btn btn-sm btn-outline-light" onClick={onLogout}>Sair</button>
            </span>
          )}
        </div>
      </div>
    </nav>
  )
}
