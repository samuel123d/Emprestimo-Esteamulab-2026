export default function Navbar({ profile, page, onNavigate, onLogout }) {
  return (
    <nav className="navbar navbar-dark mb-4 site-navbar">
      <div className="container">
        <button className="navbar-brand fw-semibold navbar-home-link" type="button" onClick={() => onNavigate('home')} aria-label="Ir para a página inicial">
          <img className="navbar-logo" src="/logos/esteamulab-logo.png" alt="ESTEAMULAB — Espaço para pensar, criar e inovar" />
        </button>
        <div className="site-nav-actions">
          <div className="site-nav-links" aria-label="Navegação principal">
            <button className={`site-nav-link ${page === 'home' ? 'active' : ''}`} type="button" onClick={() => onNavigate('home')} aria-current={page === 'home' ? 'page' : undefined}>
              Início
            </button>
            <button className={`site-nav-link ${page === 'loans' ? 'active' : ''}`} type="button" onClick={() => onNavigate('loans')} aria-current={page === 'loans' ? 'page' : undefined}>
              Empréstimos
            </button>
            <button className={`site-nav-link ${page === 'library' ? 'active' : ''}`} type="button" onClick={() => onNavigate('library')} aria-current={page === 'library' ? 'page' : undefined}>
              Biblioteca
            </button>
            <button className={`site-nav-link ${page === 'workshops' ? 'active' : ''}`} type="button" onClick={() => onNavigate('workshops')} aria-current={page === 'workshops' ? 'page' : undefined}>
              Oficinas
            </button>
            {!profile && (
              <button className={`site-nav-link site-nav-auth ${page === 'auth' ? 'active' : ''}`} type="button" onClick={() => onNavigate('auth')} aria-current={page === 'auth' ? 'page' : undefined}>
                Login / Cadastre-se
              </button>
            )}
            {profile?.role === 'admin' && (
              <button className={`site-nav-link ${page === 'site-admin' ? 'active' : ''}`} type="button" onClick={() => onNavigate('site-admin')} aria-current={page === 'site-admin' ? 'page' : undefined}>
                Gerenciar site
              </button>
            )}
          </div>
          {profile && (
            <span className="text-white-50 small d-flex align-items-center gap-3 site-nav-profile">
            <span>{profile.nome} ({profile.role === 'admin' ? 'administrador' : 'usuário'})</span>
            <button className="btn btn-sm btn-outline-light" onClick={onLogout}>Sair</button>
            </span>
          )}
        </div>
      </div>
    </nav>
  )
}
