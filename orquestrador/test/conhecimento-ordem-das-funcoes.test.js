import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, ESTADO_INICIAL, PROTOCOLOS } from './helpers-conhecimento.js';
import { ordemDoKairosSemRefinador } from '../src/conhecimento/tetos.js';

/**
 * B2 (revisão da Fase 2): com capacidade de conhecimento no catálogo, os tetos por tipo reordenavam as funções pela nota
 * crua do `explain`. Sem refinador de `tool` o Kairos não põe nota no `explain` (contrato dele: notas `-Infinity`, vale a
 * ordem do provider), e com refinador a ordem que vale é a do refinador; a reordenação pela nota desfazia as duas.
 *
 * Regra: a fábrica nunca reordena pela nota crua. Corta na ordem que o Kairos entregou; sem refinador do host registra um
 * refinador de `tool` neutro, para o Kairos entregar na ordem da nota. Critério de aceite: com o mesmo host, o conjunto e a
 * ordem das FUNÇÕES hidratadas com `limiteDeTools = L` são iguais com e sem capacidade de conhecimento.
 */

const tool = (name, description, extra = {}) => ({
  name, description, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), fixa: false, ...extra,
});
const item = (id, resumo, texto) => ({ id, titulo: id, resumo, texto });
const A = () => ({
  id: 'aaa', piso: false, descricao: 'Coisas A.', semanticText: 'agenda reuniao',
  tools: [tool('x1', 'marcar reuniao agenda'), tool('x2', 'listar compromisso horario'), tool('x3', 'cancelar reuniao')],
});
const B = () => ({
  id: 'bbb', piso: false, descricao: 'Coisas B.', semanticText: 'relatorio pdf',
  tools: [tool('y1', 'emitir relatorio pdf mensal'), tool('y2', 'agenda relatorio horario'), tool('y3', 'zebra unrelated')],
});
const G1 = () => ({
  id: 'g1', tipo: 'conhecimento', piso: false, descricao: 'Guia 1.', semanticText: 'agenda reuniao relatorio', instrucoes: 'BASE1',
  itens: [item('i1', 'reuniao agenda horario', 'T1'), item('i2', 'relatorio pdf mensal', 'T2')],
});
const G2 = () => ({
  id: 'g2', tipo: 'conhecimento', piso: false, descricao: 'Guia 2.', semanticText: 'horario compromisso', instrucoes: 'BASE2',
  itens: [item('j1', 'compromisso horario agenda', 'T3'), item('j2', 'relatorio mensal', 'T4')],
});
const TEXTO = 'marcar reuniao agenda horario compromisso relatorio pdf mensal';
const ehFuncao = (ref) => /^(aaa|bbb)\//.test(ref);

// Refinadores de host: o que o Jev faz é escolher por ref. (1) prefere uma função (a põe na frente); (2) só aceita as de uma capacidade.
const prefereX2 = { tool: (input) => ({ full: ['aaa/tool/x2', ...input.proposal.full.filter((r) => r !== 'aaa/tool/x2')], candidates: [] }) };
const soDaB = { tool: (input) => ({ full: input.proposal.full.filter((r) => r.startsWith('bbb/')), candidates: [] }) };
const inverte = { tool: (input) => ({ full: [...input.proposal.full].reverse(), candidates: [] }) };
const REFINADORES = { 'sem refinador do host': undefined, 'refinador que prefere x2': prefereX2, 'refinador que só aceita bbb': soDaB, 'refinador que inverte a lista': inverte };

async function turnoComInfo(protocolo, capacidades, limiteDeTools, refinadores, extra = {}) {
  const infos = [];
  const { o } = montarConhecimento({
    protocolo, capacidades,
    extra: { limiteDeTools, aoMontar: (i) => infos.push(i), ...(refinadores ? { refinadores } : {}), ...extra },
  });
  const estado = { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: capacidades.map((c) => c.id) } };
  const t = await o.executarTurno({ texto: TEXTO, estado, ctx: {} });
  await o.fechar();
  return { info: infos[0], t };
}

for (const protocolo of PROTOCOLOS) {
  for (const [rotulo, refinadores] of Object.entries(REFINADORES)) {
    test(`${protocolo}, ${rotulo}: conjunto e ordem das funções hidratadas são os do host sem conhecimento, para todo limiteDeTools`, async () => {
      let algumaHidratou = false;
      for (const L of [1, 2, 3, 4, 5]) {
        const sem = (await turnoComInfo(protocolo, [A(), B()], L, refinadores)).info.discover.tools.hydrate.filter(ehFuncao);
        const com = (await turnoComInfo(protocolo, [A(), B(), G1(), G2()], L, refinadores)).info.discover.tools.hydrate.filter(ehFuncao);
        assert.deepEqual(com, sem, `L=${L}: com conhecimento ${JSON.stringify(com)} × sem ${JSON.stringify(sem)}`);
        algumaHidratou ||= sem.length > 0;
      }
      assert.ok(algumaHidratou, 'pré-condição: o teste compara algo (alguma função hidrata)');
    });
  }
}

