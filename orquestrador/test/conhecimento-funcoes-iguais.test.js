import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, ESTADO_INICIAL, PROTOCOLOS } from './helpers-conhecimento.js';
import { refinadorDeFuncoes } from '../../decisoes/src/refinadores/tool.js';

/**
 * B (revisão 2 da Fase 2): o refinador do host (e o `refinadorDeFuncoes` do Jev) escolhiam outras funções só porque o
 * catálogo ganhou uma capacidade de conhecimento: o item ocupava posição e vaga de `maxFull`/`enviar`, e a lista chegava
 * misturada. Critério de aceite: três capacidades de função com notas próximas e uma de conhecimento; 3 protocolos; L de 1 a 6;
 * o conjunto e a ordem das funções hidratadas são os mesmos com e sem a capacidade de conhecimento, para cada refinador:
 * nenhum, neutro, que promove candidata, posicional ("os dois primeiros") e o do Jev com `maxFull` 2 e 4. 3 × 6 × 5 = 90 casos.
 */

const tool = (name, description) => ({ name, description, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), fixa: false });
const item = (id, resumo, texto) => ({ id, titulo: id, resumo, texto });
const A = () => ({ id: 'aaa', piso: false, descricao: 'Coisas A.', semanticText: 'agenda reuniao', tools: [tool('x1', 'marcar reuniao agenda'), tool('x2', 'reuniao agenda horario'), tool('x3', 'agenda horario compromisso')] });
const B = () => ({ id: 'bbb', piso: false, descricao: 'Coisas B.', semanticText: 'agenda horario', tools: [tool('y1', 'agenda reuniao horario'), tool('y2', 'compromisso agenda reuniao'), tool('y3', 'horario compromisso')] });
const C = () => ({ id: 'ccc', piso: false, descricao: 'Coisas C.', semanticText: 'reuniao compromisso', tools: [tool('z1', 'reuniao marcar compromisso'), tool('z2', 'compromisso reuniao agenda'), tool('z3', 'agenda marcar')] });
const G1 = () => ({ id: 'g1', tipo: 'conhecimento', piso: false, descricao: 'Guia 1.', semanticText: 'agenda reuniao compromisso', instrucoes: 'BASE1', itens: [item('i1', 'reuniao agenda horario marcar', 'T1'), item('i2', 'compromisso reuniao agenda', 'T2'), item('i3', 'marcar compromisso horario', 'T3')] });
const TEXTO = 'marcar reuniao agenda horario compromisso';
const ehDoGuia = (ref) => ref.startsWith('g1/');

const jevFalso = (notaPorChave) => ({
  async decidir({ questions }) {
    const answers = {};
    for (const k of Object.keys(questions)) answers[k] = { noul: notaPorChave(k) };
    return { answers };
  },
});
const REFINADORES = {
  'sem refinador do host': undefined,
  'refinador neutro': () => ({ tool: (i) => ({ full: [...i.proposal.full], candidates: [...i.proposal.candidates] }) }),
  'promove a 1a candidata na frente': () => ({ tool: (i) => ({ full: [...i.proposal.candidates.filter((r) => !ehDoGuia(r)).slice(0, 1), ...i.proposal.full], candidates: [] }) }),
  'promove todas as candidatas': () => ({ tool: (i) => ({ full: [...i.proposal.full, ...i.proposal.candidates], candidates: [] }) }),
  'promove a candidata do fim': () => ({ tool: (i) => { const c = i.proposal.candidates.filter((r) => !ehDoGuia(r)); return { full: [c[c.length - 1], ...i.proposal.full].filter(Boolean), candidates: [] }; } }),
  'posicional (os dois primeiros)': () => ({ tool: (i) => ({ full: [...i.items].sort((a, b) => a.position - b.position).slice(0, 2).map((it) => it.ref), candidates: [] }) }),
  'Jev maxFull 2, tudo 0.9': () => ({ tool: refinadorDeFuncoes({ cliente: jevFalso(() => 0.9), config: { maxFull: 2 } }) }),
  'Jev maxFull 4, funcao .8 e item .95': () => ({ tool: refinadorDeFuncoes({ cliente: jevFalso((k) => (k.startsWith('it_') ? 0.95 : 0.8)), config: { maxFull: 4 } }) }),
};

async function funcoesHidratadas(protocolo, capacidades, limiteDeTools, refinadores) {
  const infos = [];
  const { o } = montarConhecimento({ protocolo, capacidades, extra: { limiteDeTools, aoMontar: (i) => infos.push(i), ...(refinadores ? { refinadores } : {}) } });
  await o.executarTurno({ texto: TEXTO, estado: { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: capacidades.map((c) => c.id) } }, ctx: {} });
  await o.fechar();
  return infos[0].discover.tools.hydrate.filter((r) => /^(aaa|bbb|ccc)\//.test(r));
}

for (const protocolo of PROTOCOLOS) {
  for (const [rotulo, criar] of Object.entries(REFINADORES)) {
    test(`${protocolo}, ${rotulo}: as funções hidratadas são as do mesmo host sem conhecimento, para L de 1 a 6`, async () => {
      for (const L of [1, 2, 3, 4, 5, 6]) {
        const sem = await funcoesHidratadas(protocolo, [A(), B(), C()], L, criar?.());
        const com = await funcoesHidratadas(protocolo, [A(), B(), C(), G1()], L, criar?.());
        assert.deepEqual(com, sem, `L=${L}`);
        assert.ok(sem.length > 0, `L=${L}: o caso hidrata alguma função (controle)`);
      }
    });
  }
}

test('o refinador do host vê as funções primeiro, com as posições e os tetos de um catálogo sem conhecimento; o item vem depois', async () => {
  const visto = [];
  const refinadores = { tool: (i) => { visto.push(i); return { full: [...i.proposal.full], candidates: [...i.proposal.candidates] }; } };
  const rodar = async (capacidades) => {
    visto.length = 0;
    await funcoesHidratadas('nativo', capacidades, 2, refinadores);
    return visto[0];
  };
  const sem = await rodar([A(), B(), C()]);
  const com = await rodar([A(), B(), C(), G1()]);
  const soFuncoes = (lista) => lista.filter((it) => !ehDoGuia(it.ref));
  assert.deepEqual(soFuncoes(com.items).map((it) => [it.ref, it.position, it.proposedTier]), sem.items.map((it) => [it.ref, it.position, it.proposedTier]), 'funções: mesma ordem, mesmas posições, mesmo tier');
  const nFuncoes = sem.items.length;
  assert.deepEqual(com.items.slice(0, nFuncoes).map((it) => it.ref), sem.items.map((it) => it.ref), 'as funções vêm antes de qualquer item');
  assert.ok(com.items.slice(nFuncoes).every((it) => ehDoGuia(it.ref)), 'depois das funções vêm só os itens');
  assert.deepEqual(com.items.slice(nFuncoes).map((it) => it.position), com.items.slice(nFuncoes).map((_, k) => nFuncoes + k), 'o item continua a numeração');
  assert.deepEqual(com.caps, sem.caps, 'caps sem a parte que o item acrescentou ao anel');
  assert.deepEqual(com.proposal.full.filter((r) => !ehDoGuia(r)), sem.proposal.full, 'funções propostas como full');
  assert.deepEqual(com.proposal.candidates.filter((r) => !ehDoGuia(r)), sem.proposal.candidates, 'funções candidatas');
});
