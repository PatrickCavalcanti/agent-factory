import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarConstrutorDePrompt, systemVazio, NOMES_PADRAO } from '../src/prompt-builder.js';

/**
 * Bloco próprio de conhecimento no system (plano 1.3, spec §3.4 e §4), no nível do prompt-builder puro.
 *
 *   <capabilities> …ação… </capabilities>      prioridade P (50)
 *   <knowledge> …guias de PISO… </knowledge>   prioridade P + 0.25   estável
 *   <knowledge> …guias carregados… </knowledge> prioridade P + 0.5    VOLÁTIL: o corte estável cai antes dele
 *
 * A posição de cada um é do host: o teste "o host troca" usa outras prioridades.
 */

const base = () => [{ nome: 'identidade', conteudo: '<identidade>Sou um agente.</identidade>' }];
const bloco = (ref, content, destination, priority) => ({ ref, label: ref, content, destination, priority });
const linha = (providerId, tool) => ({
  ref: `${providerId}/tool/${tool}#index`, providerId, nome: `${providerId}__${tool}`, conteudo: `${providerId}__${tool} — linha de índice`,
});
const entrada = (system, extra = {}) => ({ contexto: {}, texto: 'oi', system, efemeros: [], historico: [], ...extra });

const CONHECIMENTO = (ids, piso = []) => ({ ids: new Set(ids), piso: new Set(piso), prioridade: 50.5, prioridadeDoPiso: 50.25 });

/**
 * Acumula: `agenda` (ação, manual), `guia` (conhecimento carregado: texto-base + itens a, b, c — a e c com manual,
 * b só índice) e `regras` (conhecimento de piso: texto-base + item r1 com manual).
 */
function acumular(construtor, { semGuia = false, semRegras = false } = {}) {
  const indice = [linha('agenda', 'listar')];
  const system = [bloco('registro/piso/regras', 'regras fixas do papel', 'system:stable', 10)];
  const turno = [bloco('agenda/tool/listar', 'Lista eventos.', 'turn:context', 1)];
  const conscientes = ['agenda/tool/listar'];
  const providersCarregados = ['agenda'];
  if (!semGuia) {
    indice.push(linha('guia', 'a'), linha('guia', 'b'), linha('guia', 'c'));
    system.push(bloco('guia/instructions', 'TEXTO-BASE-DO-GUIA', 'system:stable', 1));
    turno.push(bloco('guia/tool/a', 'DOC-A', 'turn:context', 1), bloco('guia/tool/c', 'DOC-C', 'turn:context', 1));
    conscientes.push('guia/tool/a', 'guia/tool/b', 'guia/tool/c');
    providersCarregados.push('guia');
  }
  if (!semRegras) {
    indice.push(linha('regras', 'r1'));
    system.push(bloco('regras/instructions', 'TEXTO-BASE-DAS-REGRAS', 'system:stable', 1));
    turno.push(bloco('regras/tool/r1', 'DOC-R1', 'turn:context', 1));
    conscientes.push('regras/tool/r1');
    providersCarregados.push('regras');
  }
  return construtor.acumular({ anterior: systemVazio(), system, turno, indice, conscientes, providersCarregados }).system;
}

const construtorCom = (extra = {}) => criarConstrutorDePrompt({
  base, conhecimento: CONHECIMENTO(['guia', 'regras'], ['regras']), ...extra,
});

// ── nomes ────────────────────────────────────────────────────────────────────────────────────────

test('NOMES_PADRAO ganha as tags de conhecimento', () => {
  assert.equal(NOMES_PADRAO.conhecimento, 'knowledge');
  assert.equal(NOMES_PADRAO.itemDeConhecimento, 'item');
});

// ── sem conhecimento nada muda ───────────────────────────────────────────────────────────────────

