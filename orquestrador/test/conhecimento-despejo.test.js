import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { descartaveis, estadoDespejoVazio, registrarTurno, registrarDescarte } from '../src/despejo/registro-de-uso.js';
import { usadasDoTurno, protecaoDoDespejo, fecharTurnoDoDespejo } from '../src/despejo/costura.js';
import { itensDeclarados } from '../src/despejo/comportamento.js';
import { criarOrquestrador } from '../src/index.js';
import { ESTADO_INICIAL, embedderPalavras, vezes } from './helpers-conhecimento.js';

/**
 * Uso e despejo por item (plano 2.3, spec §3.3, K15).
 *
 * A capacidade de ação não muda: função não sai sozinha (R4), só a capacidade inteira ociosa. O ITEM de conhecimento é
 * texto longo e sai sozinho, item a item, quando a capacidade FICA e ele não é usado há mais de `x` mensagens. O que a
 * chave e o fato determinam conta como uso. Piso e fixo nunca saem sozinhos.
 */

// ── a conta pura ─────────────────────────────────────────────────────────────────────────────────

const sys = (...caps) => ({
  capacidades: caps.map(([id, refs]) => ({
    id, funcoes: refs.map((r) => ({ ref: `${id}/tool/${r}`, nome: `${id}__${r}`, indice: r, manual: 'm' })),
  })),
});
const ESTADO = (...itens) => ({ ...estadoDespejoVazio(), itens: Object.fromEntries(itens) });
const cap = (id, ultimoUso = 0) => [id, { tipo: 'capacidade', capId: id, entrouEm: 0, ultimoUso }];
const fn = (ref, ultimoUso = 0) => [ref, { tipo: 'funcao', capId: ref.split('/')[0], entrouEm: 0, ultimoUso }];
const CONHECIMENTO = { ids: new Set(['guia']), fixos: new Set(['guia/tool/fixo']) };
const ARGS = { piso: new Set(), porCapacidade: new Map(), x: 3 };

test('descartaveis: item parado numa capacidade de conhecimento que fica sai; o texto-base e o fixo ficam', () => {
  const estado = ESTADO(cap('guia', 9), fn('guia/tool/fixo', 0), fn('guia/tool/velho', 2), fn('guia/tool/novo', 8), fn('guia/tool/semuso', null));
  const r = descartaveis(estado, { ...ARGS, mensagem: 9, system: sys(['guia', ['fixo', 'velho', 'novo', 'semuso']]), conhecimento: CONHECIMENTO });
  assert.deepEqual(r.capacidades, []);
  assert.deepEqual(r.funcoes.sort(), ['guia/tool/semuso', 'guia/tool/velho'], 'o sem uso nunca usado envelhece desde a entrada; o fixo e o recente ficam');
});

test('descartaveis: item sem uso nenhum conta desde a entrada (entrouEm), como a capacidade', () => {
  const estado = ESTADO(cap('guia', 9), ['guia/tool/a', { tipo: 'funcao', capId: 'guia', entrouEm: 1, ultimoUso: null }]);
  assert.deepEqual(descartaveis(estado, { ...ARGS, mensagem: 9, system: sys(['guia', ['a']]), conhecimento: CONHECIMENTO }).funcoes, ['guia/tool/a']);
  assert.deepEqual(descartaveis(estado, { ...ARGS, mensagem: 4, system: sys(['guia', ['a']]), conhecimento: CONHECIMENTO }).funcoes, [], 'ainda dentro de x');
});

test('descartaveis: capacidade de conhecimento parada sai INTEIRA (os itens não são marcados à parte)', () => {
  const estado = ESTADO(cap('guia', 1), fn('guia/tool/a', 1));
  const r = descartaveis(estado, { ...ARGS, mensagem: 9, system: sys(['guia', ['a']]), conhecimento: CONHECIMENTO });
  assert.deepEqual(r, { capacidades: ['guia'], funcoes: [] });
});

