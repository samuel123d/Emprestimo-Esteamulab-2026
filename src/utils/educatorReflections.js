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
  {
    text: 'A Aprendizagem Criativa pode aproximar STEAM, cultura digital e diferentes áreas do currículo.',
    inspiration: 'Hery Tiago Fernandes de Oliveira e Dennys Leite Maia (UFRN)',
    source: 'A abordagem STEAM por meio da Aprendizagem Criativa para promover a Transversalidade da Cultura Digital (Revista Ensino em Debate, 2026)',
    url: 'https://doi.org/10.21439/2965-6753.v8.e2026040',
  },
  {
    text: 'Problemas ambientais reais podem reunir Química, Matemática e investigação em projetos STEAM.',
    inspiration: 'Raíza Araújo Domingos Soares e Dennys Leite Maia (UFRN/SEEC-RN)',
    source: 'Contribuições da abordagem STEAM para o ensino interdisciplinar de conceitos químicos (ENCITEC, 2026)',
    url: 'https://doi.org/10.31512/encitec.v16i2.1834',
  },
  {
    text: 'Projetos STEAM permitem estudar conceitos químicos enquanto se investigam desafios da escola e da comunidade.',
    inspiration: 'Raíza Araújo Domingos Soares e Dennys Leite Maia (UFRN/SEEC-RN)',
    source: 'Ensino de Química por meio da abordagem STEAM: experiência desenvolvida na Educação Básica (EDUFRN, 2026)',
    url: 'https://doi.org/10.21680/978-65-5569-695-0_cap02',
  },
  {
    text: 'Materiais interativos podem ajudar crianças a comparar, classificar e construir ideias estatísticas em colaboração.',
    inspiration: 'Maria Luziene da Silva Azevedo Bandeira e Dennys Leite Maia (UFRN)',
    source: 'Lousa digital interativa e objetos de aprendizagem na construção de conceito estatístico no 1º ano do Ensino Fundamental (EDUFRN, 2026)',
    url: 'https://doi.org/10.21680/978-65-5569-694-3_cap05',
  },
  {
    text: 'Uma questão da comunidade pode dar sentido à geometria e orientar a criação de materiais STEAM.',
    inspiration: 'Roberia Silva da Penha Lourenço e Dennys Leite Maia (UFRN)',
    source: 'Abordagem STEAM: uma prática pedagógica no ensino de geometria no Ensino Médio (EDUFRN, 2026)',
    url: 'https://doi.org/10.21680/978-65-5569-695-0_cap08',
  },
  {
    text: 'Investigar dados pode fortalecer o protagonismo dos estudantes e o letramento estatístico.',
    inspiration: 'Giluiza Catarina Cardoso Alves Borges e Dennys Leite Maia (UFRN)',
    source: 'O ciclo investigativo PPDAC e o protagonismo discente (EDUFRN, 2026)',
    url: 'https://doi.org/10.21680/978-65-5569-694-3_cap17',
  },
  {
    text: 'O celular pode apoiar o ensino de Estatística quando conteúdo, tecnologia e escolhas pedagógicas caminham juntos.',
    inspiration: 'Elvis Medeiros de Melo e Dennys Leite Maia (UFRN)',
    source: 'A formação de professores de Matemática para integrar smartphones no ensino de Estatística (EDUFRN, 2026)',
    url: 'https://doi.org/10.21680/978-65-5569-696-7_cap17',
  },
  {
    text: 'A formação continuada ganha força quando abre espaço para refletir sobre a prática de ensinar Matemática.',
    inspiration: 'Carmélia Regina Silva Xavier e Dennys Leite Maia (UFRN)',
    source: 'Formação continuada e desenvolvimento profissional com professores que ensinam Matemática nos anos iniciais (EDUFRN, 2026)',
    url: 'https://doi.org/10.21680/978-65-5569-696-7_cap05',
  },
  {
    text: 'Uma educação STEAM situada no Sul Global deve partir de problemas reais e valorizar a autonomia docente.',
    inspiration: 'Dennys Leite Maia e coautores',
    source: 'A conceptual framework for STEAM education: a proposal from and for the Global South (REIEC, 2025)',
    url: 'https://doi.org/10.54343/reiec.v20iespecial.531',
  },
  {
    text: 'A geometria pode ajudar estudantes a investigar questões socioambientais escolhidas por sua comunidade escolar.',
    inspiration: 'Roberia Silva da Penha Lourenço, Raíza Soares e Dennys Leite Maia (UFRN)',
    source: 'STEAM Approach Focusing on Natural Sciences and Geometry in the Proliferation of Pigeons (2025)',
    url: 'https://doi.org/10.26740/sjese.1.02.2025.6',
  },
  {
    text: 'Projetos sobre sustentabilidade conectam conteúdos escolares às consequências das ações humanas no ambiente.',
    inspiration: 'Dennys Leite Maia e coautores (UFRN)',
    source: 'Abordagem STEAM e sustentabilidade: promovendo a conscientização socioambiental no Ensino Médio (Ctrl+E, 2025)',
    url: 'https://doi.org/10.5753/ctrle.2025.12812',
  },
  {
    text: 'Compartilhar projetos locais pode aproximar educadores e espalhar práticas STEAM investigativas no Rio Grande do Norte.',
    inspiration: 'Emanuel Kywal P. Cabral, Amanda M. D. Oliveira, Samuel A. M. Lopes, Dennys L. Maia, Raíza A. D. Soares e coautores (UFRN)',
    source: 'Observatório Rede STEAM Potiguar (Ctrl+E, 2025)',
    url: 'https://sol.sbc.org.br/index.php/ctrle/article/view/40533',
  },
  {
    text: 'A inteligência artificial pode apoiar a criação de recursos de Matemática, com curadoria e intenção pedagógica.',
    inspiration: 'Dennys Leite Maia e coautores (UFRN)',
    source: 'Uso de Inteligência Artificial Generativa para criação de Objetos de Aprendizagem para a Matemática (Ctrl+E, 2025)',
    url: 'https://doi.org/10.5753/ctrle.2025.12860',
  },
  {
    text: 'A formação docente com recursos digitais pode despertar curiosidade, mas também precisa enfrentar barreiras de acesso e infraestrutura.',
    inspiration: 'Dennys Leite Maia e coautores (UFRN)',
    source: 'Formação de professores e a plataforma OBAMA: desenvolvimento profissional com tecnologia educacional digital (REDEMAT, 2025)',
    url: 'https://doi.org/10.28998/redemat.v4i1.18857',
  },
  {
    text: 'O ciclo PPDAC convida a turma a escolher perguntas próximas de sua realidade e buscar respostas com dados.',
    inspiration: 'Roberia Silva da Penha Lourenço, Giluiza Catarina Cardoso Alves Borges, Stella Layse da Silva Lima Brito e Dennys Leite Maia (UFRN)',
    source: 'Ensino de Estatística pelo Ciclo Investigativo PPDAC no Ensino Médio no Rio Grande do Norte (Revista Ensino em Debate, 2024)',
    url: 'https://doi.org/10.21439/2965-6753.v4.e2024022',
  },
  {
    text: 'Integrar as áreas STEAM pode ampliar as maneiras de aprender Matemática e desenvolver habilidades cognitivas e sociais.',
    inspiration: 'Dennys Leite Maia, Raíza Soares, Roberia Lourenço e Lidiane Moura (UFRN/SEEC-RN)',
    source: 'A abordagem STEAM como proposta pedagógica interdisciplinar para aprendizagem matemática (Revista Ensino em Debate, 2024)',
    url: 'https://doi.org/10.21439/2965-6753.v2.e2024016',
  },
  {
    text: 'A formação de professores de Matemática também precisa considerar as condições e demandas de cada escola.',
    inspiration: 'Dennys Leite Maia e coautores',
    source: 'Desenvolvimento profissional de professores do ensino fundamental: processo formativo remoto sobre conceitos estatísticos (2024)',
    url: 'https://doi.org/10.23925/1983-3156.2024v26i1p208-236',
  },
  {
    text: 'Mapear pesquisas ajuda a perceber onde a abordagem STEAM já chegou e quais perguntas ainda precisam de estudo.',
    inspiration: 'Dennys Leite Maia e coautores',
    source: 'Abordagem STEAM no ensino de Química: o estado da questão (Revista Conexões, 2023)',
    url: 'https://doi.org/10.21439/conexoes.v17i0.2787',
  },
  {
    text: 'Projetos STEAM podem ampliar a autonomia dos estudantes ao convidá-los a produzir materiais e propor soluções.',
    inspiration: 'Dennys Leite Maia e coautores',
    source: 'A abordagem STEAM e o protagonismo discente na Educação Básica: uma revisão sistemática de literatura (WIE/SBC, 2022)',
    url: 'https://doi.org/10.5753/wie.2022.225673',
  },
  {
    text: 'Investigar problemas concretos pode unir Matemática, Ciências e criação no desenvolvimento do letramento estatístico.',
    inspiration: 'Veridiana Kelin Appelt e Dennys Leite Maia (UFRN)',
    source: 'Abordagem STEAM no desenvolvimento de letramento estatístico: uma revisão de literatura (Research, Society and Development, 2022)',
    url: 'https://doi.org/10.33448/rsd-v11i10.32783',
  },
  {
    text: 'A aprendizagem baseada em projetos pode apoiar práticas STEAM, mas ainda é importante ampliar experiências no Norte e Nordeste.',
    inspiration: 'Dennys Leite Maia e coautores',
    source: 'Abordagem STEAM na educação básica brasileira: uma revisão de literatura (Revista Tecnologia e Sociedade, 2021)',
    url: 'https://doi.org/10.3895/rts.v17n49.13536',
  },
  {
    text: 'Objetos de aprendizagem bem catalogados facilitam que professores encontrem recursos matemáticos para suas aulas.',
    inspiration: 'Dennys Leite Maia e coautores (UFRN)',
    source: 'Objetos de Aprendizagem para Matemática: yes we can! (minicurso, Ctrl+E, 2017)',
    url: 'https://ceur-ws.org/Vol-1877/CtrlE2017_MC_10.pdf',
    award: 'Melhor minicurso do Ctrl+E 2017',
    awardUrl: 'https://busca-cv-lattes.cnpq.br/curriculo/4047293288281493',
  },
]