test('sem a configuração, o system é o de antes (conhecimento ausente = nada muda)', () => {
  const semConfig = criarConstrutorDePrompt({ base });
  const comVazia = criarConstrutorDePrompt({ base, conhecimento: CONHECIMENTO([]) });
  const comOutroId = criarConstrutorDePrompt({ base, conhecimento: CONHECIMENTO(['nao-existe']) });
  const sistema = acumular(semConfig);
  const a = semConfig.montar(entrada(sistema)).system;
  assert.equal(comVazia.montar(entrada(sistema)).system, a);
  assert.equal(comOutroId.montar(entrada(sistema)).system, a);
  // E com tudo ação o `<capabilities>` continua com as três capacidades.
  assert.match(a, /<capability name="guia">/);
  assert.doesNotMatch(a, /<knowledge>/);
});

// ── render ───────────────────────────────────────────────────────────────────────────────────────

test('capacidade de conhecimento sai de <capabilities> e vai para <knowledge>: texto-base e itens com manual, em <item>', () => {
  const c = construtorCom();
  const { system } = c.montar(entrada(acumular(c)));
  const capacidades = system.match(/<capabilities>[\s\S]*?<\/capabilities>/)[0];
  assert.match(capacidades, /<capability name="agenda">/);
  assert.doesNotMatch(capacidades, /name="guia"|name="regras"/);

  const guias = [...system.matchAll(/<knowledge>[\s\S]*?<\/knowledge>/g)].map((m) => m[0]);
  assert.equal(guias.length, 2, 'uma seção de piso e uma de carregados');
  const [piso, carregados] = guias;
  assert.match(piso, /<capability name="regras">\nTEXTO-BASE-DAS-REGRAS\n\n<item name="regras__r1">\nDOC-R1\n<\/item>\n<\/capability>/);
  assert.match(carregados, /<capability name="guia">\nTEXTO-BASE-DO-GUIA\n\n<item name="guia__a">\nDOC-A\n<\/item>\n\n<item name="guia__c">\nDOC-C\n<\/item>\n<\/capability>/);
});

test('item sem manual (só índice) não é repetido no bloco carregado', () => {
  const c = construtorCom();
  const { system } = c.montar(entrada(acumular(c)));
  assert.doesNotMatch(system, /guia__b/, 'a linha do item sem manual mora no índice de conhecimento, não aqui');
  const guias = [...system.matchAll(/<knowledge>[\s\S]*?<\/knowledge>/g)].map((m) => m[0]).join(' ');
  assert.doesNotMatch(guias, /<functions>|<function /, 'conhecimento não usa o andaime de funções');
});

test('a ordem dos itens é a da declaração (a do índice), com o texto-base antes', () => {
  const c = construtorCom();
  const { system } = c.montar(entrada(acumular(c)));
  assert.ok(system.indexOf('TEXTO-BASE-DO-GUIA') < system.indexOf('DOC-A'));
  assert.ok(system.indexOf('DOC-A') < system.indexOf('DOC-C'));
});

test('capacidade de conhecimento sem descrição e sem item com manual não é renderizada; a seção some quando fica vazia', () => {
  const c = construtorCom();
  const sistema = c.acumular({
    anterior: systemVazio(), system: [], turno: [],
    indice: [linha('agenda', 'listar'), linha('guia', 'a')], conscientes: ['agenda/tool/listar', 'guia/tool/a'], providersCarregados: ['agenda', 'guia'],
  }).system;
  const { system } = c.montar(entrada(sistema));
  assert.doesNotMatch(system, /<knowledge>/);
  assert.doesNotMatch(system, /name="guia"/);
});

test('só conhecimento acumulado: <capabilities> não é emitido', () => {
  const c = construtorCom();
  const { system } = c.montar(entrada(acumular(c, {}))); // com agenda: emitido
  assert.match(system, /<capabilities>/);
  const sistema = c.acumular({
    anterior: systemVazio(), system: [bloco('guia/instructions', 'BASE', 'system:stable', 1)], turno: [],
    indice: [linha('guia', 'a')], conscientes: ['guia/tool/a'], providersCarregados: ['guia'],
  }).system;
  const so = c.montar(entrada(sistema)).system;
  assert.doesNotMatch(so, /<capabilities>/);
  assert.match(so, /<knowledge>\n<capability name="guia">\nBASE\n<\/capability>\n<\/knowledge>/);
});

