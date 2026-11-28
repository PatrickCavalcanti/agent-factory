// Índice de conhecimento: o bloco `<knowledge_index>` do system.
//
// O QUE É. Uma linha por capacidade de conhecimento fora do piso (que o modelo pode pedir pelo id) e uma linha por
// item NÃO fixo de qualquer capacidade de conhecimento, de piso ou não. O modelo fica sabendo o que existe e o que
// cada item é, e pede o texto pelo nome exato (`load_capability`) antes de usar o que ele descreve.
//
// POR QUE EXISTE (K13). Item não fixo só entra no prompt se a chave, o fato, a semântica ou o pedido do modelo o
// trouxerem. Sem uma lista, o modelo não tem como pedir o que não sabe que existe: é a rede de segurança contra o
// "não sei que não sei" — o mesmo papel do índice de capacidades (`indice-de-capacidades.js`) para as de ação.
//
// ESTABILIDADE. O texto é calculado UMA vez, na montagem do catálogo, e vai num bloco `system:stable` dentro do
// prefixo do cache. O bloco de conhecimento carregado (`<knowledge>`) não repete a lista: só mostra o que tem texto.
// O cabeçalho é bloco estável: NÃO mudar um byte depois da 0.4.0 (quebra o cache de quem já o usa); o host que quer
// outro texto passa `cabecalho`.
//
// POR QUE MORA NA FÁBRICA. O texto precisa casar com o nome exposto (`nomeExposto`) e com o `load_capability`, que são
// desta fábrica, e entra na mesma validação de prioridade das demais contribuições estáveis.
import { nomeExposto } from '../capacidades.js';
import { primeiraFraseDaDescricao } from '../primeira-frase.js';
import { ehConhecimento } from './declaracao.js';

/** Cabeçalho do bloco. Constante e estável. */
export const CABECALHO_DO_INDICE_DE_CONHECIMENTO = [
  'Conhecimento disponível que não está carregado — uma linha por item. As capacidades de conhecimento',
  'carregadas aparecem em <knowledge>. Se o trabalho precisa de um item desta lista, peça o texto com',
  '`load_capability` (nome exato, como aqui) antes de usar o que ele descreve. O id da capacidade também',
  'pode ser pedido: traz os padrões dela.',
].join('\n'); // bloco estável: não mudar um byte depois da 0.4.0

const porId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const itensDe = (cap) => (Array.isArray(cap.itens) ? cap.itens : []);

/**
 * Texto do índice, ou '' quando não há o que listar. Lista toda capacidade de conhecimento fora do piso (pode ser
 * pedida pelo id) e todo item não fixo de qualquer capacidade de conhecimento. Capacidade de piso só aparece quando
 * tem item listável (a linha dela serve para agrupar os itens). Capacidades por `id`; itens na ordem da declaração.
 * @param {Array<object>} [capacidades] `CapacidadeDeclarada[]`
 * @param {{ cabecalho?: string }} [opcoes]
 */
export function renderizarIndiceDeConhecimento(capacidades = [], { cabecalho } = {}) {
  const linhas = [];
  for (const cap of capacidades.filter(ehConhecimento).sort(porId)) {
    const listaveis = itensDe(cap).filter((item) => item.fixo !== true);
    if (cap.piso !== false && listaveis.length === 0) continue;
    const primeira = primeiraFraseDaDescricao(cap.descricao);
    linhas.push(`- ${cap.id}${primeira ? ` — ${primeira}.` : ''}`);
    for (const item of listaveis) {
      const nome = nomeExposto(cap.id, item.id, { prefixar: cap.prefixarTools !== false });
      linhas.push(`  - ${nome} — ${item.titulo ?? item.id}: ${item.resumo}`);
    }
  }
  if (!linhas.length) return '';
  return ['<knowledge_index>', cabecalho ?? CABECALHO_DO_INDICE_DE_CONHECIMENTO, '', ...linhas, '</knowledge_index>'].join('\n');
}

/**
 * Contribuição de piso `system:stable` com o índice, ou `null` quando não há o que listar (host sem conhecimento
 * não ganha contribuição nenhuma). O texto é calculado uma vez, na criação.
 * @param {Array<object>} capacidades
 * @param {{ prioridade?: number, cabecalho?: string, classe?: 'estavel' | 'volatil' }} [opcoes] `prioridade` padrão 49,6
 *   (bloco de capacidades − 0,4); `classe` padrão 'estavel' (o host pode marcar o índice volátil: o corte do system
 *   cai antes dele).
 */
export function contribuicaoDoIndiceDeConhecimento(capacidades, { prioridade = 49.6, cabecalho, classe = 'estavel' } = {}) {
  const texto = renderizarIndiceDeConhecimento(capacidades, { cabecalho });
  if (!texto) return null;
  return {
    ref: 'orquestrador/stable/knowledge-index',
    kind: 'knowledge',
    description: 'knowledge-index',
    floor: true,
    volatil: classe === 'volatil',
    destination: 'system:stable',
    priority: prioridade,
    read: async () => texto,
  };
}
