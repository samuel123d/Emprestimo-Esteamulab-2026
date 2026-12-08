import LoansIllustration from './LoansIllustration.jsx'

export default function InstitutionalLoans({ onNavigate, onLogin }) {
  return (
    <main className="institutional-home">
      <section className="library-page loans-page" aria-labelledby="loans-page-title">
        <LoansIllustration className="loans-illustration loans-page-illustration" />
        <div className="library-page-copy">
          <span className="home-eyebrow">EMPRÉSTIMOS ESTEAMULAB</span>
          <h1 id="loans-page-title">Conheça os empréstimos do ESTEAMULAB.</h1>
          <p>
            Equipamentos e materiais para apoiar atividades de criação,
            experimentação e aprendizagem no laboratório.
          </p>
          <div className="home-actions">
            <button className="home-primary-button" type="button" onClick={() => onNavigate('home')}>
              Voltar ao início <span aria-hidden="true">→</span>
            </button>
            <button className="home-secondary-link library-loans-link" type="button" onClick={() => onNavigate('library')}>
              Conheça a biblioteca <span aria-hidden="true">↗</span>
            </button>
            <button className="home-primary-button" type="button" onClick={onLogin}>
              Entrar para emprestar <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}