// ── posição ──────────────────────────────────────────────────────────────────────────────────────

test('posição padrão: capacidades de ação, depois os guias de piso, depois os carregados — e as contribuições nos seus lugares', () => {
  const c = construtorCom();
  const sistema = c.acumular({
    anterior: systemVazio(),
    system: [
      bloco('registro/piso/antes', 'ANTES-DAS-CAPACIDADES', 'system:stable', 10),
      bloco('registro/piso/depois', 'DEPOIS-DE-TUDO', 'system:stable', 60),
      bloco('guia/instructions', 'TEXTO-BASE-DO-GUIA', 'system:stable', 1),
      bloco('regras/instructions', 'TEXTO-BASE-DAS-REGRAS', 'system:stable', 1),
    ],
    turno: [bloco('agenda/tool/listar', 'Lista.', 'turn:context', 1), bloco('guia/tool/a', 'DOC-A', 'turn:context', 1), bloco('regras/tool/r1', 'DOC-R1', 'turn:context', 1)],
    indice: [linha('agenda', 'listar'), linha('guia', 'a'), linha('regras', 'r1')],
    conscientes: ['agenda/tool/listar', 'guia/tool/a', 'regras/tool/r1'],
    providersCarregados: ['agenda', 'guia', 'regras'],
  }).system;
  const { system, secoes } = c.montar(entrada(sistema));
  const ordem = ['ANTES-DAS-CAPACIDADES', '<capabilities>', 'TEXTO-BASE-DAS-REGRAS', 'TEXTO-BASE-DO-GUIA', 'DEPOIS-DE-TUDO'].map((t) => system.indexOf(t));
  assert.ok(ordem.every((p, i) => p >= 0 && (i === 0 || p > ordem[i - 1])), `ordem inesperada: ${ordem}`);
  assert.deepEqual(
    secoes.map((s) => s.nome).filter((n) => n.startsWith('conhecimento')),
    ['conhecimento-piso', 'conhecimento'],
    'as seções do rastro têm nome próprio',
  );
});

test('o host troca o lugar de cada bloco: guias antes das capacidades de ação', () => {
  const c = construtorCom({ conhecimento: { ids: new Set(['guia', 'regras']), piso: new Set(['regras']), prioridade: 41, prioridadeDoPiso: 40 } });
  const { system } = c.montar(entrada(acumular(c)));
  assert.ok(system.indexOf('TEXTO-BASE-DAS-REGRAS') < system.indexOf('TEXTO-BASE-DO-GUIA'));
  assert.ok(system.indexOf('TEXTO-BASE-DO-GUIA') < system.indexOf('<capabilities>'));
});

test('o host muda prioridadeDasCapacidades e o conhecimento acompanha o que ele passou', () => {
  const c = construtorCom({ prioridadeDasCapacidades: 70, conhecimento: { ids: new Set(['guia']), piso: new Set(), prioridade: 70.5, prioridadeDoPiso: 70.25 } });
  const { system } = c.montar(entrada(acumular(c, { semRegras: true })));
  assert.ok(system.indexOf('<capabilities>') < system.indexOf('TEXTO-BASE-DO-GUIA'));
});

// ── corte estável (separarSystemVolatil) ─────────────────────────────────────────────────────────

test('com separarSystemVolatil o corte cai ANTES dos guias carregados e DEPOIS dos guias de piso', () => {
  const c = construtorCom({ separarSystemVolatil: true });
  const p = c.montar(entrada(acumular(c)));
  const devs = p.mensagens.filter((m) => m.role === 'developer');
  assert.equal(devs.length, 2);
  const [estavel, volatil] = devs.map((m) => m.content);
  assert.ok(estavel.includes('<capabilities>'));
  assert.ok(estavel.includes('TEXTO-BASE-DAS-REGRAS'), 'guia de piso fica na parte estável');
  assert.ok(!estavel.includes('TEXTO-BASE-DO-GUIA'));
  assert.ok(volatil.startsWith('<knowledge>'), 'a parte volátil abre no bloco de guias carregados');
  assert.ok(volatil.includes('TEXTO-BASE-DO-GUIA'));
  assert.equal(devs.map((m) => m.content).join('\n\n'), p.system, 'a junção dá os bytes do system');
});

