import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { criarConstrutorDePrompt, systemVazio } from '../src/prompt-builder.js';
import {
  normalizarCapacidadesCarregadas, validarConfigDeCapacidadesCarregadas, avisosDeClasseDasCapacidadesCarregadas,
} from '../src/capacidades-carregadas.js';
import {
  ESTADO_INICIAL, provedorFalso, embedderPalavras,
} from './helpers-conhecimento.js';

/**
 * `capacidadesCarregadas` (0.4.1): a capacidade de AÇÃO carregada (chave, fato, ranking, pedido do modelo) pode ir para uma
 * seção volátil, depois do corte do system, em vez de ficar no `<capabilities>` estável. O que o teste trava:
 *   - o padrão é o de antes, byte a byte;
 *   - com 'volatil', dois jobs com chaves diferentes têm a mensagem estável (`sys`) idêntica e as carregadas aparecem na volátil;
 *   - a posição vem da prioridade; classe inválida e empate de prioridade são recusados (R18); aviso S-1;
 *   - a capacidade pedida pelo modelo no meio do turno vai para a volátil e continua nos turnos seguintes.
 */

const tool = (name) => ({
  name, description: `Faz ${name}.`, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }),
});
const capacidades = () => [
  { id: 'base', descricao: 'Piso: sempre presente.', tools: [tool('ler')] },
  { id: 'cadastro', descricao: 'Padrões de cadastro.', piso: false, semanticText: 'cadastro formulario campo', tools: [tool('montar')] },
  { id: 'listagem', descricao: 'Padrões de listagem.', piso: false, semanticText: 'listagem tabela coluna', tools: [tool('listar')] },
];
const TEXTO = 'texto que nao fala de nada disso';

/** Roda a fábrica com `chaves` e devolve o que o provider recebeu e o que `aoMontar` viu. */
function fabrica({ chaves = [], extra = {}, roteiro = [], protocolo = 'envelope' } = {}) {
  const { provider, visto } = provedorFalso(protocolo, roteiro);
  const infos = [];
  const orq = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente de teste.</identidade>' }],
    capacidades: capacidades(),
    embedder: embedderPalavras(),
    protocolo,
    ...(protocolo === 'envelope' ? { protocoloOpts: { headless: true } } : {}),
    provider,
    decorarTool: (n, d) => d,
    separarSystemVolatil: true,
    catalogoDeChaves: ['cadastro', 'listagem'],
    chaves: (ctx) => ctx?.chaves ?? chaves,
    cargaPorChave: { cadastro: ['cadastro'], listagem: ['listagem'] },
    aoMontar: (info) => infos.push(info),
    ...extra,
  });
  return { orq, visto, infos };
}

/** Dois turnos com as mesmas chaves (a carga entra no 1º; o manual chega no seguinte, como o `carregar` das fontes). */
async function doisTurnos({ chaves, extra, roteiro }) {
  const f = fabrica({ chaves, extra, roteiro });
  const t1 = await f.orq.executarTurno({ texto: TEXTO, estado: ESTADO_INICIAL, ctx: { chaves } });
  const t2 = await f.orq.executarTurno({ texto: TEXTO, estado: t1.estado, historico: t1.historico, ctx: { chaves } });
  return { ...f, t1, t2 };
}

const devs = (info) => info.mensagens.filter((m) => m.role === 'developer');
const blocosDeCapacidade = (texto) => [...texto.matchAll(/<capability name="([^"]+)">/g)].map((m) => m[1]);

// ── padrão: o comportamento de antes, byte a byte ──────────────────────────────────────────────────

