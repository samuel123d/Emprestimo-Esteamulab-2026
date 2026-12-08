import { describe, expect, it } from 'vitest'
import { parseLibraryCsv } from './libraryImport.js'
import { classifyBookAreas } from './libraryCategories.js'

describe('parseLibraryCsv', () => {
  it('maps the library sheet columns and handles quoted commas', () => {
    const result = parseLibraryCsv([
      'CHAVE,ENCONTRADO,TÍTULO,AUTOR,SUBTÍTULO,ONDE?,LOCAL,EDITORA,ANO,Proprietario',
      '1,TRUE,"A criança, a Matemática e a Realidade","KAMII, Constance",Apostila,Estante 2,Curitiba,Editora UFPR,2009,Flávia',
    ].join('\n'))

    expect(result.books).toHaveLength(1)
    expect(result.books[0]).toMatchObject({
      titulo: 'A criança, a Matemática e a Realidade',
      autor: 'KAMII, Constance',
      localizacao: 'Estante 2',
      cidade: 'Curitiba',
      quantidade: 1,
      encontrado: true,
    })
  })

  it('groups matching copies even when a copy is marked as not found', () => {
    const result = parseLibraryCsv([
      'ENCONTRADO,TÍTULO,AUTOR',
      'TRUE,Mesmo livro,Autora',
      'FALSE,Mesmo livro,Autora',
      'TRUE,Outro livro,Autor',
    ].join('\n'))

    expect(result.books).toHaveLength(2)
    expect(result.books[0]).toMatchObject({ quantidade: 2, totalCopies: 2 })
  })

  it('imports borrower history and keeps active loans separate from returned ones', () => {
    const result = parseLibraryCsv([
      'TÍTULO,AUTOR,NOME,EMPRESTIMO,DEVOLUÇÃO,,,,DEVOLUÇÃO',
      'Livro ativo,Autora,Rodrigo,7/26/2018,,,,,',
      'Livro devolvido,Outro autor,Elvis,25/05/2018,10/06/2018,,,,12/06/2018',
      'Livro sem empréstimo,Autor,?,,,,,,',
    ].join('\n'))

    expect(result.loans).toHaveLength(2)
    expect(result.loans[0]).toMatchObject({
      nome: 'Rodrigo',
      inicio: '2018-07-26',
      devolucao: '2018-08-25',
      status: 'emprestado',
      origem: 'planilha',
    })
    expect(result.loans[1]).toMatchObject({
      nome: 'Elvis',
      inicio: '2018-05-25',
      devolucao: '2018-06-10',
      devolvidoEm: '2018-06-12',
      status: 'devolvido',
    })
  })

  it('rejects a CSV without a title column', () => {
    expect(() => parseLibraryCsv('AUTOR\nPessoa')).toThrow('TÍTULO')
  })

  it('classifies STEM areas from book metadata', () => {
    expect(classifyBookAreas({ titulo: 'Matemática e tecnologia digital na escola' }))
      .toEqual(['Matemática', 'Tecnologia', 'Educação', 'STEM/STEAM'])
    expect(classifyBookAreas({ titulo: 'Inteligência artificial e redes neurais' }))
      .toEqual(['Tecnologia', 'Inteligência artificial', 'STEM/STEAM'])
  })
})
