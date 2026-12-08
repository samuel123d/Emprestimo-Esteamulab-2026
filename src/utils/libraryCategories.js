function normalizedText(book) {
  return [
    book.titulo,
    book.autor,
    book.subtitulo,
    book.editora,
    book.desc,
    book.ano,
  ].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
}

function hasAny(text, patterns) {
  return patterns.some(pattern => text.includes(pattern))
}

export function classifyBookAreas(book) {
  const text = normalizedText(book)
  const areas = []
  const math = hasAny(text, [
    'matematic', 'geometr', 'algebra', 'aritmetic', 'calculo', 'estatistic',
    'probabilidade', 'numeros', 'numeracao',
  ])
  const science = hasAny(text, [
    'ciencia', 'biolog', 'quimic', 'fisic', 'ecolog', 'astronom',
    'meio ambiente', 'natureza', 'experimento',
  ])
  const technology = hasAny(text, [
    'tecnolog', 'digital', 'informatica', 'software', 'comput', 'internet',
    'programac', 'robot', 'aplicativo', 'maker', 'inteligencia artificial',
    'machine learning', 'aprendizado de maquina', 'redes neurais',
  ])
  const artificialIntelligence = hasAny(text, [
    'inteligencia artificial', 'machine learning', 'aprendizado de maquina',
    'redes neurais',
  ]) || /(^|[^a-z0-9])ia([^a-z0-9]|$)/.test(text)
  const engineering = hasAny(text, ['engenharia', 'engenheiro', 'robot', 'prototip', 'construcao'])
  const education = hasAny(text, [
    'educac', 'ensino', 'professor', 'aprendiz', 'didatic', 'escola', 'pedagog',
  ])

  if (math) areas.push('Matemática')
  if (science) areas.push('Ciências')
  if (technology) areas.push('Tecnologia')
  if (artificialIntelligence) areas.push('Inteligência artificial')
  if (engineering) areas.push('Engenharia e robótica')
  if (education) areas.push('Educação')
  if (math || science || technology || artificialIntelligence || engineering || /\bsteam\b|\bstem\b/.test(text)) {
    areas.push('STEM/STEAM')
  }
  if (areas.length === 0) areas.push('Outros')
  return areas
}