test('padrão: sem o campo, com `{}` e com `classe: estavel` o system é idêntico, e a carregada fica no <capabilities> estável', async () => {
  const sem = await doisTurnos({ chaves: ['cadastro'] });
  const vazio = await doisTurnos({ chaves: ['cadastro'], extra: { capacidadesCarregadas: {} } });
  const estavel = await doisTurnos({ chaves: ['cadastro'], extra: { capacidadesCarregadas: { classe: 'estavel', prioridade: 77 } } });
  for (const { infos } of [sem, vazio, estavel]) assert.ok(infos.length >= 2);
  for (const i of [0, 1]) {
    assert.equal(vazio.infos[i].system, sem.infos[i].system, `turno ${i + 1}: {} não muda nada`);
    assert.equal(estavel.infos[i].system, sem.infos[i].system, `turno ${i + 1}: 'estavel' não muda nada`);
    assert.deepEqual(estavel.infos[i].mensagens, sem.infos[i].mensagens);
  }
  const t2 = sem.infos[1];
  assert.ok(blocosDeCapacidade(t2.system).includes('cadastro'), 'a capacidade carregada aparece');
  assert.deepEqual(blocosDeCapacidade(devs(t2)[0].content).sort(), ['base', 'cadastro'].sort(),
    'no padrão a carregada está na mensagem ESTÁVEL, junto do piso');
  assert.equal(t2.system.split('<capabilities>').length - 1, 1, 'um bloco <capabilities> só');
});

// ── volátil: a mensagem estável não depende das chaves ──────────────────────────────────────────────

test("'volatil': jobs com chaves diferentes têm a mensagem estável idêntica; as carregadas ficam na volátil", async () => {
  const extra = { capacidadesCarregadas: { classe: 'volatil' } };
  const a = await doisTurnos({ chaves: ['cadastro'], extra });
  const b = await doisTurnos({ chaves: ['cadastro', 'listagem'], extra });
  for (const i of [0, 1]) {
    const [estavelA, volatilA] = devs(a.infos[i]);
    const [estavelB, volatilB] = devs(b.infos[i]);
    assert.equal(estavelA.id, 'sys');
    assert.equal(estavelA.content, estavelB.content, `turno ${i + 1}: a mensagem estável (sys) é a mesma nos dois jobs`);
    assert.deepEqual(blocosDeCapacidade(estavelA.content), ['base'], 'a estável só tem a capacidade de piso');
    assert.equal(volatilA.id, 'sys-volatil');
    assert.deepEqual(blocosDeCapacidade(volatilA.content), ['cadastro']);
    assert.deepEqual(blocosDeCapacidade(volatilB.content).sort(), ['cadastro', 'listagem']);
  }
  // a junção das duas mensagens com dois LF continua sendo o system inteiro
  const info = b.infos[1];
  assert.equal(devs(info).map((m) => m.content).join('\n\n'), info.system);
});

test("'volatil': as funções e o manual da carregada são os de sempre, só mudaram de lugar", async () => {
  const padrao = await doisTurnos({ chaves: ['cadastro'] });
  const volatil = await doisTurnos({ chaves: ['cadastro'], extra: { capacidadesCarregadas: { classe: 'volatil' } } });
  const bloco = (system, id) => system.match(new RegExp(`<capability name="${id}">[\\s\\S]*?</capability>`))?.[0];
  for (const i of [0, 1]) {
    assert.equal(bloco(volatil.infos[i].system, 'cadastro'), bloco(padrao.infos[i].system, 'cadastro'), 'mesmo <capability name="cadastro">');
    assert.equal(bloco(volatil.infos[i].system, 'base'), bloco(padrao.infos[i].system, 'base'));
  }
  // o que o modelo pode chamar não muda
  assert.deepEqual(volatil.t2.estado.kairos, padrao.t2.estado.kairos);
  assert.deepEqual(volatil.visto.requests.map((r) => r.tools ?? null), padrao.visto.requests.map((r) => r.tools ?? null));
});

test("'volatil' sem carregada: não há seção volátil e o system é o do padrão", async () => {
  const padrao = await doisTurnos({ chaves: [] });
  const volatil = await doisTurnos({ chaves: [], extra: { capacidadesCarregadas: { classe: 'volatil' } } });
  assert.equal(volatil.infos[0].system, padrao.infos[0].system);
  assert.equal(devs(volatil.infos[0]).length, 1);
});

