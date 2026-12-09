const educatorReflections = [
  {
    text: 'Uma narrativa pode transformar conceitos matemáticos em desafios que conectam história e tecnologia.',
    inspiration: 'Samuel A. M. Lopes, Dennys Leite Maia e coautores (UFRN)',
    source: 'Batalha de Algarismos: A Missão de Rahim (Ctrl+E, 2025)',
    url: 'https://sol.sbc.org.br/index.php/ctrle/article/view/40532',
  },
  {
    text: 'Quando matemática e história se encontram, resolver um problema também pode ser uma investigação.',
    inspiration: 'Amanda M. D. Oliveira, Giselle Costa de Sousa, Dennys Leite Maia e coautores (UFRN)',
    source: 'O desafio de Al-Biruni (CBIE, 2024)',
    url: 'https://sol.sbc.org.br/index.php/cbie_estendido/article/view/31777',
  },
  {
    text: 'Tecnologias digitais podem ser aliadas da investigação e da aprendizagem matemática.',
    inspiration: 'Giselle Costa de Sousa (UFRN)',
    source: 'História da Matemática em alianças com Tecnologias Digitais (REMATEC, 2023)',
    url: 'https://www.rematec.net.br/index.php/rematec/article/view/510',
  },
  {
    text: 'Recursos educacionais digitais precisam continuar acessíveis para apoiar quem aprende.',
    inspiration: 'Francelmo Guimarães de Farias, Alaide Lisandra Melo Carvalho, Robson Lael de Melo Rodrigues, Nelson Ion de Oliveira e Dennys Leite Maia (UFRN)',
    source: 'Impacto da descontinuidade da tecnologia Flash... (Ctrl+E, 2021)',
    url: 'https://sol.sbc.org.br/index.php/ctrle/article/view/17553',
  },
]

let pageReflectionIndex

export function getPageReflectionIndex() {
  if (pageReflectionIndex !== undefined) return pageReflectionIndex
  if (typeof window === 'undefined') return 0

  const savedIndex = window.localStorage.getItem('esteamulab-reflection-index')
  const previousIndex = savedIndex === null ? -1 : Number(savedIndex)
  const availableIndexes = educatorReflections
    .map((_, index) => index)
    .filter(index => index !== previousIndex)

  pageReflectionIndex = availableIndexes[Math.floor(Math.random() * availableIndexes.length)]
  window.localStorage.setItem('esteamulab-reflection-index', String(pageReflectionIndex))
  return pageReflectionIndex
}

export default educatorReflections
