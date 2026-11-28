import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { systemVazio } from '../src/prompt-builder.js';
import {
  CABECALHO_DO_INDICE_DE_CONHECIMENTO, renderizarIndiceDeConhecimento, contribuicaoDoIndiceDeConhecimento,
} from '../src/conhecimento/indice.js';
import { foraDoPisoComFuncao, renderizarIndiceDeCapacidades } from '../src/indice-de-capacidades.js';

/**
 * Índice de conhecimento (plano 1.4, spec §3.4 e K13): `<knowledge_index>` estável, uma linha por capacidade de
 * conhecimento fora do piso e uma por item NÃO fixo de qualquer capacidade de conhecimento.
 */

const item = (id, extra = {}) => ({ id, titulo: id.toUpperCase(), resumo: `resumo de ${id}`, texto: `texto de ${id}`, ...extra });
const guia = (id, extra = {}) => ({
  id, tipo: 'conhecimento', piso: false, descricao: `Padrões de ${id}. Detalhe que não entra.`, semanticText: `${id} guia`,
  instrucoes: `base de ${id}`, itens: [item('a'), item('b', { fixo: true }), item('c', { titulo: 'FormC' })], ...extra,
});
const acao = (id, extra = {}) => ({
  id, descricao: `Capacidade ${id}.`, tools: [{ name: 'fazer', description: 'Faz.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}) }], ...extra,
});

// ── texto ────────────────────────────────────────────────────────────────────────────────────────

test('cabeçalho constante (bloco estável: não mudar um byte depois da 0.4.0)', () => {
  assert.equal(CABECALHO_DO_INDICE_DE_CONHECIMENTO, [
    'Conhecimento disponível que não está carregado — uma linha por item. As capacidades de conhecimento',
    'carregadas aparecem em <knowledge>. Se o trabalho precisa de um item desta lista, peça o texto com',
    '`load_capability` (nome exato, como aqui) antes de usar o que ele descreve. O id da capacidade também',
    'pode ser pedido: traz os padrões dela.',
  ].join('\n'));
});

test('formato exato: capacidades por id, 1ª frase da descrição, itens não fixos na ordem da declaração', () => {
  const texto = renderizarIndiceDeConhecimento([guia('guia-z'), acao('agenda'), guia('guia-a')]);
  assert.equal(texto, [
    '<knowledge_index>',
    CABECALHO_DO_INDICE_DE_CONHECIMENTO,
    '',
    '- guia-a — Padrões de guia-a.',
    '  - guia-a__a — A: resumo de a',
    '  - guia-a__c — FormC: resumo de c',
    '- guia-z — Padrões de guia-z.',
    '  - guia-z__a — A: resumo de a',
    '  - guia-z__c — FormC: resumo de c',
    '</knowledge_index>',
  ].join('\n'));
});

test('item fixo não aparece; item sem título usa o id', () => {
  const texto = renderizarIndiceDeConhecimento([guia('g', { itens: [item('a', { fixo: true }), { id: 'sem_titulo', resumo: 'r', texto: 't' }] })]);
  assert.doesNotMatch(texto, /g__a /);
  assert.match(texto, /- g__sem_titulo — sem_titulo: r/);
});

test('capacidade de PISO: só os itens não fixos aparecem, agrupados sob a linha dela; sem item listável, nada', () => {
  const comItem = renderizarIndiceDeConhecimento([guia('regras', { piso: false }), guia('base', { piso: true })]);
  assert.match(comItem, /- base — Padrões de base\.\n  - base__a — A: resumo de a/);
  const semItemListavel = renderizarIndiceDeConhecimento([guia('base', { piso: true, itens: [item('a', { fixo: true })] })]);
  assert.equal(semItemListavel, '');
});

test('capacidade fora do piso sem itens (só texto-base) é listada pelo id, para poder ser pedida', () => {
  const texto = renderizarIndiceDeConhecimento([guia('so-base', { itens: undefined })]);
  assert.equal(texto, ['<knowledge_index>', CABECALHO_DO_INDICE_DE_CONHECIMENTO, '', '- so-base — Padrões de so-base.', '</knowledge_index>'].join('\n'));
});

test('capacidade fora do piso com todos os itens fixos é listada pelo id (o id traz o texto-base e os fixos)', () => {
  const texto = renderizarIndiceDeConhecimento([guia('g', { itens: [item('a', { fixo: true })] })]);
  assert.match(texto, /- g — Padrões de g\.\n<\/knowledge_index>$/);
});

test('sem capacidade de conhecimento: vazio e nenhuma contribuição', () => {
  assert.equal(renderizarIndiceDeConhecimento([acao('agenda')]), '');
  assert.equal(renderizarIndiceDeConhecimento(), '');
  assert.equal(contribuicaoDoIndiceDeConhecimento([acao('agenda')]), null);
});

test('cabeçalho do host substitui o padrão', () => {
  const texto = renderizarIndiceDeConhecimento([guia('g')], { cabecalho: 'O CABECALHO DO HOST' });
  assert.match(texto, /^<knowledge_index>\nO CABECALHO DO HOST\n\n- g/);
});

test('prefixarTools false anuncia o nome cru do item', () => {
  const texto = renderizarIndiceDeConhecimento([guia('g', { prefixarTools: false })]);
  assert.match(texto, /  - a — A: resumo de a/);
});

test('a descrição vazia não gera separador', () => {
  const texto = renderizarIndiceDeConhecimento([guia('g', { descricao: '' })]);
  assert.match(texto, /^- g$/m);
});

// ── contribuição ─────────────────────────────────────────────────────────────────────────────────

test('contribuição de piso system:stable, não volátil, com a prioridade do host (padrão 49.6)', async () => {
  const c = contribuicaoDoIndiceDeConhecimento([guia('g')], { prioridade: 49.6 });
  assert.equal(c.ref, 'orquestrador/stable/knowledge-index');
  assert.equal(c.floor, true);
  assert.equal(c.volatil, false);
  assert.equal(c.destination, 'system:stable');
  assert.equal(c.priority, 49.6);
  assert.equal(await c.read(), renderizarIndiceDeConhecimento([guia('g')]));
  assert.equal(contribuicaoDoIndiceDeConhecimento([guia('g')]).priority, 49.6, 'prioridade padrão');
});

// ── o índice de capacidades continua só de ação ──────────────────────────────────────────────────

test('foraDoPisoComFuncao e o índice de capacidades ignoram capacidade de conhecimento', () => {
  assert.equal(foraDoPisoComFuncao(guia('g')), false);
  assert.equal(foraDoPisoComFuncao(guia('g', { tools: [{ name: 'x' }] })), false, 'nem se tiver tools (a R12 já recusa)');
  assert.equal(foraDoPisoComFuncao(acao('notas', { piso: false })), true);
  const texto = renderizarIndiceDeCapacidades([guia('g'), acao('notas', { piso: false })]);
  assert.match(texto, /notas/);
  assert.doesNotMatch(texto, /\bg\b/);
});

// ── fábrica inteira ──────────────────────────────────────────────────────────────────────────────

const ESTADO = { system: systemVazio(), turno: 0, kairos: { loadedProviders: [], consciousTools: [], hydratedTools: [], loadedSkills: [], recentUse: [] } };
const provider = () => ({
  name: 'fake', model: 'f',
  capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
  async generate() { return { text: JSON.stringify({ blocos: [{ chat: 'Pronto.', comandos: [] }] }), stopReason: 'completed' }; },
});
const embedder = {
  modelSlug: 'fake-test-v1',
  async embed(texto) { const v = new Array(8).fill(0); for (const ch of texto) v[ch.charCodeAt(0) % 8] += 1; const n = Math.hypot(...v) || 1; return v.map((x) => x / n); },
};
const montar = (capacidades, extra = {}) => criarOrquestrador({
  base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente.</identidade>' }],
  capacidades, embedder, protocolo: 'envelope', protocoloOpts: { headless: true }, provider, decorarTool: (n, d) => d, ...extra,
});

test('o índice entra no system sem depender de indiceDeCapacidades, antes de <capabilities> e depois das contribuições estáveis anteriores', async () => {
  const o = montar([acao('agenda'), guia('guia-cadastro')], {
    contribuicoes: [{ ref: 'host/piso/regras', kind: 'regra', floor: true, volatil: false, destination: 'system:stable', priority: 10, read: async () => 'REGRAS-DO-HOST' }],
  });
  const r = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time', estado: ESTADO });
  await o.fechar();
  const s = r.payload.system;
  assert.match(s, /<knowledge_index>/);
  assert.doesNotMatch(s, /<capability_index>/, 'o índice de capacidades segue desligado');
  assert.ok(s.indexOf('REGRAS-DO-HOST') < s.indexOf('<knowledge_index>'));
  assert.ok(s.indexOf('<knowledge_index>') < s.indexOf('<capabilities>'));
  assert.match(s, /- guia-cadastro — Padrões de guia-cadastro\.\n {2}- guia-cadastro__a — A: resumo de a/);
  assert.doesNotMatch(s, /guia-cadastro__b — /, 'item fixo fora do índice');
});

test('o texto do índice é o mesmo em todos os turnos (calculado uma vez na montagem)', async () => {
  const o = montar([acao('agenda'), guia('guia-cadastro')]);
  const t1 = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time', estado: ESTADO });
  const t2 = await o.executarTurno({ texto: 'quero outra coisa completamente diferente agora', estado: t1.estado, historico: t1.historico });
  await o.fechar();
  const bloco = (s) => s.match(/<knowledge_index>[\s\S]*?<\/knowledge_index>/)[0];
  assert.equal(bloco(t1.payload.system), bloco(t2.payload.system));
});

test('catálogo sem capacidade de conhecimento: nenhum <knowledge_index>', async () => {
  const o = montar([acao('agenda')]);
  const r = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time', estado: ESTADO });
  await o.fechar();
  assert.doesNotMatch(r.payload.system, /knowledge_index/);
});

test('a posição do índice é do host (K20): conhecimento.prioridadeDoIndice', async () => {
  const o = montar([acao('agenda'), guia('guia-cadastro')], { conhecimento: { prioridadeDoIndice: 60 } });
  const r = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time', estado: ESTADO });
  await o.fechar();
  assert.ok(r.payload.system.indexOf('<capabilities>') < r.payload.system.indexOf('<knowledge_index>'));
});

test('empate de prioridade do índice com uma contribuição do host é recusado na montagem', async () => {
  const o = montar([acao('agenda'), guia('guia-cadastro')], {
    contribuicoes: [{ ref: 'host/piso/regras', kind: 'regra', floor: true, volatil: false, destination: 'system:stable', priority: 49.6, read: async () => 'X' }],
  });
  await assert.rejects(() => o.executarTurno({ texto: 'oi pessoal, tudo bem por aí hoje', estado: ESTADO }), /49\.6/);
  await o.fechar();
});

test('R9 não muda: indiceDeCapacidades ligado só com conhecimento (sem capacidade de ação fora do piso) continua recusado', async () => {
  const o = montar([acao('agenda'), guia('guia-cadastro')], { indiceDeCapacidades: true });
  await assert.rejects(() => o.executarTurno({ texto: 'oi pessoal, tudo bem por aí hoje', estado: ESTADO }), /indiceDeCapacidades ligado sem capacidade fora do piso/);
  await o.fechar();
});

test('com indiceDeCapacidades e conhecimento, os dois índices convivem, cada um com o seu escopo', async () => {
  const o = montar([acao('agenda'), acao('notas', { piso: false, semanticText: 'notas anotar lembrete' }), guia('guia-cadastro')], { indiceDeCapacidades: true });
  const r = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time', estado: ESTADO });
  await o.fechar();
  const s = r.payload.system;
  const capacidades = s.match(/<capability_index>[\s\S]*?<\/capability_index>/)[0];
  assert.match(capacidades, /notas/);
  assert.doesNotMatch(capacidades, /guia-cadastro/);
  const conhecimento = s.match(/<knowledge_index>[\s\S]*?<\/knowledge_index>/)[0];
  assert.match(conhecimento, /guia-cadastro/);
  assert.doesNotMatch(conhecimento, /notas/);
  assert.ok(s.indexOf('<capability_index>') < s.indexOf('<knowledge_index>'), '49.5 antes de 49.6');
});