test('descartaveis: capacidade de AÇÃO não muda (R4): função parada numa capacidade que fica não sai', () => {
  const estado = ESTADO(cap('agenda', 9), fn('agenda/tool/velha', 0));
  const r = descartaveis(estado, { ...ARGS, mensagem: 9, system: sys(['agenda', ['velha']]), conhecimento: CONHECIMENTO });
  assert.deepEqual(r, { capacidades: [], funcoes: [] });
  assert.deepEqual(descartaveis(estado, { ...ARGS, mensagem: 9, system: sys(['agenda', ['velha']]) }), { capacidades: [], funcoes: [] }, 'sem o parâmetro, igual');
});

test('descartaveis: piso e sticky nunca; x por capacidade vale para o item; item sem manual não é marcado', () => {
  const estado = ESTADO(cap('guia', 9), fn('guia/tool/a', 0));
  const sistema = sys(['guia', ['a']]);
  assert.deepEqual(descartaveis(estado, { ...ARGS, piso: new Set(['guia']), mensagem: 9, system: sistema, conhecimento: CONHECIMENTO }).funcoes, []);
  assert.deepEqual(descartaveis(estado, { ...ARGS, porCapacidade: new Map([['guia', { sticky: true }]]), mensagem: 9, system: sistema, conhecimento: CONHECIMENTO }).funcoes, []);
  assert.deepEqual(descartaveis(estado, { ...ARGS, porCapacidade: new Map([['guia', { x: 20 }]]), mensagem: 9, system: sistema, conhecimento: CONHECIMENTO }).funcoes, []);
  const semManual = { capacidades: [{ id: 'guia', funcoes: [{ ref: 'guia/tool/a', nome: 'guia__a', indice: 'a' }] }] };
  assert.deepEqual(descartaveis(estado, { ...ARGS, mensagem: 9, system: semManual, conhecimento: CONHECIMENTO }).funcoes, []);
});

test('usadasDoTurno: o que a chave e o fato trouxeram conta como uso; capacidade inteira conta só para a capacidade', () => {
  const r = usadasDoTurno({
    operacoes: [], nomeParaRef: new Map(),
    carregadasPeloModelo: [{ ref: 'guia/tool/b', capId: 'guia' }],
    emUsoPorCarga: [{ ref: 'guia/tool/a', capId: 'guia' }, { ref: 'guia/tool/b', capId: 'guia' }, { ref: null, capId: 'outra' }, { ref: null, capId: 'outra' }],
  });
  assert.deepEqual(r.usadas, [
    { ref: 'guia/tool/b', capId: 'guia' }, { ref: 'guia/tool/a', capId: 'guia' }, { ref: null, capId: 'outra' },
  ]);
  assert.deepEqual([...r.usadasRefs].sort(), ['guia/tool/a', 'guia/tool/b']);
  assert.deepEqual([...r.usadasCaps].sort(), ['guia', 'outra']);
  assert.deepEqual(usadasDoTurno({ operacoes: [], nomeParaRef: new Map() }).usadas, [], 'sem carga, sem mudança');
});

test('registrarTurno: uso da capacidade inteira (ref nulo) renova a capacidade e não inventa item', () => {
  const estado = registrarTurno(ESTADO(cap('guia', 0)), { mensagem: 5, system: sys(['guia', ['a']]), usadas: [{ ref: null, capId: 'guia' }] });
  assert.equal(estado.itens.guia.ultimoUso, 5);
  assert.equal(estado.itens['guia/tool/a'].ultimoUso, null, 'o item não foi usado');
  assert.ok(!('null' in estado.itens));
});

test('protecaoDoDespejo: o que a chave trouxe neste turno não sai, mesmo parado há muito', () => {
  const marcadosBrutos = { capacidades: ['guia', 'outra'], funcoes: ['guia/tool/a', 'guia/tool/b'] };
  const base = { marcadosBrutos, refsDoLoop: [], capacidades: [], sinalForte: () => false };
  assert.deepEqual(protecaoDoDespejo({ ...base, emUsoPorCarga: [{ ref: 'guia/tool/a', capId: 'guia' }] }).marcados, { capacidades: ['guia', 'outra'].filter((c) => c !== 'guia'), funcoes: ['guia/tool/b'] });
  assert.deepEqual(protecaoDoDespejo({ ...base, emUsoPorCarga: [{ ref: null, capId: 'outra' }] }).marcados, { capacidades: ['guia'], funcoes: ['guia/tool/a', 'guia/tool/b'] });
  assert.deepEqual(protecaoDoDespejo(base).marcados, marcadosBrutos, 'sem carga nada muda');
});