test("'volatil' sem capacidade de piso: a legenda do catálogo vem na seção volátil (uma vez)", () => {
  const c = criarConstrutorDePrompt({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>x</identidade>' }],
    separarSystemVolatil: true,
    capacidadesCarregadas: { classe: 'volatil', prioridade: 50.75, piso: new Set() },
  });
  const { system } = c.acumular({
    anterior: systemVazio(), system: [], turno: [{ ref: 'agenda/tool/listar', label: 'l', content: 'MANUAL-LISTAR', destination: 'turn:context', priority: 1 }],
    indice: [], conscientes: ['agenda/tool/listar'], providersCarregados: ['agenda'],
  });
  const p = c.montar({ contexto: {}, texto: 'oi', system, efemeros: [], historico: [] });
  const ds = p.mensagens.filter((m) => m.role === 'developer');
  assert.equal(ds.length, 2, 'a identidade fica na estável e as carregadas na volátil');
  assert.ok(!ds[0].content.includes('<capabilities>'), 'sem piso e sem instrução não existe bloco estável de capacidades');
  assert.equal(p.system.split('<capabilities>').length - 1, 1);
  assert.match(ds[1].content, /^<capabilities>\nAs funções que você pode chamar chegam por camada/, 'a legenda abre a seção volátil');
  assert.match(ds[1].content, /MANUAL-LISTAR/);
});

// ── a posição vem da prioridade ─────────────────────────────────────────────────────────────────────

const base = () => [{ nome: 'identidade', conteudo: '<identidade>x</identidade>' }];
const bloco = (ref, content, destination, priority) => ({ ref, label: ref, content, destination, priority });
function sistemaDoConstrutor(c) {
  const { system } = c.acumular({
    anterior: systemVazio(),
    system: [bloco('ctx/estavel', 'CONTEXTO-ESTAVEL', 'system:stable', 51)],
    turno: [bloco('base/tool/ler', 'MANUAL-BASE', 'turn:context', 1), bloco('cad/tool/montar', 'MANUAL-CAD', 'turn:context', 1)],
    indice: [], conscientes: ['base/tool/ler', 'cad/tool/montar'], providersCarregados: ['base', 'cad'],
  });
  return c.montar({ contexto: {}, texto: 'oi', system, efemeros: [], historico: [] });
}

test('prioridade: a seção entra na posição pedida, antes ou depois de uma contribuição estável', () => {
  const emOrdem = (prioridade) => {
    const c = criarConstrutorDePrompt({
      base, separarSystemVolatil: true,
      capacidadesCarregadas: { classe: 'volatil', prioridade, piso: new Set(['base']) },
    });
    const p = sistemaDoConstrutor(c);
    return { p, ordem: [p.system.indexOf('MANUAL-CAD'), p.system.indexOf('CONTEXTO-ESTAVEL')] };
  };
  // 50.75 vem ANTES do contexto estável em 51: o corte cai nas carregadas e o contexto estável vira volátil de fato
  const antes = emOrdem(50.75);
  assert.ok(antes.ordem[0] < antes.ordem[1]);
  assert.ok(!antes.p.mensagens[0].content.includes('CONTEXTO-ESTAVEL'));
  assert.ok(antes.p.mensagens[1].content.includes('CONTEXTO-ESTAVEL'));
  // 52 vem DEPOIS: o contexto estável fica na estável, e só a carregada é volátil
  const depois = emOrdem(52);
  assert.ok(depois.ordem[1] < depois.ordem[0]);
  assert.ok(depois.p.mensagens[0].content.includes('CONTEXTO-ESTAVEL'));
  assert.ok(!depois.p.mensagens[0].content.includes('MANUAL-CAD'));
  assert.ok(depois.p.mensagens[1].content.includes('MANUAL-CAD'));
  assert.ok(depois.p.mensagens[0].content.includes('MANUAL-BASE'), 'a de piso continua na estável');
});

