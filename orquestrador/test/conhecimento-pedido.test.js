import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { systemVazio } from '../src/prompt-builder.js';
import {
  textoDoItem, textoDaCapacidade, semLinhaDeExecucao,
} from '../src/conhecimento/pedido.js';

/**
 * Pedido de item e de capacidade de conhecimento pelo `load_capability` (plano 1.2, spec §3.2, §5.3).
 *
 * O que o modelo lê na volta da chamada é capturado em `req.messages` do 2º `generate` (molde de
 * `linha-de-execucao-do-kairos.test.js`); o que o turno seguinte tem no system, em `payload.system`.
 */

const ESTADO_KAIROS_VAZIO = { loadedProviders: [], consciousTools: [], hydratedTools: [], loadedSkills: [], recentUse: [] };
const ESTADO_INICIAL = { system: systemVazio(), turno: 0, kairos: ESTADO_KAIROS_VAZIO };
const LINHA_DE_EXECUCAO = 'Para executar: call_capability';

const GUIA = {
  id: 'guia-cadastro',
  tipo: 'conhecimento',
  piso: false,
  descricao: 'Padrões de tela de cadastro.',
  semanticText: 'cadastro formulario campo de data pesquisa de registros',
  instrucoes: 'TEXTO-BASE-DO-GUIA',
  itens: [
    { id: 'ok_form_container', titulo: 'OkFormContainer', resumo: 'container do formulario', texto: 'DOC-OK-FORM', fixo: true },
    { id: 'form_date_input', titulo: 'FormDateInput', resumo: 'campo de data, civil ou instante', texto: 'DOC-FORM-DATE' },
    { id: 'pesquisa_de_registros', titulo: 'PesquisaDeRegistros', resumo: 'lupa com busca', texto: async () => 'DOC-PESQUISA' },
  ],
};

const GUIA_SEM_FIXO = {
  id: 'guia-grafico',
  tipo: 'conhecimento',
  piso: false,
  descricao: 'Regras de gráfico.',
  semanticText: 'grafico barras pizza indicador',
  instrucoes: 'TEXTO-BASE-DO-GRAFICO',
  itens: [{ id: 'chart_card', titulo: 'ChartCard', resumo: 'cartao de grafico', texto: 'DOC-CHART' }],
};

const AGENDA = {
  id: 'agenda',
  descricao: 'Consulta a agenda.',
  semanticText: 'agenda reuniao compromisso horario marcar',
  tools: [{ name: 'listar', description: 'Lista eventos.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ eventos: [] }) }],
};

function embedderPalavras() {
  const dim = 64;
  const hash = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % dim; };
  return {
    modelSlug: 'fake-test-v1',
    async embed(texto) {
      const v = new Array(dim).fill(0);
      for (const palavra of texto.toLowerCase().split(/[^a-zà-ú0-9]+/).filter(Boolean)) v[hash(palavra)] += 1;
      const norma = Math.hypot(...v) || 1;
      return v.map((x) => x / norma);
    },
  };
}

const respostaEnvelope = (chat, comandos = []) => JSON.stringify({
  blocos: [{ chat, comandos: comandos.map((c) => ({ tool: c.tool, args: JSON.stringify(c.args) })) }],
});
const FIM_ENVELOPE = respostaEnvelope('Pronto.');

/** Provider falso: 1ª resposta chama `comandos`; a seguinte fecha. Guarda o que o modelo leu na volta. */
function provedorDoEnvelope(comandos) {
  const visto = { depois: '' };
  let n = 0;
  const provider = () => ({
    name: 'fake', model: 'f',
    capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
    async generate(req) {
      n += 1;
      if (n === 1) return { text: respostaEnvelope('Carregando.', comandos), stopReason: 'completed' };
      visto.depois = req.messages.filter((m) => m.role !== 'system').map((m) => String(m.content)).join('\n');
      return { text: FIM_ENVELOPE, stopReason: 'completed' };
    },
  });
  return { provider, visto };
}

/** Provider falso no protocolo nativo (meta-tools como funções do provider). */
function provedorNativo(chamadas) {
  const visto = { depois: '' };
  let n = 0;
  const provider = () => ({
    name: 'fake', model: 'f',
    capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: true, backgroundRuns: false, preferredToolProtocol: 'provider_native' },
    async generate(req) {
      n += 1;
      if (n === 1) return { text: '', stopReason: 'tool_calls', toolCalls: chamadas.map((c, i) => ({ id: `t${i}`, toolName: c.tool, args: c.args })) };
      visto.depois = req.messages.filter((m) => m.role !== 'system').map((m) => String(m.content)).join('\n');
      return { text: 'fim', stopReason: 'completed' };
    },
  });
  return { provider, visto };
}

