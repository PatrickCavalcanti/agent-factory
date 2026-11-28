// Pedido de conhecimento pelo `load_capability` — o texto que o modelo recebe.
//
// O modelo pede um ITEM pelo nome (como pede uma função) ou a CAPACIDADE pelo id. O item chega pelo Kairos, que
// o trata como função sem execução (declaracao.js): o retorno é o texto do item. A capacidade pelo id o Kairos
// não conhece (`load_capability` recebe ref de função, não id de provedor — sonda 0.1), então é a fábrica que
// monta o retorno: o texto-base, os itens fixos e a lista dos que se pedem pelo nome. Pedir o id é o jeito de
// "abrir" um guia sem saber os nomes dos itens.
//
// Puro: nada aqui lê estado, rede ou ambiente.

/** Um item como o modelo o lê: cabeçalho com o nome exposto (o mesmo que ele usa para pedir) e o texto. */
export const textoDoItem = ({ nome, texto }) => `## ${nome}\n${texto}`;

/**
 * Retorno do pedido de uma capacidade de conhecimento pelo id.
 * Ordem: texto-base, itens fixos (texto completo), lista dos outros (nome exposto — título: resumo).
 * O cabeçalho `## Conhecimento <id>` não casa com o padrão de cabeçalho de item (`## <cap>__<item>`), então o
 * embrulho do `load_capability` não acrescenta o texto-base uma segunda vez.
 * @param {{ id: string, instrucoes?: string,
 *           fixos: Array<{ nome: string, texto: string }>,
 *           itensPediveis: Array<{ nome: string, titulo: string, resumo: string }> }} entrada
 */
export function textoDaCapacidade({ id, instrucoes, fixos, itensPediveis }) {
  const cabeca = [`## Conhecimento ${id}`];
  if (typeof instrucoes === 'string' && instrucoes.trim()) cabeca.push(instrucoes.trim());
  const partes = [cabeca.join('\n'), ...fixos.map(textoDoItem)];
  if (itensPediveis.length) {
    partes.push([
      'Outros itens desta capacidade (peça pelo nome exato):',
      ...itensPediveis.map((i) => `- ${i.nome} — ${i.titulo}: ${i.resumo}`),
    ].join('\n'));
  }
  return partes.join('\n\n');
}

/**
 * O que o modelo recebe ao pedir conhecimento que o host nega (`can`). A mesma frase serve ao id e ao item, e não
 * distingue "negado" de "não existe para você": o índice já lista o nome, mas o texto nunca sai.
 * @param {string} ref a ref como o modelo a escreveu
 */
export const textoNaoDisponivel = (ref) => `"${ref}" não está disponível para você neste momento.`;

/**
 * O que o modelo recebe ao pedir um item que NÃO existe numa capacidade de conhecimento: diz que não existe e mostra os
 * itens da capacidade (o que o host permite), para ele corrigir o nome na volta seguinte.
 * @param {{ ref: string, capId: string, itens: Array<{ nome: string, titulo: string, resumo: string }> }} entrada
 */
export function textoItemInexistente({ ref, capId, itens }) {
  const cabeca = `"${ref}" não existe na capacidade de conhecimento "${capId}".`;
  if (!itens.length) return cabeca;
  return [
    cabeca,
    'Itens desta capacidade (peça pelo nome exato):',
    ...itens.map((i) => `- ${i.nome} — ${i.titulo}: ${i.resumo}`),
  ].join('\n');
}

/**
 * Tira a linha "Para executar: call_capability…" que o Kairos põe no fim do retorno de `load_capability`.
 * Vale quando TODO o carregado é item: item não se executa, e a linha mandaria o modelo tentar.
 */
export function semLinhaDeExecucao(texto) {
  if (typeof texto !== 'string') return texto;
  const ehLinha = (l) => /^Para executar: call_capability\b/.test(l.trim());
  const linhas = texto.split('\n');
  if (!linhas.some(ehLinha)) return texto;
  return linhas.filter((l) => !ehLinha(l)).join('\n').replace(/\s+$/, '');
}
