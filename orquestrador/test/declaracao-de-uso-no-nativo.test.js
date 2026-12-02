import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { ESTADO_INICIAL, montarConhecimento } from './helpers-conhecimento.js';
import { normalizarDeclaracaoDeUso, conferirDeclaracao, NOME_PADRAO_DA_DECLARACAO } from '../src/declaracao-de-uso.js';

/**
 * 0.4.4, `declaracaoDeUso`: no protocolo `nativo` o modelo não tem `_contribuicoes_usadas`. A fábrica registra uma função de
 * controle em que ele diz quais itens de conhecimento do contexto do turno seguiu; conta como uso pelo caminho do envelope (o
 * item da cauda marcado sobe ao system no turno seguinte). Opcional para o modelo: sem marcar, nada quebra.
 */

const SEMANTICA = 'formulario cadastro zap contato conversa';
const item = (id, texto, extra = {}) => ({ id, titulo: id, resumo: `resumo de ${id}`, texto, ...extra });
const tool = (name) => ({ name, description: `Faz ${name}.`, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}), fixa: false });
const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes de cadastro.', semanticText: SEMANTICA,
  instrucoes: 'TEXTO-BASE',
  itens: [item('a', 'DOC-A', { semanticText: SEMANTICA }), item('b', 'DOC-B'), item('c', 'DOC-C', { semanticText: SEMANTICA, requires: ['admin'] })],
};
const AGENDA = { id: 'agenda', piso: false, descricao: 'Agenda.', semanticText: 'zzz agenda nunca casa', tools: [tool('listar')] };
const DESPEJO = { cauda: true, despejo: true, x: 2, pausaMin: 0 };
const SEM_RELACAO = 'conversa qualquer sem relacao com nada';
const marcar = (itens) => [{ tool: NOME_PADRAO_DA_DECLARACAO, args: { itens } }];

async function doisTurnos({ roteiro = [], declaracaoDeUso = true, can, despejo = DESPEJO }) {
  // `declaracaoDeUso: null` = sem o campo.
  const { o, visto } = montarConhecimento({
    protocolo: 'nativo', capacidades: [AGENDA, GUIA], roteiro,
    extra: { despejo, ...(declaracaoDeUso !== null ? { declaracaoDeUso } : {}), ...(can ? { can } : {}) },
  });
  const t1 = await o.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {}, medidasDoCache: { ultimaChamadaEm: Date.now() - 60_000 } });
  const t2 = await o.executarTurno({ texto: SEM_RELACAO, estado: t1.estado, historico: t1.historico, ctx: {}, medidasDoCache: { ultimaChamadaEm: Date.now() - 60_000 } });
  await o.fechar();
  return { t1, t2, visto };
}

/** O que voltou da função, como o modelo o lê na volta seguinte do turno 1. */
const retornoDaMarcacao = (visto) => visto.voltas[1] ?? '';

test('o item da cauda marcado pelo modelo sobe ao system no turno seguinte; a função responde o que marcou', async () => {
  const { t1, t2, visto } = await doisTurnos({ roteiro: [marcar(['guia__a'])] });
  assert.ok(t1.despejo.caudaFuncoes.includes('guia/tool/a'), 'o item chegou pela semântica');
  assert.deepEqual(t1.declaracaoDeUso, { itens: ['guia/tool/a'] });
  assert.match(retornoDaMarcacao(visto), /"marcados": \[\s*"guia__a"\s*\]/);
  assert.match(t2.payload.system, /DOC-A/);
  assert.doesNotMatch(t2.payload.system, /DOC-B/);
});

test('sem marcar, o item da cauda não sobe (a marcação é opcional e o turno segue igual)', async () => {
  const { t1, t2 } = await doisTurnos({});
  assert.deepEqual(t1.declaracaoDeUso, { itens: [] });
  assert.doesNotMatch(t2.payload.system, /DOC-A/);
});

test('a função é anunciada só com o campo; sem ele a saída não ganha a chave', async () => {
  const nomes = (visto) => (visto.requests[0].tools ?? []).map((t) => t.name);
  const com = await doisTurnos({});
  assert.ok(nomes(com.visto).includes(NOME_PADRAO_DA_DECLARACAO), `anunciada: ${nomes(com.visto)}`);
  const sem = await doisTurnos({ declaracaoDeUso: null });
  assert.ok(!nomes(sem.visto).includes(NOME_PADRAO_DA_DECLARACAO), 'não anunciada');
  assert.equal('declaracaoDeUso' in sem.t1, false);
});