// Reprodução da revisão: a função de maior nota está no provider que vem DEPOIS. Sem refinador o Kairos não estampa nota
// (a fábrica reordenava por `-Infinity` e valia a ordem do provider): o corte para 1 função mantinha a errada.
for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: a função de maior nota fica, mesmo no provider declarado depois (limiteDeTools 1, sem refinador do host)`, async () => {
    const aaa = { id: 'aaa', piso: false, descricao: 'Coisas A.', semanticText: 'zebra', tools: [tool('x1', 'zebra unrelated'), tool('x2', 'zebra other')] };
    const bbb = { id: 'bbb', piso: false, descricao: 'Agenda.', semanticText: 'agenda reuniao', tools: [tool('marcar', 'marcar reuniao agenda horario compromisso')] };
    const guia = { id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Guia.', semanticText: 'quantum', instrucoes: 'BASE', itens: [item('q', 'quantum photon', 'QQQ')] };
    const pedido = 'marcar reuniao agenda horario compromisso zebra';
    const rodar = async (capacidades) => {
      const infos = [];
      const { o } = montarConhecimento({ protocolo, capacidades, extra: { limiteDeTools: 1, aoMontar: (i) => infos.push(i) } });
      const estado = { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: ['aaa', 'bbb'] } };
      await o.executarTurno({ texto: pedido, estado, ctx: {} });
      await o.fechar();
      return infos[0].discover.tools.hydrate.filter((ref) => /^(aaa|bbb)\//.test(ref));
    };
    const sem = await rodar([aaa, bbb]);
    const com = await rodar([aaa, bbb, guia]);
    assert.deepEqual(sem, ['bbb/tool/marcar'], 'pré-condição: sem conhecimento fica a de maior nota');
    assert.deepEqual(com, sem);
  });
}

test('a ordem dos itens também é a do Kairos: com duas capacidades de conhecimento, o teto mantém o item de maior nota, qualquer que seja a ordem de declaração', async () => {
  const grande = (id, resumo) => item(id, resumo, `${id} ${'z'.repeat(300)}`);
  // `fraco` é da primeira capacidade declarada e quase não tem a ver com o pedido; `forte` é da segunda e tem tudo a ver.
  const FRACO = { id: 'g1', tipo: 'conhecimento', piso: false, descricao: 'Guia fraco.', semanticText: 'zebra', instrucoes: 'B1', itens: [grande('fraco', 'reuniao agenda quantum photon zebra')] };
  const FORTE = { id: 'g2', tipo: 'conhecimento', piso: false, descricao: 'Guia forte.', semanticText: 'agenda', instrucoes: 'B2', itens: [grande('forte', 'marcar reuniao agenda horario compromisso')] };
  const { info, t } = await turnoComInfo('nativo', [A(), FRACO, FORTE], 3, undefined, { conhecimento: { tetoSemantico: 500 } });
  assert.match(t.payload.system, /forte zzz/, 'o item de maior nota entra');
  assert.doesNotMatch(t.payload.system, /fraco zzz/);
  assert.deepEqual(info.conhecimento.itensCortados, ['g1/tool/fraco']);
});

test('o corte vira motivo no explain do turno (função: orçamento; item: teto semântico) e o refino do host não conta o neutro', async () => {
  const grande = (id, resumo) => item(id, resumo, `${id} ${'z'.repeat(400)}`);
  const GUIA = { id: 'g1', tipo: 'conhecimento', piso: false, descricao: 'Guia.', semanticText: 'agenda', instrucoes: 'B1', itens: [grande('a', TEXTO), grande('b', TEXTO), grande('c', 'agenda reuniao relatorio')] };
  const { info, t } = await turnoComInfo('nativo', [A(), B(), GUIA], 1, undefined, { conhecimento: { tetoSemantico: 500 } });
  const { funcoesCortadas, itensCortados } = info.conhecimento;
  assert.ok(funcoesCortadas.length > 0 && itensCortados.length > 0, 'pré-condição: um corte de cada tipo');
  const motivo = (ref) => info.discover.explain.find((e) => e.ring === 'tool' && e.ref === ref)?.reason;
  for (const ref of funcoesCortadas) assert.equal(motivo(ref), 'orçamento', ref);
  for (const ref of itensCortados) assert.equal(motivo(ref), 'teto semântico', ref);
  assert.equal(t.refino ?? null, null, 'só o refinador neutro da fábrica rodou: não há refino do host para mostrar');
  assert.equal(info.refino ?? null, null);
});

test('com refinador do host o refino continua aparecendo, e o neutro não entra no lugar dele', async () => {
  const { t } = await turnoComInfo('nativo', [A(), B(), G1()], 2, prefereX2);
  assert.ok(t.refino?.porAnel?.tool, 'o refinador do host aparece no refino');
});

test('ordemDoKairosSemRefinador: por provider na ordem de carga, fixos primeiro na ordem declarada, o resto na ordem recebida; só a ordem muda', () => {
  const fixas = new Set(['aaa/tool/f2', 'aaa/tool/f1']);
  const decl = new Map([['aaa/tool/f1', 0], ['aaa/tool/f2', 1]]);
  const r = ordemDoKairosSemRefinador({
    hidratadas: ['bbb/tool/y', 'aaa/tool/n1', 'aaa/tool/f2', 'ccc/tool/z', 'aaa/tool/f1', 'aaa/tool/n2'],
    providersLoad: ['aaa', 'bbb'],
    ehFixa: (ref) => fixas.has(ref),
    posicaoDeclarada: (ref) => decl.get(ref) ?? 0,
  });
  assert.deepEqual(r, ['aaa/tool/f1', 'aaa/tool/f2', 'aaa/tool/n1', 'aaa/tool/n2', 'bbb/tool/y', 'ccc/tool/z']);
});