test('o construtor recusa classe volátil em layout que não é o agrupado', () => {
  for (const layoutDasCapacidades of ['diario', 'lista-fixa']) {
    assert.throws(
      () => criarConstrutorDePrompt({ base, layoutDasCapacidades, capacidadesCarregadas: { classe: 'volatil', prioridade: 50.75, piso: new Set() } }),
      /só é suportada no layout 'agrupado'/,
    );
  }
  assert.doesNotThrow(() => criarConstrutorDePrompt({ base, layoutDasCapacidades: 'diario', capacidadesCarregadas: { classe: 'estavel', prioridade: 50.75, piso: new Set() } }));
});

// ── R18 e S-1 ───────────────────────────────────────────────────────────────────────────────────────

test('R18: classe fora de estavel/volatil, prioridade que não é número e valor que não é objeto', () => {
  const erros = (bruto) => validarConfigDeCapacidadesCarregadas({ bruto, normalizado: normalizarCapacidadesCarregadas(bruto) });
  assert.deepEqual(erros(undefined), []);
  assert.deepEqual(erros({}), []);
  assert.deepEqual(erros({ classe: 'volatil', prioridade: 60 }), []);
  assert.match(erros({ classe: 'fria' })[0], /R18: capacidadesCarregadas\.classe deve ser 'estavel' ou 'volatil' \(recebido "fria"\)/);
  assert.match(erros({ prioridade: '60' })[0], /R18: capacidadesCarregadas\.prioridade deve ser um número/);
  assert.match(erros({ prioridade: Infinity })[0], /deve ser um número/);
  for (const ruim of [null, 'volatil', ['volatil'], 3]) assert.match(erros(ruim)[0], /R18: `capacidadesCarregadas` deve ser um objeto/);
});

test('R18: empate de prioridade com o bloco de capacidades, com o conhecimento e com contribuição estável do host (só com `volatil`)', () => {
  const bruto = (prioridade) => ({ classe: 'volatil', prioridade });
  const erros = (b, extra = {}) => validarConfigDeCapacidadesCarregadas({
    bruto: b, normalizado: normalizarCapacidadesCarregadas(b), prioridadeDasCapacidades: 50, ...extra,
  });
  assert.match(erros(bruto(50))[0], /mesma prioridade \(50\).*o bloco de capacidades de ação/);
  assert.match(erros(bruto(50.5), { prioridadesDoConhecimento: [['conhecimento.prioridade (guias carregados)', 50.5]] })[0], /guias carregados/);
  assert.match(erros(bruto(60), { prioridadesEstaveisDoHost: [{ ref: 'papel/piso/projeto', priority: 60 }] })[0], /a contribuição papel\/piso\/projeto/);
  assert.deepEqual(erros(bruto(50.75)), [], 'o padrão não empata com os blocos da fábrica');
  // com 'estavel' a prioridade não posiciona nada: não empata
  assert.deepEqual(erros({ classe: 'estavel', prioridade: 50 }), []);
});

test('S-1: avisa quando um bloco declarado estável fica depois da seção volátil, e só se o host declarou o campo', () => {
  const conhecimento = {
    classeDoIndice: 'estavel', prioridadeDoIndice: 49.6, classeDoPiso: 'estavel', prioridadeDoPiso: 50.25, classe: 'volatil', prioridade: 50.5,
  };
  const avisos = (declarou, bruto) => avisosDeClasseDasCapacidadesCarregadas({
    declarou, normalizado: normalizarCapacidadesCarregadas(bruto), prioridadeDasCapacidades: 50, conhecimento,
  });
  assert.deepEqual(avisos(false, undefined), []);
  assert.deepEqual(avisos(true, { classe: 'volatil' }), [], 'o padrão (50.75) fica depois de tudo: nada estável depois dele');
  const cedo = avisos(true, { classe: 'volatil', prioridade: 40 });
  assert.equal(cedo.length, 3, 'o bloco de piso e os dois blocos estáveis do conhecimento ficam depois');
  assert.match(cedo[0], /capacidadesCarregadas: o bloco capacidades de piso .*'estavel'.*depois de capacidades carregadas .*volátil/);
  assert.match(cedo.join('\n'), /guias de piso/);
  assert.deepEqual(avisos(true, { classe: 'estavel' }), [], "com 'estavel' as carregadas ficam no bloco de capacidades: nada a avisar");
});

