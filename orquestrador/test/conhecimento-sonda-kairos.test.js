import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { createManager } from '@okds/kairos/resolve';
import { createGenosBridge } from '@okds/kairos/genos';
import { defineProvider } from '@okds/kairos/adapters/native';
import { applySessionPolicy, initialSessionState } from '@okds/kairos/session';
import { criarOrquestrador } from '../src/index.js';
import { montarProviders } from '../src/capacidades.js';
import { systemVazio } from '../src/prompt-builder.js';

/**
 * SONDA DO KAIROS (plano da capacidade de conhecimento, Task 0.1).
 *
 * O desenho da capacidade de conhecimento (spec 2026-11-28, §3-§5) supõe cinco coisas do
 * `@okds/kairos` (0.841). Este arquivo NÃO tranca o desenho: descreve o que o Kairos FAZ, com o
 * Kairos real (sem mock), para a Task 1.1/1.2 decidirem em cima de fato. Cada `assert` diz o que
 * acontece, não o que se queria. Se o Kairos mudar, estes testes quebram e a premissa se reabre.
 *
 * Montagem: `createManager({ embedder: null })` — o ranking cai no léxico puro (mesmo caminho
 * degradado do próprio Kairos), então nada aqui depende de modelo de embedding. O estado de sessão
 * (`loadedProviders`) carrega o provedor, que é como a fábrica faz (`carregar`/sticky).
 *
 * ── RESULTADOS MEDIDOS (Kairos 0.841.261103) ─────────────────────────────────────────────────
 *
 *  (a) Provedor com `tools: []`: REGISTRA (registry.ts:17 só valida o que existe) e, carregado por
 *      `state.loadedProviders`, o `prepareTurn` emite `<id>/instructions` em `system:stable`
 *      (genos/bridge.ts:261-272). Não emite índice nem contrato (não há tool). Carrega também por
 *      `loading.always`. Sem estado e com texto sem relação, NÃO carrega sozinho.
 *      `load_capability` NÃO carrega provedor: recebe REF DE FUNÇÃO (meta-tools.ts:86-110). Para um
 *      provedor sem função, o pedido do modelo é "tool não registrada". ⚠️ A FÁBRICA (não o
 *      Kairos) recusa capacidade sem `tools` (capacidades.js, `montarProviders`).
 *
 *  (b)/(c) Função `pinned` com handler que só recusa: entra em `turn:context` quando o provedor
 *      carrega (bridge.ts:300-312, hydrate.ts:157-161: o pinned hidrata "sempre que o provider
 *      carrega", fora do orçamento). `load_capability` devolve `## <provider>__<key>\n<contrato>` +
 *      a frase "Para executar: call_capability…". `contract` como função ASSÍNCRONA é aceito
 *      (native.ts:86-89 embrulha). Executar a função (call_capability) devolve o que o handler
 *      devolveu: a recusa vem como RESULTADO `{ ok: true, result: <recusa> }`, não como erro.
 *
 *  ORÇAMENTO `limits.tools`: conta SÓ função não fixa, entre TODOS os provedores carregados juntos,
 *      e o corte é pela NOTA (`scores.final`), nunca pela ordem de registro dos provedores
 *      (discover.ts:1139-1176). Função/item `pinned` fica fora da conta (não consome, não é cortado).
 *      Empate de nota: vale a ordem de `state.loadedProviders` (sort estável, ordem do Map).
 *      Medido (duas "funções" de nota 0.25/0.15 e dois "itens" de nota 0.30/0.30, `limits.tools: 2`):
 *      hidratam os DOIS itens (0.30, 0.30); as duas funções (0.25, 0.15) saem com razão 'orçamento'.
 *      Com `limits.tools: 0` só o pinned. Com 6 (padrão) hidratam as quatro + o pinned.
 *      Nota mínima para hidratar: 0.15 (`DEFAULT_THRESHOLDS.tool.hydrate`), no máximo 3 por provedor
 *      (`topKPerProvider`) ANTES do teto global. Conclusão: item e função disputam o MESMO orçamento.
 *
 *  `state.hydratedTools`: `applySessionPolicy` guarda no estado as refs hidratadas do turno
 *      (pinned incluído) enquanto o provedor segue carregado; no turno seguinte, a função do estado
 *      volta ao system pelo caminho `contratosParaRefs` da fábrica (index.js:1007), mesmo com texto
 *      sem relação e com o handler que só recusa.
 */

const CAN = () => true;
const ESTADO_KAIROS_VAZIO = { loadedProviders: [], consciousTools: [], hydratedTools: [], loadedSkills: [], recentUse: [] };