test('registrarDescarte: o item despejado fica anotado (aviso e volta) e perde o registro de uso', () => {
  const sistema = sys(['guia', ['a', 'b']]);
  const antes = ESTADO(cap('guia', 9), fn('guia/tool/a', 3), fn('guia/tool/b', 9));
  const depois = registrarDescarte(antes, { mensagem: 9, capacidades: [], funcoes: ['guia/tool/a'], system: sistema });
  assert.ok(!('guia/tool/a' in depois.itens));
  assert.ok('guia/tool/b' in depois.itens);
  assert.deepEqual(depois.descartadas['guia/tool/a'], { tipo: 'funcao', capId: 'guia', em: 9, usada: true, nomes: ['guia__a'] });
});

test('fecharTurnoDoDespejo: uso por carga de capacidade inteira não promove ref nenhuma nem quebra', () => {
  const r = fecharTurnoDoDespejo({
    kairos: { loadedProviders: ['guia'], hydratedTools: [], consciousTools: [], loadedSkills: [], recentUse: [] },
    estadoDoDespejo: estadoDespejoVazio(),
    system: sys(['guia', ['a']]), systemEnviado: 'x', cauda: [], caudaDoTurno: [],
    despejadas: { capacidades: [], funcoes: [] },
    usadas: [{ ref: null, capId: 'guia' }, { ref: 'guia/tool/a', capId: 'guia' }],
    capacidades: [], caudaLigada: true, m: 2, turno: 4,
  });
  assert.deepEqual(r.kairos.hydratedTools, []);
  assert.equal(r.estadoDoDespejo.itens.guia.ultimoUso, 4);
  assert.ok(!('null' in r.estadoDoDespejo.itens));
});

test('itensDeclarados: só o item que estava ao alcance do modelo e foi declarado pelo nome exposto', () => {
  const noPrompt = [{ nome: 'guia__a', ref: 'guia/tool/a' }, { nome: 'guia__b', ref: 'guia/tool/b' }];
  assert.deepEqual(itensDeclarados(noPrompt, ['guia__a', 'guia__zzz', 7]), [{ ref: 'guia/tool/a', capId: 'guia' }]);
  assert.deepEqual(itensDeclarados(noPrompt, undefined), []);
  assert.deepEqual(itensDeclarados([], ['guia__a']), []);
});

// ── na fábrica, vários turnos ────────────────────────────────────────────────────────────────────

const respostaEnvelope = (chat, comandos = []) => JSON.stringify({ blocos: [{ chat, comandos: comandos.map((c) => ({ tool: c.tool, args: JSON.stringify(c.args) })) }] });
const COM_PAUSA = () => ({ ultimaChamadaEm: Date.now() - 60_000 });

/** Provider que responde por TURNO: `pedidos[i]` = os `load_capability` do turno i (ou nada). Guarda o que o modelo leu. */
function provedorPorTurno(pedidos) {
  const visto = { retornos: [] };
  let turno = -1;
  let chamadaNoTurno = 0;
  const provider = () => ({
    name: 'fake', model: 'f',
    capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
    async generate(req) {
      if (chamadaNoTurno === 0) turno += 1;
      const refs = pedidos[turno] ?? [];
      if (chamadaNoTurno === 0 && refs.length) {
        chamadaNoTurno = 1;
        return { text: respostaEnvelope('x', [{ tool: 'load_capability', args: { refs } }]), stopReason: 'completed' };
      }
      if (chamadaNoTurno === 1) visto.retornos[turno] = req.messages.filter((m) => m.role !== 'system').map((m) => String(m.content)).join('\n');
      chamadaNoTurno = 0;
      return { text: respostaEnvelope('fim'), stopReason: 'completed' };
    },
  });
  return { provider, visto };
}

