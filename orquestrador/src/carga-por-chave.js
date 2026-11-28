// Carga de capacidade por CHAVE do trabalho: o host declara um mapa `chave → [ids de capacidade]` e, a cada
// turno, as capacidades das chaves do turno entram carregadas — pelo mesmo caminho do `carregar` das fontes
// (promoção no estado do kairos antes do primeiro `prepareTurn`), sem depender do ranking.
//
// Desde a 0.4.0 o valor do mapa também aceita um ITEM de capacidade de conhecimento (`<capId>/<itemId>`): a conferência
// (R14) e a união de chave e fato (`resolverCarga`) vivem em `conhecimento/carga.js`; aqui ficam a conferência do mapa e
// a recusa R10.
//
// Puro de propósito: só valida; quem calcula o que carregar é `resolverCarga` e quem promove é `executarTurno` (`index.js`).
import { validarRefsDeCarga } from './conhecimento/carga.js';

/**
 * Confere o mapa na montagem. Devolve mensagens de recusa (vazio = ok). Sem mapa nada é conferido.
 * @param {Record<string, string[]> | undefined} mapa
 * @param {readonly string[] | undefined} catalogo `config.catalogoDeChaves`
 * @param {ReadonlySet<string>} idsDasCapacidades ids de `config.capacidades`
 * @param {boolean} temChaves o host declarou `config.chaves` (a função que diz as chaves do turno)
 * @param {ReadonlyMap<string, ReadonlySet<string>>} [itensDeConhecimento] por capacidade de conhecimento, os ids dos
 *   itens (sem ele, nenhum valor `<capId>/<itemId>` existe e a R14 recusa)
 * @returns {string[]}
 */
export function validarCargaPorChave(mapa, catalogo, idsDasCapacidades, temChaves, itensDeConhecimento = new Map()) {
  if (!mapa || Object.keys(mapa).length === 0) return [];
  // Sem catálogo, um erro de grafia na chave nunca bateria com chave nenhuma do turno: a carga ficaria
  // desligada sem erro nenhum. O catálogo faz o erro de nome aparecer na montagem.
  const faltas = [];
  if (!catalogo) faltas.push('cargaPorChave exige catalogoDeChaves (sem ele um erro de nome na chave nunca apareceria)');
  // Sem `config.chaves`, o turno recebe o catálogo INTEIRO como chaves (`chavesDoTurno`, `index.js`): toda chave do
  // mapa bateria em todo turno e a carga por chave viraria piso disfarçado — capacidade sempre carregada, sem
  // ranking, pelo caminho que devia ser condicional.
  if (!temChaves) faltas.push('cargaPorChave exige `chaves` (sem a função que diz as chaves do turno, todas as chaves do catálogo valem em todo turno e a carga vira piso disfarçado)');
  if (faltas.length) return faltas;
  const conhecidas = new Set(catalogo);
  const erros = [];
  for (const [chave, lista] of Object.entries(mapa)) {
    if (!conhecidas.has(chave)) erros.push(`cargaPorChave: chave "${chave}" fora de catalogoDeChaves`);
    if (!Array.isArray(lista) || lista.length === 0) {
      erros.push(`cargaPorChave: chave "${chave}" precisa de uma lista de ids de capacidade (não vazia)`);
      continue;
    }
    // R10 (capacidade desconhecida) e R14 (item que não existe, ou item em capacidade de ação): a mesma conferência.
    const idsDeAcao = new Set([...idsDasCapacidades].filter((id) => !itensDeConhecimento.has(id)));
    erros.push(...validarRefsDeCarga(lista, { idsDeAcao, conhecimento: itensDeConhecimento }, `cargaPorChave: chave "${chave}"`));
  }
  return erros;
}