test('R18 na montagem: classe inválida e empate recusam o turno, com a mensagem da recusa', async () => {
  const roda = (capacidadesCarregadas, extra = {}) => fabrica({ extra: { capacidadesCarregadas, ...extra } })
    .orq.executarTurno({ texto: TEXTO, estado: ESTADO_INICIAL, ctx: { chaves: [] } });
  await assert.rejects(() => roda({ classe: 'gelada' }), /capacidadesCarregadas inválida: R18: capacidadesCarregadas\.classe/);
  await assert.rejects(() => roda({ classe: 'volatil', prioridade: 50 }), /R18: mesma prioridade \(50\)/);
  await assert.rejects(
    () => roda({ classe: 'volatil', prioridade: 60 }, { contribuicoes: [{
      ref: 'x/piso', kind: 'context', floor: true, destination: 'system:stable', priority: 60, description: 'x', read: async () => 'x',
    }] }),
    /R18: mesma prioridade \(60\).*a contribuição x\/piso/,
  );
  await assert.rejects(() => roda('volatil'), /R18: `capacidadesCarregadas` deve ser um objeto/);
  await assert.doesNotReject(() => roda({ classe: 'volatil' }));
});

test("R18 na montagem: o 'volatil' em layout diário falha na criação do orquestrador", () => {
  assert.throws(
    () => fabrica({ extra: { layoutDasCapacidades: 'diario', capacidadesCarregadas: { classe: 'volatil' } } }),
    /só é suportada no layout 'agrupado'/,
  );
});

// ── pedida pelo modelo no meio do turno ─────────────────────────────────────────────────────────────

test("'volatil': a capacidade pedida pelo modelo no meio do turno vai para a volátil e continua no turno seguinte", async () => {
  const extra = { capacidadesCarregadas: { classe: 'volatil' } };
  const roteiro = [[{ tool: 'load_capability', args: { refs: ['cadastro__montar'] } }]];
  const f = fabrica({ extra, roteiro });
  const semPedido = fabrica({ extra });
  const t1 = await f.orq.executarTurno({ texto: TEXTO, estado: ESTADO_INICIAL, ctx: { chaves: [] } });
  const t0 = await semPedido.orq.executarTurno({ texto: TEXTO, estado: ESTADO_INICIAL, ctx: { chaves: [] } });
  // a mensagem estável do início do turno é a mesma com ou sem o pedido
  assert.equal(f.visto.requests[0].messages.filter((m) => m.role === 'developer')[0].content,
    semPedido.visto.requests[0].messages.filter((m) => m.role === 'developer')[0].content);
  assert.ok(!blocosDeCapacidade(f.visto.sistemas[0]).includes('cadastro'), 'antes do pedido a capacidade não está no prompt');
  // nenhuma chave de carga: a capacidade veio só do pedido do modelo e carregou
  assert.ok(t1.estado.kairos.loadedProviders.includes('cadastro'), `carregadas: ${t1.estado.kairos.loadedProviders}`);
  assert.equal(t0.estado.kairos.loadedProviders.includes('cadastro'), false);

  // turno seguinte: a carregada continua (append-only) e está na volátil, não na estável
  const t2 = await f.orq.executarTurno({ texto: TEXTO, estado: t1.estado, historico: t1.historico, ctx: { chaves: [] } });
  assert.ok(t2.estado.kairos.loadedProviders.includes('cadastro'));
  const info = f.infos[f.infos.length - 1];
  const [estavel, volatil] = devs(info);
  assert.deepEqual(blocosDeCapacidade(estavel.content), ['base'], 'a estável segue só com o piso');
  assert.deepEqual(blocosDeCapacidade(volatil.content), ['cadastro'], 'a pedida vai na volátil');
  assert.equal(estavel.content, devs(t0 && semPedido.infos[semPedido.infos.length - 1])[0].content,
    'a mensagem estável é a de um job que nunca pediu a capacidade');
});