const REFLECTION_INDEX_KEY = 'esteamulab-reflection-index'
const REFLECTION_HISTORY_KEY = 'esteamulab-reflection-history'
let pageReflectionIndex

function chooseReflectionIndex() {
  const allIndexes = educatorReflections.map((_, index) => index)
  const storedHistory = window.localStorage.getItem(REFLECTION_HISTORY_KEY)
  const history = storedHistory
    ? storedHistory
      .split(',')
      .map(Number)
      .filter(index => Number.isInteger(index) && index >= 0 && index < educatorReflections.length)
    : []

  if (history.length === 0) {
    const savedIndex = window.localStorage.getItem(REFLECTION_INDEX_KEY)
    const legacyIndex = savedIndex === null ? -1 : Number(savedIndex)
    if (Number.isInteger(legacyIndex) && legacyIndex >= 0 && legacyIndex < educatorReflections.length) {
      history.push(legacyIndex)
    }
  }

  const availableIndexes = allIndexes.filter(index => !history.includes(index))
  const awardedIndexes = availableIndexes.filter(index => educatorReflections[index].award)
  const selectedIndexes = awardedIndexes.length && Math.random() < 0.4
    ? awardedIndexes
    : availableIndexes
  const selectedIndex = selectedIndexes[Math.floor(Math.random() * selectedIndexes.length)]
  const updatedHistory = [selectedIndex, ...history].slice(0, educatorReflections.length - 1)

  window.localStorage.setItem(REFLECTION_HISTORY_KEY, updatedHistory.join(','))
  window.localStorage.setItem(REFLECTION_INDEX_KEY, String(selectedIndex))
  return selectedIndex
}

export function getPageReflectionIndex() {
  if (pageReflectionIndex !== undefined) return pageReflectionIndex
  if (typeof window === 'undefined') return 0

  pageReflectionIndex = chooseReflectionIndex()
  return pageReflectionIndex
}

export function getNextReflectionIndex() {
  if (typeof window === 'undefined') return 0

  pageReflectionIndex = chooseReflectionIndex()
  return pageReflectionIndex
}

export default educatorReflections
