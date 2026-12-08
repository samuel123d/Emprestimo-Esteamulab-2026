export default function InstitutionalLibrary({ onNavigate, onLogin, content }) {
  return (
    <main className="institutional-home">
      <section className="library-page" aria-labelledby="library-page-title">
        <div className="library-page-illustration" aria-hidden="true">
          <span className="library-page-book library-page-book-one" />
          <span className="library-page-book library-page-book-two" />
          <span className="library-page-book library-page-book-three" />
        </div>
        <div className="library-page-copy">
          <span className="home-eyebrow">BIBLIOTECA ESTEAMULAB</span>
          <h1 id="library-page-title">{content.libraryTitle}</h1>
          <p>{content.libraryText}</p>
          <div className="home-actions">
            <button className="home-primary-button" type="button" onClick={() => onNavigate('home')}>
              Voltar ao início <span aria-hidden="true">→</span>
            </button>
            <button className="home-secondary-link library-loans-link" type="button" onClick={() => onNavigate('loans')}>
              Conheça os empréstimos <span aria-hidden="true">↗</span>
            </button>
            <button className="home-primary-button" type="button" onClick={onLogin}>
              Entrar para reservar livros <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}