test('item fora do contexto do turno, nome desconhecido e item negado pelo `can` são ignorados e não contam', async () => {
  const { t1, t2, visto } = await doisTurnos({
    roteiro: [marcar(['guia__b', 'nao_existe', 'guia__c'])],
    can: (requires) => !(requires ?? []).includes('admin'),
  });
  const retorno = retornoDaMarcacao(visto);
  assert.match(retorno, /"marcados": \[\]/);
  assert.match(retorno, /não está no seu contexto neste turno/);
  assert.match(retorno, /não é um item de conhecimento/);
  assert.match(retorno, /não está disponível/);
  assert.deepEqual(t1.declaracaoDeUso, { itens: [] });
  assert.doesNotMatch(t2.payload.system, /DOC-B|DOC-C/);
});

test('turno cancelado não conta a marcação', async () => {
  const controlador = new AbortController();
  let n = 0;
  const provider = () => ({
    name: 'fake', model: 'f',
    capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: true, backgroundRuns: false, preferredToolProtocol: 'provider_native' },
    async generate() {
      n += 1;
      if (n === 1) return { text: '', stopReason: 'tool_calls', toolCalls: [{ id: 't0', toolName: NOME_PADRAO_DA_DECLARACAO, args: { itens: ['guia__a'] } }] };
      controlador.abort();
      await new Promise((r) => setTimeout(r, 20));
      return { text: 'fim', stopReason: 'completed' };
    },
  });
  const { o } = montarConhecimento({ protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { provider, despejo: DESPEJO, declaracaoDeUso: true } });
  const t1 = await o.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {}, abortSignal: controlador.signal });
  await o.fechar();
  assert.equal(t1.resultado?.type ?? t1.type, 'cancelled');
  assert.deepEqual(t1.declaracaoDeUso, { itens: [] });
});

test('R20: valor inválido, protocolo que não é nativo, sem conhecimento, sem despejo e nome ocupado recusam a montagem', async () => {
  const casos = [
    { protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { despejo: DESPEJO, declaracaoDeUso: 'sim' } },
    { protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { despejo: DESPEJO, declaracaoDeUso: { outro: 1 } } },
    { protocolo: 'envelope', capacidades: [AGENDA, GUIA], extra: { despejo: DESPEJO, declaracaoDeUso: true } },
    { protocolo: 'nativo', capacidades: [AGENDA], extra: { despejo: DESPEJO, declaracaoDeUso: true } },
    { protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { declaracaoDeUso: true } },
    { protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { despejo: DESPEJO, declaracaoDeUso: { nome: 'load_capability' } } },
  ];
  for (const caso of casos) {
    let erro;
    try {
      const { o } = montarConhecimento(caso);
      await o.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {} });
      await o.fechar();
    } catch (e) { erro = e; }
    assert.match(String(erro?.message ?? erro), /R20/, `recusa: ${JSON.stringify(caso.extra.declaracaoDeUso)} / ${caso.protocolo}`);
  }
});

test('normalizar: padrões, nome e descrição do host', () => {
  const base = { protocolo: 'nativo', temConhecimento: true, despejoLigado: true, nomesOcupados: new Set() };
  assert.equal(normalizarDeclaracaoDeUso(undefined, base), null);
  assert.equal(normalizarDeclaracaoDeUso(false, base), null);
  assert.equal(normalizarDeclaracaoDeUso(true, base).nome, NOME_PADRAO_DA_DECLARACAO);
  assert.deepEqual(normalizarDeclaracaoDeUso({ nome: 'segui', descricao: 'Diga o que seguiu.' }, base), { nome: 'segui', descricao: 'Diga o que seguiu.' });
});

test('conferir: argumento que não é lista e repetidos', () => {
  const f = { resolver: (n) => (n === 'g__a' ? { nomeExposto: 'g__a', ref: 'g/tool/a' } : null), aoAlcance: () => true, negado: () => false };
  assert.deepEqual(conferirDeclaracao(['g__a', 'g__a'], f), { marcados: [{ nome: 'g__a', ref: 'g/tool/a' }], ignorados: [] });
  assert.equal(conferirDeclaracao('g__a', f).marcados.length, 0);
  const ambiguo = conferirDeclaracao(['a'], { ...f, resolver: () => ({ ambiguo: true }) });
  assert.match(ambiguo.ignorados[0].motivo, /ambíguo/);
});