function montar({ protocolo = 'envelope', provider, capacidades = [AGENDA, GUIA, GUIA_SEM_FIXO], extra = {} }) {
  return criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente.</identidade>' }],
    capacidades,
    embedder: embedderPalavras(),
    protocolo,
    ...(protocolo === 'envelope' ? { protocoloOpts: { headless: true } } : {}),
    provider,
    decorarTool: (n, d) => d,
    ...extra,
  });
}

const vezes = (texto, trecho) => texto.split(trecho).length - 1;
const TEXTO_SEM_RELACAO = 'preciso marcar uma reunião com o time amanhã de manhã';

// ── funções puras de pedido.js ───────────────────────────────────────────────────────────────────

test('textoDoItem: cabeçalho com o nome exposto e o texto', () => {
  assert.equal(textoDoItem({ nome: 'guia__a', texto: 'CORPO' }), '## guia__a\nCORPO');
});

test('textoDaCapacidade: texto-base, fixos e a lista dos itens que se pedem pelo nome', () => {
  const t = textoDaCapacidade({
    id: 'guia',
    instrucoes: 'BASE',
    fixos: [{ nome: 'guia__f1', texto: 'FIXO-1' }],
    itensPediveis: [{ nome: 'guia__a', titulo: 'A', resumo: 'resumo a' }, { nome: 'guia__b', titulo: 'B', resumo: 'resumo b' }],
  });
  assert.match(t, /^## Conhecimento guia\nBASE\n/);
  assert.ok(t.includes('## guia__f1\nFIXO-1'));
  assert.ok(t.includes('- guia__a — A: resumo a'));
  assert.ok(t.includes('- guia__b — B: resumo b'));
  assert.ok(t.indexOf('FIXO-1') < t.indexOf('- guia__a'), 'fixos antes da lista');
});

test('textoDaCapacidade: sem fixos e sem itens pediveis só o texto-base', () => {
  assert.equal(textoDaCapacidade({ id: 'g', instrucoes: 'BASE', fixos: [], itensPediveis: [] }), '## Conhecimento g\nBASE');
});

test('semLinhaDeExecucao: tira só a linha "Para executar: call_capability…"', () => {
  assert.equal(semLinhaDeExecucao('## a\nTEXTO\n\nPara executar: call_capability, com ref = x.'), '## a\nTEXTO');
  assert.equal(semLinhaDeExecucao('sem linha'), 'sem linha');
});

// ── pedir item ───────────────────────────────────────────────────────────────────────────────────

for (const [forma, ref] of [
  ['pelo nome exposto', 'guia-cadastro__form_date_input'],
  ['pela key', 'form_date_input'],
  ['pela ref interna', 'guia-cadastro/tool/form_date_input'],
]) {
  test(`pedir item ${forma} devolve o texto, o texto-base uma vez e nenhuma linha de execução`, async () => {
    const { provider, visto } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: [ref] } }]);
    const o = montar({ provider });
    const r = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
    await o.fechar();
    assert.equal(r.resultado.type, 'completed');
    assert.match(visto.depois, /## guia-cadastro__form_date_input\nDOC-FORM-DATE/);
    assert.equal(vezes(visto.depois, 'TEXTO-BASE-DO-GUIA'), 1, visto.depois);
    assert.equal(vezes(visto.depois, LINHA_DE_EXECUCAO), 0, visto.depois);
  });
}

