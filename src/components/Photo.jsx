import { useState } from 'react'

const fallbackPhoto = '/default-photo.svg'

export default function Photo({
  src,
  alt,
  className = '',
  wrapperClassName = '',
  loading = 'lazy',
  draggable = false,
  referrerPolicy,
}) {
  const [failedSource, setFailedSource] = useState('')
  const source = src && failedSource !== src ? src : fallbackPhoto
  const [loadedSource, setLoadedSource] = useState('')
  const isLoaded = loadedSource === source

  return (
    <span className={`photo-frame ${wrapperClassName} ${isLoaded ? 'is-loaded' : ''}`.trim()}>
      {!isLoaded && <span className="photo-frame-loader" role="status" aria-label="Carregando imagem" />}
      {failedSource === fallbackPhoto ? (
        <span className="photo-frame-unavailable" role="img" aria-label="Imagem indisponível" />
      ) : (
        <img
          className={className}
          src={source}
          alt={alt}
          loading={loading}
          draggable={draggable}
          referrerPolicy={referrerPolicy}
          onLoad={() => setLoadedSource(source)}
          onError={() => {
            setLoadedSource('')
            setFailedSource(source === fallbackPhoto ? fallbackPhoto : src)
          }}
        />
      )}
    </span>
  )
}
