// A primeira frase de uma descrição, sem o ponto final. Usada pelos dois índices do system (`indice-de-capacidades.js`
// e `conhecimento/indice.js`): o índice diz o que a capacidade é; o detalhe vem no manual, quando carregada. Módulo
// interno, fora de `exports`: uma regra só, sem alargar o contrato público do pacote.

/**
 * @param {unknown} descricao
 * @returns {string}
 */
export function primeiraFraseDaDescricao(descricao) {
  const limpa = String(descricao ?? '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
  return limpa.split(/(?<=\.)\s+/)[0].replace(/[.\s]+$/, '');
}