const funcao = (key, texto, extra = {}) => ({
  key,
  description: texto,
  semanticText: texto,
  inputSchema: { type: 'object', properties: {} },
  effect: 'read',
  contract: `CONTRATO-${key}`,
  handler: async () => ({ recusado: true, motivo: 'item de conhecimento não executa' }),
  ...extra,
});

async function montarKairos(definicoes) {
  const manager = createManager({ embedder: null, can: CAN });
  for (const d of definicoes) manager.registry.registerProvider(d.provider, { tools: d.tools });
  await manager.reindex();
  const bridge = createGenosBridge({ manager, can: CAN, embedder: null });
  return { manager, bridge };
}

const estadoCom = (loadedProviders, extra = {}) => ({ ...ESTADO_KAIROS_VAZIO, loadedProviders, ...extra });

const preparar = ({ bridge }, { text, state, limits = 6, turn = 1 }) =>
  bridge.prepareTurn({ text, ctx: {}, state, limits: { tools: limits }, turn });

const refsDe = (blocos) => blocos.map((b) => b.ref);

// ── (a) provedor sem função ─────────────────────────────────────────────────────────────────────

test('(a) provedor com tools: [] registra e, carregado por estado, emite as instruções', async () => {
  const guia = defineProvider({
    id: 'guia-componentes', name: 'guia-componentes', description: 'Guia dos componentes',
    instructions: 'TEXTO-BASE do guia', tools: [],
  });
  const k = await montarKairos([guia]);

  assert.deepEqual(k.manager.registry.listProviders().map((p) => p.id), ['guia-componentes']);
  assert.deepEqual(k.manager.registry.listTools('guia-componentes'), []);

  const out = await preparar(k, { text: 'preciso mexer num formulário', state: estadoCom(['guia-componentes']) });

  assert.deepEqual(out.discoverResult.providers.load, ['guia-componentes']);
  assert.deepEqual(refsDe(out.blocks.system), ['guia-componentes/instructions']);
  assert.equal(out.blocks.system[0].content, 'TEXTO-BASE do guia');
  // Sem função não há índice nem contrato.
  assert.deepEqual(out.discoverResult.tools.conscious, []);
  assert.deepEqual(out.discoverResult.tools.hydrate, []);
  assert.deepEqual(refsDe(out.blocks.turn), []);
});

test('(a) as instruções podem ser função assíncrona e o provedor sem função também carrega por loading.always', async () => {
  const guia = defineProvider({
    id: 'guia', name: 'guia', description: 'Guia',
    instructions: async () => 'TEXTO-ASSINCRONO', loading: { always: true }, tools: [],
  });
  const k = await montarKairos([guia]);
  const out = await preparar(k, { text: 'assunto sem relação nenhuma', state: ESTADO_KAIROS_VAZIO });
  assert.deepEqual(out.discoverResult.providers.load, ['guia']);
  assert.equal(out.blocks.system.find((b) => b.ref === 'guia/instructions')?.content, 'TEXTO-ASSINCRONO');
});

test('(a) sem estado, sem always e com texto sem relação, o provedor sem função não carrega sozinho', async () => {
  const guia = defineProvider({
    id: 'guia', name: 'guia', description: 'Regras de gráfico',
    semanticText: 'grafico barras linhas pizza', instructions: 'TEXTO-BASE', tools: [],
  });
  const k = await montarKairos([guia]);
  const out = await preparar(k, { text: 'marcar uma reunião amanhã cedo', state: ESTADO_KAIROS_VAZIO });
  assert.deepEqual(out.discoverResult.providers.load, []);
  assert.deepEqual(refsDe(out.blocks.system), []);
});

test('(a) load_capability não carrega provedor: pedir o id de um provedor sem função é "tool não registrada"', async () => {
  const guia = defineProvider({ id: 'guia', name: 'guia', description: 'Guia', instructions: 'X', tools: [] });
  const k = await montarKairos([guia]);
  const carregar = k.bridge.tools.get('load_capability');
  const texto = await carregar.handler({ refs: ['guia'] }, {});
  // O handler devolve o texto dos contratos; recusa não aparece em `text`, só em `rejected`.
  assert.equal(texto, '');
});

test('(a) a fábrica de hoje recusa capacidade sem tools (o desvio mora na fábrica, não no Kairos)', () => {
  assert.throws(
    () => montarProviders([{ id: 'guia', descricao: 'Guia', tools: [] }]),
    /sem tools/,
  );
});

