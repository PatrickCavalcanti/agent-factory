// Capacidade de CONHECIMENTO — declaração, validação e tradução para o registro do Kairos.
//
// O QUE É. Uma capacidade de ação tem funções (o modelo as executa). Uma capacidade de conhecimento
// tem um TEXTO-BASE (`instrucoes`, entra sempre que ela carrega) e ITENS (cada um, um texto que o modelo
// só LÊ). O item é pedido pelo nome, carregado por chave ou por fato, ou trazido pela semântica, e sai
// pelo despejo — a mesma lógica de carga das funções (spec 2026-11-28, K2 e K3).
//
// POR QUE MORA NA FÁBRICA. Regra de domínio ("como escrever um formulário", "como desenhar um gráfico") é
// conteúdo do host, mas a MECÂNICA de carregar, pedir, indexar e despejar trecho de texto é a mesma que a
// fábrica já faz para função. Sem isto cada host reimplementava o seu "carregar regra por chave" ao lado da
// fábrica, e o texto escapava da conta de cache e do despejo (achado do chat do Ariadne: o que a chave
// carregou foi para a cauda da mensagem, fora do prefixo cacheável).
//
// COMO. O item é registrado no Kairos COMO UMA FUNÇÃO SEM EXECUÇÃO (K7): ganha, sem mecanismo novo, nota
// própria no anel de funções, hidratação, pino (`pinned`), `load_capability` e estado de sessão. A fábrica
// só trata o que difere (validação, bloco próprio no system, índice, carga por chave/fato, teto por
// tamanho e despejo por item). O Kairos não muda — a sonda `conhecimento-sonda-kairos.test.js` mede as
// premissas.
//
// Este módulo é PURO: não importa nada.

/** Mesma regra de nome de função do Kairos, mais a proibição de `__` (o separador do nome exposto). */
const ITEM_ID_RE = /^[a-z0-9_]+$/;

/** Capacidade de conhecimento? (`tipo` ausente ou `'acao'` = capacidade de ação, o padrão de sempre.) */
export const ehConhecimento = (cap) => cap?.tipo === 'conhecimento';

const textoNaoVazio = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * Recusas R12 e R13 (REGRAS.md). Devolve as mensagens — vazio = ok. Só olha capacidade que declara `tipo`
 * ou `itens`: catálogo sem conhecimento não passa por nenhuma regra nova.
 *
 * R12 — capacidade de conhecimento mal formada: `tipo` fora de `acao|conhecimento`; conhecimento com
 *   `tools` não vazio (K8: os tipos não se misturam); `itens` em capacidade que não é de conhecimento;
 *   conhecimento sem texto-base e sem item (o bloco ficaria vazio e o host acharia que entregou regra).
 * R13 — item inválido: `id` fora do padrão, com `__` ou repetido; `resumo` vazio ou com quebra de linha;
 *   `texto` que não é texto não vazio nem função; `fixo` que não é booleano. O `id` vira nome que o modelo
 *   copia; resumo de várias linhas quebra o índice de uma linha por item.
 *
 * @param {Array<object>} capacidades
 * @returns {string[]}
 */
export function validarConhecimento(capacidades) {
  const erros = [];
  for (const cap of capacidades ?? []) {
    if (!cap || (cap.tipo === undefined && cap.itens === undefined)) continue;
    const id = cap.id;
    if (cap.tipo !== undefined && cap.tipo !== 'acao' && cap.tipo !== 'conhecimento') {
      erros.push(
        `R12: a capacidade "${id}" declara tipo "${String(cap.tipo)}" — os tipos aceitos são "acao" e "conhecimento".`,
      );
      continue;
    }
    if (!ehConhecimento(cap)) {
      if (cap.itens !== undefined) {
        erros.push(
          `R12: a capacidade "${id}" declara itens, mas não é de conhecimento — itens só existem com tipo: 'conhecimento' (capacidade de ação tem tools).`,
        );
      }
      continue;
    }
    if (Array.isArray(cap.tools) && cap.tools.length > 0) {
      erros.push(
        `R12: a capacidade de conhecimento "${id}" declara tools — conhecimento não tem função para executar; o que o modelo lê vai em itens (e o texto-base em instrucoes).`,
      );
    }
    if (cap.itens !== undefined && !Array.isArray(cap.itens)) {
      erros.push(`R12: a capacidade de conhecimento "${id}" declara itens que não é uma lista.`);
      continue;
    }
    const itens = cap.itens ?? [];
    if (!textoNaoVazio(cap.instrucoes) && itens.length === 0) {
      erros.push(
        `R12: a capacidade de conhecimento "${id}" não tem texto-base (instrucoes) nem itens — carregaria um bloco vazio.`,
      );
    }
    const vistos = new Set();
    for (const item of itens) {
      const idDoItem = item?.id;
      const onde = `a capacidade de conhecimento "${id}", item "${String(idDoItem)}"`;
      if (typeof idDoItem !== 'string' || !ITEM_ID_RE.test(idDoItem)) {
        erros.push(`R13: ${onde}: id fora do padrão ${ITEM_ID_RE} (minúsculas, dígitos e "_").`);
      } else if (idDoItem.includes('__')) {
        erros.push(`R13: ${onde}: o id não pode conter "__" (é o separador do nome "${id}__<item>").`);
      } else if (vistos.has(idDoItem)) {
        erros.push(`R13: ${onde}: id repetido na capacidade.`);
      }
      if (typeof idDoItem === 'string') vistos.add(idDoItem);
      if (!textoNaoVazio(item?.resumo) || /[\r\n]/.test(item.resumo)) {
        erros.push(`R13: ${onde}: resumo deve ser um texto não vazio, de uma linha só (é a linha do índice).`);
      }
      if (!textoNaoVazio(item?.texto) && typeof item?.texto !== 'function') {
        erros.push(`R13: ${onde}: texto deve ser um texto não vazio ou uma função que o devolve.`);
      }
      if (item?.fixo !== undefined && typeof item.fixo !== 'boolean') {
        erros.push(`R13: ${onde}: fixo, quando presente, deve ser booleano.`);
      }
    }
  }
  return erros;
}

