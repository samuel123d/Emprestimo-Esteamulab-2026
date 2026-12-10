import { useEffect, useRef, useState } from 'react'
import LoansIllustration from './LoansIllustration.jsx'
import Photo from './Photo.jsx'

const pillars = [
  {
    title: 'Curiosidade',
    description: 'Perguntas abrem caminhos para descobrir novas ideias e possibilidades.',
  },
  {
    title: 'Experimentação',
    description: 'Aprender também é colocar a mão na massa, testar e construir.',
  },
  {
    title: 'Compartilhamento',
    description: 'Conhecimento cresce quando experiências e descobertas circulam.',
  },
]

function LabCarousel({ photos, photosLoading, photosError }) {
  const [activePhoto, setActivePhoto] = useState(0)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const pointerStartX = useRef(null)
  const rotationPaused = isHovered || isFocused || isDragging

  const changeSlot = offset => {
    setActivePhoto(current => (current + offset + photos.length) % photos.length)
  }

  useEffect(() => {
    setActivePhoto(current => Math.min(current, Math.max(photos.length - 1, 0)))
  }, [photos.length])

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (rotationPaused || reducedMotion.matches || photos.length < 2) return undefined

    const intervalId = window.setInterval(() => {
      setActivePhoto(current => (current + 1) % photos.length)
    }, 6000)

    return () => window.clearInterval(intervalId)
  }, [photos.length, rotationPaused])

  function startDrag(event) {
    pointerStartX.current = event.clientX
    setIsDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function finishDrag(event) {
    if (pointerStartX.current === null) return

    const distance = event.clientX - pointerStartX.current
    pointerStartX.current = null
    setIsDragging(false)
    if (Math.abs(distance) > 45) changeSlot(distance < 0 ? 1 : -1)
  }

  function cancelDrag() {
    pointerStartX.current = null
    setIsDragging(false)
  }

  if (!photos.length) {
    if (!photosLoading && !photosError) return null

    return (
      <div className="lab-carousel" role="region" aria-label="Fotos do ESTEAMULAB" aria-roledescription="carrossel">
        <div className="lab-carousel-frame lab-carousel-loading" role="status" aria-live="polite">
          {photosLoading ? (
            <>
              <span className="loading-spinner" aria-hidden="true" />
              <span>Carregando fotos...</span>
            </>
          ) : (
            <span>Não foi possível carregar as fotos.</span>
          )}
        </div>
      </div>
    )
  }

  const photo = photos[activePhoto] || photos[0]

  return (
    <div
      className="lab-carousel"
      role="region"
      aria-label="Fotos do ESTEAMULAB"
      aria-roledescription="carrossel"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false)
      }}
    >
      <div
        className={`lab-carousel-frame${isDragging ? ' is-dragging' : ''}`}
        aria-live={rotationPaused ? 'polite' : 'off'}
        onPointerDown={startDrag}
        onPointerUp={finishDrag}
        onPointerCancel={cancelDrag}
      >
        <Photo
          className="lab-carousel-image"
          wrapperClassName="lab-carousel-photo-frame"
          src={photo.photoUrl}
          alt={photo.alt}
          loading="eager"
          draggable="false"
        />
        <div className="lab-carousel-caption">
          <span>ESTEAMULAB · {String(activePhoto + 1).padStart(2, '0')} / {photos.length}</span>
          <h2>{photo.caption}</h2>
        </div>
      </div>
      <div className="lab-carousel-selector" role="group" aria-label="Selecionar foto">
        <div className="lab-carousel-dots">
          {photos.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={index === activePhoto ? 'active' : ''}
              aria-label={`Mostrar foto ${index + 1}: ${item.caption}`}
              aria-current={index === activePhoto ? 'true' : undefined}
              onClick={() => setActivePhoto(index)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function TeamCarousel({ members }) {
  const [activeMember, setActiveMember] = useState(0)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const pointerStartX = useRef(null)
  const rotationPaused = isHovered || isFocused || isDragging

  useEffect(() => {
    setActiveMember(current => Math.min(current, Math.max(members.length - 1, 0)))
  }, [members.length])

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (rotationPaused || reducedMotion.matches || members.length < 2) return undefined

    const intervalId = window.setInterval(() => {
      setActiveMember(current => (current + 1) % members.length)
    }, 6500)

    return () => window.clearInterval(intervalId)
  }, [members.length, rotationPaused])

  function finishDrag(event) {
    if (pointerStartX.current === null) return
    const distance = event.clientX - pointerStartX.current
    pointerStartX.current = null
    setIsDragging(false)
    if (Math.abs(distance) > 45) {
      setActiveMember(current => (current + (distance < 0 ? 1 : -1) + members.length) % members.length)
    }
  }

  const member = members[activeMember]
  if (!member) {
    return <p className="team-empty">Os perfis dos integrantes serão adicionados pela equipe do ESTEAMULAB.</p>
  }

  return (
    <div
      className="team-carousel"
      role="region"
      aria-label="Integrantes do ESTEAMULAB"
      aria-roledescription="carrossel"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false)
      }}
    >
      <div
        className={`team-member-slide${isDragging ? ' is-dragging' : ''}`}
        aria-live={rotationPaused ? 'polite' : 'off'}
      >
        <div
          className="team-member-photo"
          onPointerDown={event => {
            pointerStartX.current = event.clientX
            setIsDragging(true)
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerUp={finishDrag}
          onPointerCancel={() => {
            pointerStartX.current = null
            setIsDragging(false)
          }}
        >
          <Photo
            key={member.id}
            className="team-member-image"
            wrapperClassName="team-member-photo-frame"
            src={member.photoUrl}
            alt={`Foto de ${member.name}`}
            draggable="false"
          />
        </div>
        <div className="team-member-details">
          <span className="home-eyebrow">EQUIPE ESTEAMULAB</span>
          <h3>{member.name}</h3>
          <p><strong>Curso</strong><span>{member.course}</span></p>
          <p><strong>Atuação</strong><span>{member.role}</span></p>
        </div>
      </div>
      {members.length > 1 && (
        <div className="lab-carousel-selector" role="group" aria-label="Selecionar integrante">
          <div className="lab-carousel-dots">
            {members.map((person, index) => (
              <button
                key={person.id}
                type="button"
                className={index === activeMember ? 'active' : ''}
                aria-label={`Mostrar ${person.name}`}
                aria-current={index === activeMember ? 'true' : undefined}
                onClick={() => setActiveMember(index)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function InstitutionalHome({
  onExplore,
  onLibrary,
  onSchedule,
  content,
  photosLoading = false,
  photosError = false,
}) {
  useEffect(() => {
    const sections = document.querySelectorAll('.institutional-home .home-reveal')
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reduceMotion || !('IntersectionObserver' in window)) {
      sections.forEach(section => section.classList.add('is-visible'))
      return undefined
    }

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return
        entry.target.classList.add('is-visible')
        observer.unobserve(entry.target)
      })
    }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' })

    sections.forEach(section => observer.observe(section))
    return () => observer.disconnect()
  }, [])

  return (
    <main className="institutional-home">
      <section className="institutional-hero home-reveal" aria-labelledby="home-title">
        <div className="institutional-hero-copy">
          <span className="home-eyebrow">ESTEAMULAB</span>
          <h1 id="home-title">Espaço para pensar, criar e inovar.</h1>
          <p>
            Um espaço de aprendizagem e experimentação, onde a curiosidade abre caminho
            para novas ideias.
          </p>
          <LabCarousel photos={content.heroPhotos} photosLoading={photosLoading} photosError={photosError} />
          <div className="home-actions">
            <a className="home-secondary-link" href="#sobre">
              Conheça o ESTEAMULAB <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
      </section>

      <section className="institutional-about home-reveal" id="sobre" aria-labelledby="about-title">
        <div className="home-section-heading">
          <span className="home-eyebrow">SOBRE O ESTEAMULAB</span>
          <h2 id="about-title">{content.aboutTitle}</h2>
          <p>{content.aboutText}</p>
        </div>
        <div className="home-pillars">
          {pillars.map(pillar => (
            <article className="home-pillar-card" key={pillar.title}>
              <h3>{pillar.title}</h3>
              <p>{pillar.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="institutional-team home-reveal" aria-labelledby="team-title">
        <div className="institutional-team-heading">
          <span className="home-eyebrow">EQUIPE</span>
          <h2 id="team-title">Quem faz parte do ESTEAMULAB.</h2>
          <p>Conheça as pessoas que constroem este espaço.</p>
        </div>
        <TeamCarousel members={content.members} />
      </section>

      <section className="institutional-instagram home-reveal" aria-labelledby="instagram-title">
        <div className="instagram-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <rect x="3" y="3" width="18" height="18" rx="5" />
            <circle cx="12" cy="12" r="4" />
            <circle cx="17.5" cy="6.5" r=".8" />
          </svg>
        </div>
        <div className="instagram-copy">
          <span className="home-eyebrow">INSTAGRAM</span>
          <h2 id="instagram-title">Acompanhe o ESTEAMULAB.</h2>
          <p>{content.instagramText}</p>
        </div>
        <a className="instagram-button" href={content.instagramUrl} target="_blank" rel="noopener noreferrer">
          @esteamulab <span aria-hidden="true">↗</span>
        </a>
      </section>

      <section className="institutional-loans home-reveal" aria-labelledby="loans-title">
        <LoansIllustration />
        <div className="loans-copy">
          <span className="home-eyebrow">EMPRÉSTIMOS</span>
          <h2 id="loans-title">Conheça os empréstimos do ESTEAMULAB.</h2>
          <p>Consulte os materiais disponíveis e veja como solicitar um empréstimo.</p>
          <button className="home-primary-button" type="button" onClick={onExplore}>
            Acessar empréstimos <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      <section className="institutional-library home-reveal" aria-labelledby="library-title">
        <div className="library-illustration" aria-hidden="true">
          <span className="library-book library-book-one" />
          <span className="library-book library-book-two" />
          <span className="library-book library-book-three" />
        </div>
        <div className="library-copy">
          <span className="home-eyebrow">BIBLIOTECA</span>
          <h2 id="library-title">{content.libraryTitle}</h2>
          <p>{content.libraryText}</p>
          <button className="home-primary-button" type="button" onClick={onLibrary}>
            Conheça a biblioteca <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      <section className="institutional-scheduling home-reveal" aria-labelledby="scheduling-title">
        <div className="scheduling-illustration" aria-hidden="true">
          <div className="scheduling-calendar">
            <div className="scheduling-calendar-header">
              <span />
              <span />
              <span />
            </div>
            <div className="scheduling-calendar-grid">
              {Array.from({ length: 9 }, (_, index) => (
                <span key={index} className={index === 5 ? 'is-selected' : ''} />
              ))}
            </div>
          </div>
          <span className="scheduling-check">✓</span>
        </div>
        <div className="scheduling-copy">
          <span className="home-eyebrow">AGENDAMENTO</span>
          <h2 id="scheduling-title">Agende sua próxima experiência no ESTEAMULAB.</h2>
          <p>Escolha uma data disponível, selecione o tipo de oficina e envie sua solicitação para a equipe.</p>
          <button className="home-primary-button" type="button" onClick={onSchedule}>
            Acessar agendamento <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      <section className="institutional-location home-reveal" aria-labelledby="location-title">
        <div className="location-copy">
          <span className="home-eyebrow">LOCALIZAÇÃO</span>
          <h2 id="location-title">Estamos no IMD.</h2>
          <p>O ESTEAMULAB fica no Instituto Metrópole Digital (IMD), na UFRN.</p>
          <a
            className="location-map-link"
            href="https://www.google.com/maps/search/?api=1&query=Instituto+Metr%C3%B3pole+Digital+UFRN"
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir no Google Maps <span aria-hidden="true">↗</span>
          </a>
        </div>
        <div className="location-map">
          <iframe
            title="Mapa do Instituto Metrópole Digital da UFRN"
            src="https://maps.google.com/maps?q=Instituto%20Metr%C3%B3pole%20Digital%20UFRN&output=embed"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
          />
        </div>
      </section>
    </main>
  )
}