// ── (b)/(c) função fixa com handler que só recusa ───────────────────────────────────────────────

test('(b) função pinned entra em turn:context quando o provedor carrega e a recusa só aparece na execução', async () => {
  const item = defineProvider({
    id: 'guia', name: 'guia', description: 'Guia', instructions: 'TEXTO-BASE',
    tools: [funcao('regra', 'regra de formulário', { pinned: true, contract: 'CONTRATO-DA-REGRA' })],
  });
  const k = await montarKairos([item]);
  const out = await preparar(k, { text: 'sem relação com a regra', state: estadoCom(['guia']) });

  assert.deepEqual(out.discoverResult.tools.hydrate, ['guia/tool/regra']);
  const bloco = out.blocks.turn.find((b) => b.ref === 'guia/tool/regra');
  assert.ok(bloco, `o contrato do pinned não entrou em turn:context: ${JSON.stringify(refsDe(out.blocks.turn))}`);
  assert.equal(bloco.content, 'CONTRATO-DA-REGRA');
  // As instruções (texto-base) vão em system:stable, o contrato do item em turn:context.
  assert.deepEqual(refsDe(out.blocks.system), ['guia/instructions']);

  // Hidratada: não aparece também como linha de índice.
  assert.ok(!refsDe(out.blocks.system).includes('guia/tool/regra#index'));

  // Executar o item: o handler só recusa, e a recusa chega como RESULTADO.
  const chamar = k.bridge.tools.get('call_capability');
  const r = await chamar.handler({ ref: 'guia__regra', args: {} }, {});
  assert.deepEqual(r, { ok: true, result: { recusado: true, motivo: 'item de conhecimento não executa' } });
});

test('(c) load_capability devolve "## <provedor>__<chave>" + contrato; aceita ref completa, nome exposto e chave', async () => {
  const item = defineProvider({
    id: 'guia', name: 'guia', description: 'Guia', instructions: 'X',
    tools: [funcao('regra', 'regra de formulário', { contract: 'CONTRATO-DA-REGRA' })],
  });
  const k = await montarKairos([item]);
  const carregar = k.bridge.tools.get('load_capability');

  const esperado = '## guia__regra\nCONTRATO-DA-REGRA\n\nPara executar: call_capability, com ref = o nome do cabeçalho (##) e args = os parâmetros.';
  assert.equal(await carregar.handler({ refs: ['guia__regra'] }, {}), esperado);
  assert.equal(await carregar.handler({ refs: ['guia/tool/regra'] }, {}), esperado);
  assert.equal(await carregar.handler({ refs: ['regra'] }, {}), esperado);
  // Ref inexistente: nada é devolvido (a recusa vai para `rejected`, que o handler não expõe).
  assert.equal(await carregar.handler({ refs: ['nao_existe'] }, {}), '');
});