test('trocar os guias carregados não muda a primeira mensagem (o prefixo reaproveitável)', () => {
  const c = construtorCom({ separarSystemVolatil: true });
  const a = c.montar(entrada(acumular(c)));
  const b = c.montar(entrada(acumular(c, { semGuia: true })));
  assert.equal(a.mensagens[0].content, b.mensagens[0].content);
  assert.notEqual(a.mensagens[1].content, b.mensagens[1].content);
});

test('sem separarSystemVolatil os guias carregados saem no lugar certo e o system é uma mensagem só', () => {
  const c = construtorCom();
  const p = c.montar(entrada(acumular(c)));
  assert.deepEqual(p.mensagens.map((m) => m.id), ['sys', 'usr']);
  assert.match(p.system, /TEXTO-BASE-DO-GUIA/);
});

test('só guias de piso: nenhuma seção volátil, o corte não existe', () => {
  const c = construtorCom({ separarSystemVolatil: true });
  const p = c.montar(entrada(acumular(c, { semGuia: true })));
  assert.deepEqual(p.mensagens.map((m) => m.id), ['sys', 'usr']);
});

// ── layouts e nomes ──────────────────────────────────────────────────────────────────────────────

test('layouts diario e lista-fixa recusam conhecimento (só o agrupado trata)', () => {
  for (const layoutDasCapacidades of ['diario', 'lista-fixa']) {
    assert.throws(
      () => criarConstrutorDePrompt({ base, layoutDasCapacidades, conhecimento: CONHECIMENTO(['guia']) }),
      /conhecimento.*agrupado|agrupado.*conhecimento/,
    );
    // Sem ids de conhecimento os outros layouts seguem aceitos.
    assert.doesNotThrow(() => criarConstrutorDePrompt({ base, layoutDasCapacidades, conhecimento: CONHECIMENTO([]) }));
  }
});

test('os nomes das tags são configuráveis', () => {
  const c = construtorCom({ nomes: { conhecimento: 'guias', itemDeConhecimento: 'trecho' } });
  const { system } = c.montar(entrada(acumular(c)));
  assert.match(system, /<guias>/);
  assert.match(system, /<trecho name="guia__a">/);
  assert.doesNotMatch(system, /<knowledge>/);
});

test('fábrica: capacidade de conhecimento com layout diario ou lista-fixa é recusada na criação (o Igris usa lista-fixa)', async () => {
  const { criarOrquestrador } = await import('../src/index.js');
  const { embedderPalavras } = await import('./helpers-conhecimento.js');
  const guia = { id: 'guia', tipo: 'conhecimento', piso: true, descricao: 'G.', instrucoes: 'B', itens: [{ id: 'a', resumo: 'r', texto: 't' }] };
  const acao = {
    id: 'agenda', descricao: 'A.', tools: [{ name: 'listar', description: 'L.', schema: { parse: (x) => x }, inputSchema: { type: 'object', properties: {} }, handler: async () => null }],
  };
  const montarFabrica = (layoutDasCapacidades, capacidades) => criarOrquestrador({
    base, capacidades, embedder: embedderPalavras(), protocolo: 'envelope', provider: () => ({}), layoutDasCapacidades,
  });
  for (const layout of ['diario', 'lista-fixa']) {
    assert.throws(() => montarFabrica(layout, [guia]), /conhecimento só é suportado no layout 'agrupado'/);
    assert.doesNotThrow(() => montarFabrica(layout, [acao]), `${layout}: só de ação segue aceito`);
  }
  assert.doesNotThrow(() => montarFabrica('agrupado', [guia]));
});