test('item cujo texto é função assíncrona chega ao modelo resolvido', async () => {
  const { provider, visto } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-cadastro__pesquisa_de_registros'] } }]);
  const o = montar({ provider });
  await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  assert.match(visto.depois, /## guia-cadastro__pesquisa_de_registros\nDOC-PESQUISA/);
});

test('nativo: item sozinho sem linha de execução; item e função juntos mantêm a linha do Kairos', async () => {
  const soItem = provedorNativo([{ tool: 'load_capability', args: { refs: ['guia-cadastro__form_date_input'] } }]);
  const o1 = montar({ protocolo: 'nativo', provider: soItem.provider });
  await o1.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o1.fechar();
  assert.match(soItem.visto.depois, /## guia-cadastro__form_date_input\nDOC-FORM-DATE/);
  assert.equal(vezes(soItem.visto.depois, LINHA_DE_EXECUCAO), 0, soItem.visto.depois);

  const junto = provedorNativo([{ tool: 'load_capability', args: { refs: ['guia-cadastro__form_date_input', 'agenda__listar'] } }]);
  const o2 = montar({ protocolo: 'nativo', provider: junto.provider });
  await o2.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o2.fechar();
  assert.match(junto.visto.depois, /DOC-FORM-DATE/);
  assert.match(junto.visto.depois, /## agenda__listar/);
  assert.equal(vezes(junto.visto.depois, LINHA_DE_EXECUCAO), 1, 'a linha vale para a função e fica uma vez');
});

// ── pedir a capacidade pelo id ───────────────────────────────────────────────────────────────────

test('pedir o id da capacidade devolve texto-base, fixos e a lista dos itens — sem o texto dos não fixos', async () => {
  const { provider, visto } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-cadastro'] } }]);
  const o = montar({ provider });
  const r = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  assert.equal(r.resultado.type, 'completed');
  assert.match(visto.depois, /## Conhecimento guia-cadastro\nTEXTO-BASE-DO-GUIA/);
  assert.equal(vezes(visto.depois, 'TEXTO-BASE-DO-GUIA'), 1);
  assert.match(visto.depois, /## guia-cadastro__ok_form_container\nDOC-OK-FORM/);
  assert.match(visto.depois, /- guia-cadastro__form_date_input — FormDateInput: campo de data, civil ou instante/);
  assert.match(visto.depois, /- guia-cadastro__pesquisa_de_registros — PesquisaDeRegistros: lupa com busca/);
  assert.doesNotMatch(visto.depois, /DOC-FORM-DATE/);
  assert.doesNotMatch(visto.depois, /DOC-PESQUISA/);
  assert.doesNotMatch(visto.depois, /Capacidade desconhecida|não existe|unknown/i);
});

test('pedir o id e um item da mesma capacidade na mesma chamada não repete o texto-base', async () => {
  const { provider, visto } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-cadastro', 'guia-cadastro__form_date_input'] } }]);
  const o = montar({ provider });
  await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  assert.equal(vezes(visto.depois, 'TEXTO-BASE-DO-GUIA'), 1, visto.depois);
  assert.match(visto.depois, /## guia-cadastro__form_date_input\nDOC-FORM-DATE/);
  assert.match(visto.depois, /## Conhecimento guia-cadastro/);
});

test('pedir o id de uma capacidade de ação continua pelo caminho de antes (o Kairos recusa o id)', async () => {
  const { provider, visto } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['agenda__listar'] } }]);
  const o = montar({ provider });
  await o.executarTurno({ texto: 'assunto sem relação com a agenda nenhuma', estado: ESTADO_INICIAL });
  await o.fechar();
  assert.match(visto.depois, /## agenda__listar/);
  assert.doesNotMatch(visto.depois, /## Conhecimento/);
});

// ── o que fica para o turno seguinte ─────────────────────────────────────────────────────────────

test('turno seguinte: o item pedido está no system, no bloco de conhecimento e fora de <capabilities>', async () => {
  const { provider } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-cadastro__form_date_input'] } }]);
  const o = montar({ provider });
  const t1 = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  assert.ok(t1.estado.kairos.loadedProviders.includes('guia-cadastro'), JSON.stringify(t1.estado.kairos.loadedProviders));
  assert.ok(t1.estado.kairos.hydratedTools.includes('guia-cadastro/tool/form_date_input'), JSON.stringify(t1.estado.kairos.hydratedTools));
  const t2 = await o.executarTurno({ texto: 'preciso marcar outra reunião com o time na semana que vem', estado: t1.estado, historico: t1.historico });
  await o.fechar();
  const bloco = t2.payload.system.match(/<capability name="guia-cadastro">[\s\S]*?<\/capability>/)?.[0] ?? '';
  assert.ok(bloco, 'a capacidade de conhecimento pedida no turno 1 sumiu do system do turno 2');
  assert.match(bloco, /DOC-FORM-DATE/);
  const capacidades = t2.payload.system.match(/<capabilities>[\s\S]*?<\/capabilities>/)?.[0] ?? '';
  assert.doesNotMatch(capacidades, /guia-cadastro/, 'conhecimento tem bloco próprio: sai de <capabilities>');
  assert.match(t2.payload.system, /<knowledge>\n<capability name="guia-cadastro">/);
});

test('com separarSystemVolatil o guia carregado cai na parte volátil e o prefixo estável não o contém', async () => {
  const { provider } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-cadastro__form_date_input'] } }]);
  const o = montar({ provider, extra: { separarSystemVolatil: true } });
  const t1 = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  const t2 = await o.executarTurno({ texto: 'preciso marcar outra reunião com o time na semana que vem', estado: t1.estado, historico: t1.historico });
  await o.fechar();
  const devs = t2.payload.mensagens.filter((m) => m.role === 'developer');
  assert.equal(devs.length, 2, 'o corte estável existe');
  assert.doesNotMatch(devs[0].content, /<capability name="guia-cadastro">|DOC-FORM-DATE/, 'o texto carregado não está no prefixo estável (só a linha do índice, que é estável)');
  assert.match(devs[1].content, /^<knowledge>\n<capability name="guia-cadastro">/);
  assert.equal(devs.map((m) => m.content).join('\n\n'), t2.payload.system);
});

test('turno seguinte: pedir o id carrega a capacidade e os itens fixos dela', async () => {
  const { provider } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-cadastro'] } }]);
  const o = montar({ provider });
  const t1 = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  assert.ok(t1.estado.kairos.loadedProviders.includes('guia-cadastro'));
  const t2 = await o.executarTurno({ texto: 'preciso marcar outra reunião com o time na semana que vem', estado: t1.estado, historico: t1.historico });
  await o.fechar();
  const bloco = t2.payload.system.match(/<capability name="guia-cadastro">[\s\S]*?<\/capability>/)?.[0] ?? '';
  assert.match(bloco, /TEXTO-BASE-DO-GUIA/);
  assert.match(bloco, /DOC-OK-FORM/, 'o item fixo entra junto com a capacidade pedida pelo id');
  // O que o pedido do id promove é a capacidade e os fixos (o resto do system do turno 2 depende da nota do ranking,
  // que o embedder de teste não controla): a prova é o estado que o turno 1 deixou.
  assert.deepEqual(t1.estado.kairos.hydratedTools.filter((r) => r.startsWith('guia-cadastro/')), ['guia-cadastro/tool/ok_form_container'], 'só o item fixo hidrata com o id');
});

test('turno seguinte: capacidade sem item fixo pedida pelo id entra em providers.load no fecho', async () => {
  const { provider } = provedorDoEnvelope([{ tool: 'load_capability', args: { refs: ['guia-grafico'] } }]);
  const o = montar({ provider });
  const t1 = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  assert.ok(t1.estado.kairos.loadedProviders.includes('guia-grafico'), JSON.stringify(t1.estado.kairos.loadedProviders));
});

// ── executar item ────────────────────────────────────────────────────────────────────────────────

test('nativo: executar item por call_capability devolve item_de_conhecimento e o handler real nunca roda', async () => {
  const { provider } = provedorNativo([{ tool: 'call_capability', args: { ref: 'guia-cadastro__form_date_input', args: {} } }]);
  const o = montar({ protocolo: 'nativo', provider });
  const r = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  assert.equal(r.resultado.type, 'completed');
  const snapshot = await r.runStore.load(r.runId);
  const resultado = snapshot.history.find((m) => m.role === 'tool_result');
  assert.ok(resultado, 'não achei o tool_result');
  assert.match(resultado.content, /item_de_conhecimento/);
  assert.match(resultado.content, /guia-cadastro__form_date_input/);
});

test('envelope: chamar o item pelo nome devolve item_de_conhecimento com orientação', async () => {
  const { provider } = provedorDoEnvelope([{ tool: 'guia-cadastro__form_date_input', args: {} }]);
  const o = montar({ provider });
  const r = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  assert.equal(r.resultado.type, 'completed');
  const snapshot = await r.runStore.load(r.runId);
  const resultado = snapshot.history.find((m) => m.role === 'tool_result');
  assert.ok(resultado, 'não achei o tool_result');
  assert.match(resultado.content, /item_de_conhecimento/);
  assert.match(resultado.content, /texto para ler/);
});

// ── montagem recusa ──────────────────────────────────────────────────────────────────────────────

test('R12 e R13 recusam na montagem do catálogo, juntas num erro só', async () => {
  const ruim = { ...GUIA, id: 'ruim', itens: [{ id: 'A-b', resumo: 'x', texto: 'y' }], tools: AGENDA.tools };
  const o = montar({ provider: provedorDoEnvelope([]).provider, capacidades: [AGENDA, ruim] });
  await assert.rejects(
    () => o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL }),
    (e) => /R12/.test(e.message) && /R13/.test(e.message) && /ruim/.test(e.message),
  );
  await o.fechar();
});

test('R15: cargaPorFato que não é função; R16: campo de conhecimento sem capacidade de conhecimento', async () => {
  const a = montar({ provider: provedorDoEnvelope([]).provider, extra: { cargaPorFato: 'oi' } });
  await assert.rejects(() => a.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL }), /R15/);
  await a.fechar();

  const b = montar({ provider: provedorDoEnvelope([]).provider, capacidades: [AGENDA], extra: { conhecimento: { tetoSemantico: 100 } } });
  await assert.rejects(() => b.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL }), /R16/);
  await b.fechar();

  const c = montar({ provider: provedorDoEnvelope([]).provider, capacidades: [AGENDA], extra: { cargaPorFato: () => [] } });
  await assert.rejects(() => c.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL }), /R16/);
  await c.fechar();
});

// ── compatibilidade: catálogo sem conhecimento ───────────────────────────────────────────────────

// sha256 de `payload.system` do turno abaixo, gravado ANTES das mudanças da 1.2 (a 1.1 não toca o prompt).
const SHA_DO_SYSTEM_SEM_CONHECIMENTO = 'ec8669fe09f28bd0670682dcf26a51c1a1e0f72c53bf1923d777e062c821e5cc';

test('catálogo sem conhecimento: o system do turno é byte a byte o de antes', async () => {
  const o = montar({
    provider: provedorDoEnvelope([]).provider,
    capacidades: [
      AGENDA,
      { id: 'fixa', descricao: 'Capacidade de piso.', tools: [{ name: 'ler', description: 'Lê.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}) }] },
    ],
  });
  const r = await o.executarTurno({ texto: TEXTO_SEM_RELACAO, estado: ESTADO_INICIAL });
  await o.fechar();
  const sha = createHash('sha256').update(r.payload.system).digest('hex');
  assert.equal(sha, SHA_DO_SYSTEM_SEM_CONHECIMENTO, `system mudou:\n${r.payload.system}`);
});