test('(c) contract como função assíncrona é aceito: no pinned, em turn:context e em load_capability', async () => {
  let chamadas = 0;
  const item = defineProvider({
    id: 'guia', name: 'guia', description: 'Guia', instructions: 'X',
    tools: [funcao('regra', 'regra', {
      pinned: true,
      contract: async () => { chamadas += 1; await new Promise((r) => setTimeout(r, 1)); return 'CONTRATO-ASSINCRONO'; },
    })],
  });
  const k = await montarKairos([item]);

  const out = await preparar(k, { text: 'qualquer coisa', state: estadoCom(['guia']) });
  assert.equal(out.blocks.turn.find((b) => b.ref === 'guia/tool/regra')?.content, 'CONTRATO-ASSINCRONO');

  const texto = await k.bridge.tools.get('load_capability').handler({ refs: ['guia__regra'] }, {});
  assert.match(texto, /^## guia__regra\nCONTRATO-ASSINCRONO/);
  // O Kairos resolve o contrato sob demanda, a cada uso (não guarda cache).
  assert.equal(chamadas, 2);
});

// ── orçamento limits.tools ──────────────────────────────────────────────────────────────────────

// Notas medidas (léxico puro, texto = "relatorio mensal fechamento financeiro resumo periodo"):
// f1 0.25, f2 0.15, f3 <0.15 | i1 0.30, i2 0.30, i3 <0.15
const TEXTO_DO_ORCAMENTO = 'relatorio mensal fechamento financeiro resumo periodo';

function provedoresDoOrcamento({ ordem = ['funcoes', 'guia'] } = {}) {
  const funcoes = defineProvider({
    id: 'funcoes', name: 'funcoes', description: 'Funções', instructions: 'INSTR-FUNCOES',
    tools: [
      funcao('f1', 'relatorio mensal fechamento financeiro resumo'),
      funcao('f2', 'relatorio mensal fechamento'),
      funcao('f3', 'relatorio mensal'),
    ],
  });
  const guia = defineProvider({
    id: 'guia', name: 'guia', description: 'Itens', instructions: 'INSTR-GUIA',
    tools: [
      funcao('i1', 'relatorio mensal fechamento financeiro resumo periodo'),
      funcao('i2', 'relatorio mensal fechamento financeiro resumo periodo mes'),
      funcao('i3', 'relatorio fechamento'),
      funcao('fixo', 'nada a ver', { pinned: true }),
    ],
  });
  const porId = { funcoes, guia };
  return ordem.map((id) => porId[id]);
}

const hidratadas = (out) => out.discoverResult.tools.hydrate;
const motivosDeCorte = (out) =>
  out.discoverResult.explain.filter((e) => e.ring === 'tool' && e.reason === 'orçamento').map((e) => e.ref).sort();

test('orçamento: limits.tools é GLOBAL entre os provedores e o corte é pela nota, não pela ordem de registro', async () => {
  for (const ordem of [['funcoes', 'guia'], ['guia', 'funcoes']]) {
    const k = await montarKairos(provedoresDoOrcamento({ ordem }));
    const out = await preparar(k, {
      text: TEXTO_DO_ORCAMENTO, state: estadoCom(['funcoes', 'guia']), limits: 2,
    });
    // Os dois itens do provedor "guia" (0.30, 0.30) ganham das funções (0.25, 0.15); o fixo vem fora da conta.
    assert.deepEqual([...hidratadas(out)].sort(), ['guia/tool/fixo', 'guia/tool/i1', 'guia/tool/i2'], `ordem de registro ${ordem}`);
    // As funções de nota mais baixa ficam como índice, com a razão 'orçamento' no rastro.
    assert.ok(motivosDeCorte(out).includes('funcoes/tool/f1'), 'f1 deveria ser cortada pelo orçamento');
    assert.ok(motivosDeCorte(out).includes('funcoes/tool/f2'), 'f2 deveria ser cortada pelo orçamento');
    const indices = refsDe(out.blocks.system).filter((r) => r.endsWith('#index'));
    assert.ok(indices.includes('funcoes/tool/f1#index'));
    assert.ok(indices.includes('funcoes/tool/f2#index'));
  }
});

test('orçamento: item competindo com função tira a vaga da função (mesma conta) — limits.tools: 6 hidrata tudo, 0 só o fixo', async () => {
  const k = await montarKairos(provedoresDoOrcamento());
  const estado = estadoCom(['funcoes', 'guia']);

  const todas = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estado, limits: 6 });
  assert.deepEqual(
    [...hidratadas(todas)].sort(),
    ['funcoes/tool/f1', 'funcoes/tool/f2', 'guia/tool/fixo', 'guia/tool/i1', 'guia/tool/i2'],
  );

  const nenhuma = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estado, limits: 0 });
  assert.deepEqual(hidratadas(nenhuma), ['guia/tool/fixo']);
});

test('orçamento: o pinned não consome vaga (limits.tools: 1 hidrata o fixo MAIS o melhor da nota)', async () => {
  const k = await montarKairos(provedoresDoOrcamento());
  const out = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estadoCom(['funcoes', 'guia']), limits: 1 });
  assert.equal(hidratadas(out).length, 2);
  assert.ok(hidratadas(out).includes('guia/tool/fixo'));
  assert.ok(hidratadas(out).includes('guia/tool/i1') || hidratadas(out).includes('guia/tool/i2'));
});

test('orçamento: com notas empatadas vale a ordem de state.loadedProviders', async () => {
  const mk = (id) => defineProvider({
    id, name: id, description: id, instructions: id,
    tools: [funcao('x', 'relatorio mensal fechamento financeiro resumo periodo')],
  });
  const k = await montarKairos([mk('a'), mk('b')]);
  const a = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estadoCom(['a', 'b']), limits: 1 });
  const b = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estadoCom(['b', 'a']), limits: 1 });
  assert.deepEqual(hidratadas(a), ['a/tool/x']);
  assert.deepEqual(hidratadas(b), ['b/tool/x']);
});