const item = (id, texto, extra = {}) => ({ id, titulo: id, resumo: `resumo de ${id}`, texto, ...extra });
const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes do guia.', semanticText: 'zzz guia nunca casa', instrucoes: 'TEXTO-BASE',
  itens: [item('fixo', 'DOC-FIXO', { fixo: true }), item('a', 'DOC-A'), item('b', 'DOC-B')],
};
const AGENDA = {
  id: 'agenda', piso: false, descricao: 'Agenda.', semanticText: 'zzz agenda nunca casa',
  tools: [
    { name: 'listar', description: 'Lista.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}), fixa: false },
    { name: 'criar', description: 'Cria.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}), fixa: false },
  ],
};

/** `turnos`: quantos; `pedidos[i]`: load_capability do turno i. Devolve o `payload.system` de cada turno e o estado final. */
async function conversa({ pedidos = [], turnos, extra = {}, capacidades = [AGENDA, GUIA], x = 2, ctx = () => ({}) }) {
  const { provider, visto } = provedorPorTurno(pedidos);
  const infos = [];
  const o = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>A.</identidade>' }],
    capacidades, embedder: embedderPalavras(), protocolo: 'envelope', protocoloOpts: { headless: true }, provider, decorarTool: (n, d) => d,
    despejo: { cauda: true, despejo: true, x, pausaMin: 0 },
    aoMontar: (i) => infos.push(i),
    ...extra,
  });
  const sistemas = [];
  const resultados = [];
  let estado = ESTADO_INICIAL;
  let historico = [];
  for (let i = 0; i < turnos; i += 1) {
    const t = await o.executarTurno({ texto: `conversa qualquer numero ${i}`, estado, historico, ctx: ctx(i), medidasDoCache: COM_PAUSA() });
    sistemas.push(t.payload.system);
    resultados.push(t);
    estado = t.estado;
    historico = t.historico;
  }
  await o.fechar();
  return { sistemas, resultados, visto, infos };
}

const SEMPRE_A_B = Array.from({ length: 8 }, () => ['guia__b']);

test('item pedido e não reusado sai depois de x mensagens; a capacidade fica com o texto-base e os fixos', async () => {
  // Turno 0: pede a e b. Depois só reusa o b, que mantém a capacidade viva. O a envelhece.
  const { sistemas } = await conversa({ pedidos: [['guia__a', 'guia__b'], ...SEMPRE_A_B], turnos: 7 });
  assert.match(sistemas[1], /DOC-A/, 'o item pedido está no system no turno seguinte');
  const ultimo = sistemas[6];
  assert.doesNotMatch(ultimo, /DOC-A/, 'o item sem uso saiu');
  assert.match(ultimo, /DOC-B/, 'o item que o modelo segue pedindo fica');
  assert.match(ultimo, /TEXTO-BASE/, 'a capacidade fica com o texto-base');
  assert.match(ultimo, /DOC-FIXO/, 'e com o fixo');
});

test('o item despejado volta a ser só a linha do índice e pode ser pedido de novo', async () => {
  const { sistemas, visto } = await conversa({ pedidos: [['guia__a', 'guia__b'], ...SEMPRE_A_B.slice(0, 5), ['guia__a'], [], []], turnos: 9 });
  assert.doesNotMatch(sistemas[6], /DOC-A/);
  assert.match(sistemas[6], /guia__a — a: resumo de a/, 'a linha do índice continua lá');
  assert.match(visto.retornos[6], /DOC-A/, 'o pedido de novo (turno 6) devolve o texto');
  assert.match(sistemas[7], /DOC-A/, 'e o item volta ao system no turno seguinte');
});

test('o item que a chave segura não sai, mesmo sem nenhum uso do modelo', async () => {
  const { sistemas } = await conversa({
    turnos: 7,
    extra: { catalogoDeChaves: ['cadastro'], chaves: () => ['cadastro'], cargaPorChave: { cadastro: ['guia/a'] } },
  });
  for (const [i, s] of sistemas.entries()) assert.match(s, /DOC-A/, `turno ${i}`);
});