/**
 * O que o modelo recebe se tentar EXECUTAR um item (não é função). A orientação depende de o texto já estar ao alcance
 * dele: com `temTexto`, "já está no retorno do carregamento ou no bloco de conhecimento"; sem ele (o item nunca foi
 * carregado), manda carregar com `load_capability`. O padrão é `temTexto: true` (a mensagem de antes).
 * @param {string} capId
 * @param {string} itemId
 * @param {{ nome?: string, temTexto?: boolean }} [opcoes] `nome` = o nome exposto, como o modelo o escreve
 */
export function recusaDeItem(capId, itemId, { nome, temTexto = true } = {}) {
  const n = nome ?? `${capId}__${itemId}`;
  return {
    erro: 'item_de_conhecimento',
    mensagem: temTexto
      ? `"${n}" é texto para ler, não uma função. O texto já está no retorno do carregamento ou no bloco de conhecimento.`
      : `"${n}" é texto para ler, não uma função, e o texto ainda não foi carregado. Peça-o com load_capability (refs: ["${n}"]) e leia o retorno; não há nada para executar.`,
  };
}

/**
 * Item → `NativeToolSpec` do Kairos (K7). O contrato é o TEXTO do item, sem a seção de argumentos
 * (`contratoPadrao` não se aplica: item não tem parâmetros). `pinned` só com `fixo: true` — K9: o item
 * NÃO herda o piso da capacidade, senão "piso" voltaria a significar "tudo sempre".
 */
export function itemParaTool(item, cap) {
  return {
    key: item.id,
    description: `${item.titulo ?? item.id}: ${item.resumo}`,
    ...(item.semanticText ? { semanticText: item.semanticText } : {}),
    ...(Array.isArray(item.exemplos) && item.exemplos.length ? { examples: item.exemplos } : {}),
    inputSchema: { type: 'object', properties: {} },
    effect: 'read',
    ...(item.requires ? { requires: item.requires } : {}),
    contract: item.texto,
    ...(item.fixo === true ? { pinned: true } : {}),
    // Chamado por `call_capability` (nativo). O host que injeta `recusarItemDeConhecimento` no contexto (a fábrica faz, em
    // `registryDoTurno`) sabe se o texto já está ao alcance do modelo; sem ele vale a mensagem padrão.
    handler: async (_args, ctx) => (typeof ctx?.recusarItemDeConhecimento === 'function'
      ? ctx.recusarItemDeConhecimento(cap.id, item.id)
      : recusaDeItem(cap.id, item.id)),
  };
}

/**
 * Refs do catálogo de conhecimento, no formato do Kairos (`<cap>/tool/<item>`).
 * `tamanhos`: `texto.length` quando o texto é string; `null` quando é função (tamanho só se sabe ao ler).
 * `ordem`: por capacidade, as refs dos itens na ordem em que ela os declarou.
 * @returns {{ ids: Set<string>, refs: Set<string>, fixos: Set<string>, tamanhos: Map<string, number|null>,
 *             ordem: Map<string, string[]> }}
 */
export function refsDeConhecimento(capacidades) {
  const ids = new Set();
  const refs = new Set();
  const fixos = new Set();
  const tamanhos = new Map();
  const ordem = new Map();
  for (const cap of capacidades ?? []) {
    if (!ehConhecimento(cap)) continue;
    ids.add(cap.id);
    ordem.set(cap.id, []);
    for (const item of cap.itens ?? []) {
      const ref = `${cap.id}/tool/${item.id}`;
      refs.add(ref);
      ordem.get(cap.id).push(ref);
      if (item.fixo === true) fixos.add(ref);
      tamanhos.set(ref, typeof item.texto === 'string' ? item.texto.length : null);
    }
  }
  return { ids, refs, fixos, tamanhos, ordem };
}
