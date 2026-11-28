// Formato do cartão de capacidade sugerida (spec Igris 2026-11-25-cartao-sugerido-e-uso-declarado-do-jev).
// O cartão completo lista todas as funções da capacidade com descrição — 55–90% da mensagem do turno no
// Igris, e os nomes já estão no índice de capacidades. `funcoesSugeridas` aponta só as funções que o anel
// `tool` marcou para o turno; `nenhum` deixa só o índice.

export const FORMATOS_DO_CARTAO = Object.freeze(['completo', 'funcoesSugeridas', 'nenhum']);
export const MAX_FUNCOES_SUGERIDAS = 5;
export const SEM_FUNCOES_SUGERIDAS = 'Capacidade sugerida; funções no índice de capacidades.';

/** @param {unknown} valor @returns {'completo'|'funcoesSugeridas'|'nenhum'} */
export function formatoDoCartao(valor) {
  if (valor === undefined || valor === null) return 'completo';
  if (!FORMATOS_DO_CARTAO.includes(valor)) {
    throw new Error(`cartaoSugerido inválido: "${valor}" (use ${FORMATOS_DO_CARTAO.map((f) => `'${f}'`).join(', ')})`);
  }
  return /** @type {any} */ (valor);
}

/**
 * Refs `<cap>/tool/<fn>` que o anel `tool` marcou como `full` ou `candidate` para a capacidade, da maior
 * nota (`scores.final`) para a menor, sem repetir, até `max`. Sem nota vai para o fim.
 * `permitida` (opcional) tira o que o host nega ANTES de cortar em `max`: filtrar depois deixaria o cartão sem sugestão
 * quando as de maior nota são negadas e há permitidas logo atrás.
 * @param {Array<{ ref?: string, ring?: string, tier?: string, scores?: { final?: number } }>|undefined} explain
 * @param {string} providerId
 * @param {number} [max]
 * @param {(ref: string) => boolean} [permitida]
 * @returns {string[]}
 */
export function funcoesSugeridasDaCapacidade(explain, providerId, max = MAX_FUNCOES_SUGERIDAS, permitida = () => true) {
  const prefixo = `${providerId}/tool/`;
  const melhor = new Map();
  for (const e of Array.isArray(explain) ? explain : []) {
    if (e?.ring !== 'tool' || typeof e.ref !== 'string' || !e.ref.startsWith(prefixo)) continue;
    if (e.tier !== 'full' && e.tier !== 'candidate') continue;
    if (!permitida(e.ref)) continue;
    const nota = Number.isFinite(e.scores?.final) ? e.scores.final : -Infinity;
    if (!melhor.has(e.ref) || melhor.get(e.ref) < nota) melhor.set(e.ref, nota);
  }
  return [...melhor]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, max)
    .map(([ref]) => ref);
}

/** @param {string[]} nomes nomes EXPOSTOS das funções sugeridas @returns {string} */
export function conteudoComFuncoesSugeridas(nomes) {
  return nomes.length ? `Funções sugeridas: ${nomes.join(', ')}` : SEM_FUNCOES_SUGERIDAS;
}

/** Cartão de capacidade de CONHECIMENTO candidata (0.4.0): os itens mais prováveis, só pelo nome. */
export const SEM_ITENS_SUGERIDOS = 'Capacidade sugerida; itens no índice de conhecimento.';

/** @param {string[]} nomes nomes EXPOSTOS dos itens sugeridos @returns {string} */
export function conteudoComItensSugeridos(nomes) {
  return nomes.length ? `Itens sugeridos: ${nomes.join(', ')}` : SEM_ITENS_SUGERIDOS;
}

const LEGENDA_FUNCOES_SUGERIDAS = [
  'Capacidades relacionadas ao seu pedido que ainda NÃO estão carregadas, com as funções mais prováveis '
    + 'para ele. As outras funções de cada uma estão no índice de capacidades.',
  '',
  'Para usar qualquer função: carregue o manual dela pelo NOME DA FUNÇÃO exatamente como aparece '
    + '(nunca o nome da capacidade — capacidade não é chamável). O manual chega, e aí você chama normal.',
  '',
  'Se nada aqui servir, diga o que você quer fazer — nunca invente um nome de função.',
].join('\n');

/**
 * Variante com itens de conhecimento (0.4.0), usada só quando o catálogo tem capacidade de conhecimento: o cartão sugere
 * funções E itens, e item se pede e se lê (não se executa). Não nomeia função de carregar: a orientação de como pedir é a
 * do protocolo e do índice de conhecimento.
 */
const LEGENDA_FUNCOES_E_ITENS_SUGERIDOS = [
  'Capacidades relacionadas ao seu pedido que ainda NÃO estão carregadas, com as funções e os itens de conhecimento '
    + 'mais prováveis para ele. As outras funções estão no índice de capacidades e os outros itens, no índice de conhecimento.',
  '',
  'Para usar uma função: carregue o manual dela pelo NOME DA FUNÇÃO exatamente como aparece (nunca o nome da capacidade '
    + '— capacidade não é chamável). O manual chega, e aí você chama normal.',
  '',
  'Item de conhecimento é texto para ler, não função: peça o item pelo nome exato, leia o que chegar e siga o que ele '
    + 'diz antes de usar o que ele descreve.',
  '',
  'Se nada aqui servir, diga o que você quer fazer — nunca invente um nome de função nem de item.',
].join('\n');

/**
 * Legenda padrão de `candidatos` para o formato. `undefined` = fica a do builder (`legendasPadrao`):
 * `completo` é o cartão de sempre; `nenhum` não renderiza a seção. Com `temConhecimento` (o catálogo tem capacidade de
 * conhecimento), `funcoesSugeridas` usa a variante que também fala de itens; sem ele, a legenda de antes.
 * @param {'completo'|'funcoesSugeridas'|'nenhum'} formato
 * @param {{ temConhecimento?: boolean }} [opcoes]
 * @returns {string|undefined}
 */
export function legendaDoCartao(formato, { temConhecimento = false } = {}) {
  if (formato !== 'funcoesSugeridas') return undefined;
  return temConhecimento ? LEGENDA_FUNCOES_E_ITENS_SUGERIDOS : LEGENDA_FUNCOES_SUGERIDAS;
}
