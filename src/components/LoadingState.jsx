import { useEffect, useState } from 'react'
import educatorReflections, { getNextReflectionIndex, getPageReflectionIndex } from '../utils/educatorReflections.js'

export default function LoadingState({ label = 'Carregando dados...', fullScreen = false }) {
  const [activeReflection, setActiveReflection] = useState(getPageReflectionIndex)

  useEffect(() => {
    if (!fullScreen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined

    const intervalId = window.setInterval(() => {
      setActiveReflection(getNextReflectionIndex())
    }, 8000)

    return () => window.clearInterval(intervalId)
  }, [fullScreen])

  if (fullScreen) {
    return (
      <main className="loading-screen">
        <img className="loading-logo" src="/logos/esteamulab-logo.png" alt="ESTEAMULAB" />
        <div className="loading-spinner" />
        <p>{label}</p>
        <blockquote key={activeReflection} className="loading-reflection" aria-live="polite" aria-atomic="true">
          <p>{educatorReflections[activeReflection].text}</p>
          <cite>
            Reflexão baseada em {educatorReflections[activeReflection].inspiration}.{' '}
            {educatorReflections[activeReflection].award && (
              <>
                <a href={educatorReflections[activeReflection].awardUrl} target="_blank" rel="noopener noreferrer">
                  Reconhecimento no Lattes: {educatorReflections[activeReflection].award}
                </a>.{' '}
              </>
            )}
            <a href={educatorReflections[activeReflection].url} target="_blank" rel="noopener noreferrer">
              {educatorReflections[activeReflection].source}
            </a>
          </cite>
        </blockquote>
      </main>
    )
  }

  return (
    <div className="local-loading" role="status" aria-live="polite">
      <span className="spinner-border spinner-border-sm text-primary" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}