test('orçamento: item sem nota mínima (0.15) nunca hidrata, mesmo com vaga sobrando', async () => {
  const k = await montarKairos(provedoresDoOrcamento());
  const out = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estadoCom(['funcoes', 'guia']), limits: 50 });
  assert.ok(!hidratadas(out).includes('funcoes/tool/f3'));
  assert.ok(!hidratadas(out).includes('guia/tool/i3'));
  // Mas continuam anunciados no índice.
  assert.ok(refsDe(out.blocks.system).includes('funcoes/tool/f3#index'));
  assert.ok(refsDe(out.blocks.system).includes('guia/tool/i3#index'));
});

// ── state.hydratedTools: a sessão guarda e o turno seguinte devolve ─────────────────────────────

test('hydratedTools: applySessionPolicy guarda as refs hidratadas (pinned incluído) enquanto o provedor segue carregado', async () => {
  const k = await montarKairos(provedoresDoOrcamento());
  const out = await preparar(k, { text: TEXTO_DO_ORCAMENTO, state: estadoCom(['funcoes', 'guia']), limits: 2 });

  const sessao = applySessionPolicy(
    { ...initialSessionState(), loadedProviders: ['funcoes', 'guia'] },
    { providers: out.discoverResult.providers, tools: out.discoverResult.tools },
    1,
    {},
  );
  assert.deepEqual([...sessao.hydratedTools].sort(), ['guia/tool/fixo', 'guia/tool/i1', 'guia/tool/i2']);
  assert.deepEqual(sessao.loadedProviders.sort(), ['funcoes', 'guia']);
});

const capacidade = (id, extra = {}) => ({
  id,
  descricao: `Cuida de ${id}.`,
  tools: [{
    name: 'regra',
    description: `Regra de ${id}.`,
    schema: z.object({}),
    inputSchema: { type: 'object', properties: {} },
    effect: 'read',
    handler: async () => ({ recusado: true }),
  }],
  ...extra,
});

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

function providerFechado(textos) {
  let i = 0;
  return () => ({
    name: 'fake', model: 'fake-1',
    capabilities: {
      streaming: false, usage: false, cancellation: false, structuredOutput: true,
      nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence',
    },
    async generate() { const t = textos[Math.min(i, textos.length - 1)]; i += 1; return { text: t, stopReason: 'completed' }; },
  });
}

const FECHA = JSON.stringify({ blocos: [{ chat: 'Pronto.', comandos: [] }] });

function montarFabrica() {
  return criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente.</identidade>' }],
    capacidades: [
      capacidade('agenda', { semanticText: 'agenda reuniao compromisso horario marcar' }),
      capacidade('guia', { piso: false, semanticText: 'relatorio consolidado fechamento do mes exportar resumo do periodo' }),
    ],
    embedder: embedderPalavras(),
    protocolo: 'envelope',
    protocoloOpts: { headless: true },
    provider: providerFechado([FECHA]),
    decorarTool: (n, d) => d,
  });
}

test('hydratedTools: função de provedor carregado, com handler que só recusa, volta ao system no turno seguinte (contratosParaRefs)', async () => {
  const o = montarFabrica();
  const estado = {
    system: systemVazio(),
    turno: 1,
    kairos: estadoCom(['guia'], { hydratedTools: ['guia/tool/regra'] }),
  };
  // Texto NÃO trivial e sem relação com o guia: o ranking leva a agenda; o guia só volta pelo estado.
  const r = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time amanhã de manhã', estado });
  await o.fechar();

  const bloco = r.payload.system.match(/<capability name="guia">[\s\S]*?<\/capability>/)?.[0] ?? '';
  assert.ok(bloco, 'a capacidade carregada no estado não voltou ao system');
  assert.match(bloco, /<function name="guia__regra">/, 'a função hidratada do estado deveria voltar com o manual');
});

test('hydratedTools: a fábrica devolve a função do estado MESMO sem o provedor em loadedProviders (contratosParaRefs só olha a ref)', async () => {
  const o = montarFabrica();
  const estado = {
    system: systemVazio(),
    turno: 1,
    kairos: estadoCom([], { hydratedTools: ['guia/tool/regra'] }),
  };
  const r = await o.executarTurno({ texto: 'preciso marcar uma reunião com o time amanhã de manhã', estado });
  await o.fechar();

  const bloco = r.payload.system.match(/<capability name="guia">[\s\S]*?<\/capability>/)?.[0] ?? '';
  const comManual = /<function name="guia__regra">/.test(bloco);
  // Medido: voltou. `contratosParaRefs` (index.js:1007) resolve a ref no registry e não confere
  // `loadedProviders`; quem mantém as duas listas coerentes é `applySessionPolicy`, não a fábrica.
  assert.equal(comManual, true, 'comportamento medido mudou: o manual não voltou sem o provedor em loadedProviders');
});
