import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, ESTADO_INICIAL, PROTOCOLOS } from './helpers-conhecimento.js';

/**
 * C (revisão 2 da Fase 2): o `refino` do host registrava como "mudança do refinador" o rebaixamento que a PRÓPRIA FÁBRICA fez
 * (as funções além de `limiteDeTools` voltam a candidatas antes de o refinador do host ver a lista). Com conhecimento no
 * catálogo o Kairos propõe mais funções como `full` (orçamento somado), e o `explain` as mostrava propostas como `full` e
 * finais como `candidate`: `refino.porAnel.tool.mudancas` trazia mudanças que o refinador não fez. O `explain` e o `refino`
 * dizem o que dizem sem conhecimento: o que o refinador do host mudou, e só isso.
 */

const tool = (name, description) => ({ name, description, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), fixa: false });
const item = (id, resumo, texto) => ({ id, titulo: id, resumo, texto });
const A = () => ({ id: 'aaa', piso: false, descricao: 'Coisas A.', semanticText: 'agenda reuniao', tools: [tool('x1', 'marcar reuniao agenda'), tool('x2', 'reuniao agenda horario'), tool('x3', 'agenda compromisso')] });
const G1 = () => ({ id: 'g1', tipo: 'conhecimento', piso: false, descricao: 'Guia.', semanticText: 'agenda reuniao', instrucoes: 'B', itens: [item('i1', 'reuniao agenda horario marcar', 'T'.repeat(50)), item('i2', 'agenda reuniao compromisso', 'U'.repeat(50))] });
const TEXTO = 'marcar reuniao agenda horario compromisso';
const ehFuncao = (ref) => ref.startsWith('aaa/');

const REFINADORES = {
  'identidade': { tool: (i) => ({ full: [...i.proposal.full], candidates: [...i.proposal.candidates] }) },
  'promove a 1a candidata': {
    tool: (i) => {
      const promovida = i.proposal.candidates.filter(ehFuncao).slice(0, 1);
      return { full: [...promovida, ...i.proposal.full], candidates: i.proposal.candidates.filter((r) => !promovida.includes(r)) };
    },
  },
  'rebaixa a 1a funcao proposta': { tool: (i) => ({ full: i.proposal.full.filter((r) => r !== i.proposal.full.find(ehFuncao)), candidates: i.proposal.candidates }) },
};

async function turno(protocolo, capacidades, limiteDeTools, refinadores) {
  const infos = [];
  const { o } = montarConhecimento({ protocolo, capacidades, extra: { limiteDeTools, aoMontar: (i) => infos.push(i), refinadores } });
  const r = await o.executarTurno({ texto: TEXTO, estado: { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: capacidades.map((c) => c.id) } }, ctx: {} });
  await o.fechar();
  return { info: infos[0], retorno: r };
}
const mudancasDasFuncoes = (refino) => (refino?.porAnel?.tool?.mudancas ?? []).filter((m) => ehFuncao(m.ref));

for (const protocolo of PROTOCOLOS) {
  for (const [rotulo, refinadores] of Object.entries(REFINADORES)) {
    test(`${protocolo}, refinador do host que ${rotulo}: as mudanças de função no refino são as de um catálogo sem conhecimento`, async () => {
      for (const L of [1, 2, 3]) {
        const sem = await turno(protocolo, [A()], L, refinadores);
        const com = await turno(protocolo, [A(), G1()], L, refinadores);
        assert.deepEqual(mudancasDasFuncoes(com.info.refino), mudancasDasFuncoes(sem.info.refino), `L=${L}: refino do aoMontar`);
        assert.deepEqual(mudancasDasFuncoes(com.retorno.refino), mudancasDasFuncoes(sem.retorno.refino), `L=${L}: refino do retorno`);
        // O item não ganha mudança que o refinador não fez.
        const doItem = (com.info.refino?.porAnel?.tool?.mudancas ?? []).filter((m) => !ehFuncao(m.ref));
        assert.deepEqual(doItem, [], `L=${L}: nenhum item mudou de tier`);
      }
    });

    test(`${protocolo}, refinador do host que ${rotulo}: o explain das funções traz proposedTier e tier de um catálogo sem conhecimento`, async () => {
      for (const L of [1, 2, 3]) {
        const sem = await turno(protocolo, [A()], L, refinadores);
        const com = await turno(protocolo, [A(), G1()], L, refinadores);
        const dasFuncoes = (info) => info.discover.explain.filter((e) => e.ring === 'tool' && ehFuncao(e.ref)).map((e) => [e.ref, e.proposedTier, e.tier]);
        assert.deepEqual(dasFuncoes(com.info), dasFuncoes(sem.info), `L=${L}`);
      }
    });
  }
}
