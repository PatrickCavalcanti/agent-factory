import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { usadasDoTurno, protecaoDoDespejo } from '../src/despejo/costura.js';
import { ESTADO_INICIAL, embedderPalavras } from './helpers-conhecimento.js';

/**
 * 0.4.2: a capacidade de AÇÃO carregada pela chave ou pelo fato conta como em uso enquanto o host a determinar,
 * como o conhecimento já contava (CAPACIDADES.md §13.6). Antes ela saía depois de `x` mensagens e a chave a recarregava
 * no turno seguinte (ida e volta que reescreve o cache). O que a chave trouxe NESTE turno não sai nele; quando a chave
 * sai, o relógio de `x` começa da última vez em que ela a segurou.
 */

const respostaEnvelope = (chat) => JSON.stringify({ blocos: [{ chat, comandos: [] }] });
const provider = () => ({
  name: 'fake', model: 'f',
  capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
  async generate() { return { text: respostaEnvelope('fim'), stopReason: 'completed' }; },
});

const acao = (id, manual) => ({
  id, piso: false, descricao: `Capacidade ${id}.`, semanticText: `zzz ${id} nunca casa`,
  tools: [{ name: 'listar', description: manual, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}), fixa: false }],
});
const AGENDA = acao('agenda', 'MANUAL-AGENDA');
const OUTRA = acao('outra', 'MANUAL-OUTRA');
// `cargaPorFato` exige ao menos uma capacidade de conhecimento declarada (R16); este guia só cumpre isso.
const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Guia.', semanticText: 'zzz guia nunca casa', instrucoes: 'TEXTO-BASE',
  itens: [{ id: 'a', titulo: 'a', resumo: 'resumo de a', texto: 'DOC-A' }],
};

async function conversa({ turnos, chavesDoTurno = () => ['k'], extra = {}, x = 2, capacidades = [AGENDA, OUTRA] }) {
  const o = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>A.</identidade>' }],
    capacidades, embedder: embedderPalavras(), protocolo: 'envelope', protocoloOpts: { headless: true }, provider, decorarTool: (n, d) => d,
    despejo: { cauda: true, despejo: true, x, pausaMin: 0 },
    catalogoDeChaves: ['k'], chaves: (ctx) => ctx.chaves,
    ...extra,
  });
  const sistemas = [];
  const resultados = [];
  let estado = ESTADO_INICIAL;
  let historico = [];
  for (let i = 0; i < turnos; i += 1) {
    const t = await o.executarTurno({ texto: `conversa qualquer numero ${i}`, estado, historico, ctx: { chaves: chavesDoTurno(i) }, medidasDoCache: { ultimaChamadaEm: Date.now() - 60_000 } });
    sistemas.push(t.payload.system);
    resultados.push(t);
    estado = t.estado;
    historico = t.historico;
  }
  await o.fechar();
  return { sistemas, resultados };
}

test('contrato (passa sem a correção) — usadasDoTurno: a capacidade de ação carregada pela chave conta como uso da capacidade, sem promover função', () => {
  const r = usadasDoTurno({ operacoes: [], nomeParaRef: new Map(), emUsoPorCarga: [{ ref: null, capId: 'agenda' }] });
  assert.deepEqual(r.usadas, [{ ref: null, capId: 'agenda' }]);
  assert.deepEqual([...r.usadasCaps], ['agenda']);
  assert.equal(r.usadasRefs.size, 0);
});

test('contrato (passa sem a correção) — protecaoDoDespejo: a capacidade de ação que a chave trouxe neste turno não sai nele', () => {
  const marcadosBrutos = { capacidades: ['agenda', 'outra'], funcoes: [] };
  const base = { marcadosBrutos, refsDoLoop: [], capacidades: [], sinalForte: () => false };
  assert.deepEqual(protecaoDoDespejo({ ...base, emUsoPorCarga: [{ ref: null, capId: 'agenda' }] }).marcados.capacidades, ['outra']);
});

test('a capacidade de ação que a chave segura não sai, mesmo sem nenhum uso do modelo', async () => {
  const { sistemas, resultados } = await conversa({ turnos: 8, extra: { cargaPorChave: { k: ['agenda'] } } });
  for (const [i, s] of sistemas.entries()) assert.match(s, /MANUAL-AGENDA/, `turno ${i}`);
  for (const [i, r] of resultados.entries()) assert.ok(!(r.despejo?.descartaveis?.capacidades ?? []).includes('agenda'), `turno ${i} não marcou a agenda`);
});

test('a capacidade de ação que a chave soltou sai só depois de x mensagens contadas da última vez em que a chave a segurou', async () => {
  const { sistemas } = await conversa({
    turnos: 9, x: 2,
    chavesDoTurno: (i) => (i < 2 ? ['k'] : []),
    extra: { cargaPorChave: { k: ['agenda'] } },
  });
  assert.match(sistemas[0], /MANUAL-AGENDA/);
  assert.match(sistemas[3], /MANUAL-AGENDA/, 'a chave saiu, mas dentro de x a capacidade fica');
  assert.doesNotMatch(sistemas[8], /MANUAL-AGENDA/, 'sem a chave e sem uso, a capacidade saiu');
});

test('a carga por fato também segura a capacidade de ação', async () => {
  const { sistemas } = await conversa({ turnos: 7, capacidades: [AGENDA, OUTRA, GUIA], extra: { cargaPorFato: () => ['agenda'] } });
  for (const [i, s] of sistemas.entries()) assert.match(s, /MANUAL-AGENDA/, `turno ${i}`);
});

test('a capacidade carregada por uma chave que depois soltou sai pelo despejo; a que a outra chave segura fica', async () => {
  const { sistemas } = await conversa({
    turnos: 9, x: 2,
    chavesDoTurno: (i) => (i < 2 ? ['k', 'j'] : ['k']),
    extra: { catalogoDeChaves: ['k', 'j'], cargaPorChave: { k: ['agenda'], j: ['outra'] } },
  });
  assert.match(sistemas[0], /MANUAL-OUTRA/, 'a chave j a carregou');
  assert.doesNotMatch(sistemas[8], /MANUAL-OUTRA/, 'sem chave e sem uso, a outra saiu');
  assert.match(sistemas[8], /MANUAL-AGENDA/, 'a que a chave k segura fica');
});