test('o item que a chave soltou volta ao regime do despejo: sai depois de x mensagens sem uso', async () => {
  // A chave traz a e b nos dois primeiros turnos e sai. O modelo segue pedindo só o b.
  const { sistemas } = await conversa({
    turnos: 9, x: 2,
    ctx: (i) => ({ chaves: i < 2 ? ['cadastro'] : [] }),
    extra: { catalogoDeChaves: ['cadastro'], chaves: (ctx) => ctx.chaves, cargaPorChave: { cadastro: ['guia/a', 'guia/b'] } },
    pedidos: [[], [], ['guia__b'], ['guia__b'], ['guia__b'], ['guia__b'], ['guia__b'], ['guia__b'], ['guia__b']],
  });
  assert.match(sistemas[0], /DOC-A/);
  assert.match(sistemas[3], /DOC-A/, 'a chave saiu, mas o item não sai de imediato: dentro de x ele fica');
  assert.doesNotMatch(sistemas[8], /DOC-A/, 'sem a chave e sem uso, o item saiu');
  assert.match(sistemas[8], /DOC-B/, 'o que o modelo segue pedindo fica');
});

test('o fixo não sai sozinho enquanto a capacidade fica', async () => {
  const { sistemas } = await conversa({
    turnos: 8,
    extra: { catalogoDeChaves: ['cadastro'], chaves: () => ['cadastro'], cargaPorChave: { cadastro: ['guia/b'] } },
  });
  for (const s of sistemas) assert.match(s, /DOC-FIXO/);
});

test('capacidade de conhecimento sem uso sai INTEIRA; o aviso diz o que saiu (só o que já foi usado)', async () => {
  const { sistemas, resultados } = await conversa({ pedidos: [['guia']], turnos: 6, x: 1 });
  assert.match(sistemas[1], /TEXTO-BASE/, 'o id pedido traz a capacidade');
  assert.doesNotMatch(sistemas[5], /TEXTO-BASE|DOC-FIXO/, 'sem uso a capacidade inteira saiu');
  const saiu = resultados.findIndex((r) => (r.despejo?.descartaveis?.capacidades ?? []).includes('guia'));
  assert.ok(saiu >= 0, 'o despejo marcou a capacidade');
});

test('capacidade de AÇÃO: função parada numa capacidade que fica continua não saindo sozinha (R4)', async () => {
  // O modelo carrega listar e criar; depois só reusa o listar. O criar fica (a capacidade fica viva e função não sai sozinha).
  const { sistemas } = await conversa({
    pedidos: [['agenda__listar', 'agenda__criar'], ['agenda__listar'], ['agenda__listar'], ['agenda__listar'], ['agenda__listar'], ['agenda__listar'], ['agenda__listar']],
    turnos: 7, x: 1,
  });
  assert.match(sistemas[6], /Cria\./, 'o manual da função parada segue no system');
});

test('declaração: o item que o modelo declara em _contribuicoes_usadas conta como uso e não sai', async () => {
  const { sistemas, resultados } = await conversa({
    pedidos: [['guia__a', 'guia__b'], ...SEMPRE_A_B],
    turnos: 7,
    extra: {
      despejo: { cauda: true, despejo: true, comportamento: true, x: 2, pausaMin: 0 },
      aoPrepararHabilidade: async () => ({ sucessos: [], falhas: [] }),
      idsDeclaradosNoTurno: () => ['guia__a'],
    },
  });
  for (const [i, s] of sistemas.slice(1).entries()) assert.match(s, /DOC-A/, `turno ${i + 1}: declarado, não sai`);
  assert.deepEqual(resultados[2].comportamento.itensDeclarados, ['guia/tool/a']);
  assert.ok(vezes(sistemas[6], 'DOC-A') === 1);
});

test('declaração de nome que não é item do prompt não conta (o modelo só promove o que lhe foi oferecido)', async () => {
  const { resultados } = await conversa({
    pedidos: [[], []], turnos: 2,
    extra: {
      despejo: { cauda: true, despejo: true, comportamento: true, x: 2, pausaMin: 0 },
      aoPrepararHabilidade: async () => ({ sucessos: [], falhas: [] }),
      idsDeclaradosNoTurno: () => ['guia__a', 'inventado'],
    },
  });
  assert.equal(resultados[0].comportamento.itensDeclarados, undefined, 'o item não estava ao alcance: a saída não ganha a chave');
});
