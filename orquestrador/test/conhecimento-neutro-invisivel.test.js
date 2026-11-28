import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, ESTADO_INICIAL, PROTOCOLOS } from './helpers-conhecimento.js';

/**
 * D (revisão 2 da Fase 2): o refinador de `tool` NEUTRO é da fábrica (ela o registra quando há item de conhecimento não fixo e o
 * host não declarou refinador de `tool`). O host que não tem refinador não o vê: `eventosDoKairos` (no `aoMontar` e no retorno)
 * não traz o `refiner.applied`/`refiner.fallback` dele e o `refino` segue nulo. O host que TEM refinador continua vendo os
 * eventos do dele.
 *
 * O que o neutro ainda deixa à mostra, por desenho, é informação a mais e não mudança de escolha: o `explain` do anel `tool`
 * ganha `scores`/`tier`/`proposedTier` e entradas das candidatas (o Kairos só estampa nota no ramo "com refinador", e é dela que
 * a fábrica corta na ordem da relevância), e o caso de treino (`aoRegistrarCaso`) herda essas notas. Fica documentado no
 * CHANGELOG e na MIGRACAO; filtrá-lo desfaria o cartão sugerido, que lê o mesmo `explain`.
 */

const tool = (name, description) => ({ name, description, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), fixa: false });
const item = (id, resumo, texto) => ({ id, titulo: id, resumo, texto });
const A = () => ({ id: 'aaa', piso: false, descricao: 'Coisas A.', semanticText: 'agenda reuniao', tools: [tool('x1', 'marcar reuniao agenda'), tool('x2', 'reuniao agenda horario')] });
const B = () => ({ id: 'bbb', piso: false, descricao: 'Coisas B.', semanticText: 'relatorio pdf', tools: [tool('y1', 'emitir relatorio pdf')] });
const G1 = () => ({ id: 'g1', tipo: 'conhecimento', piso: false, descricao: 'Guia 1.', semanticText: 'agenda reuniao', instrucoes: 'BASE1', itens: [item('i1', 'reuniao agenda horario', 'T1')] });
const TEXTO = 'marcar reuniao agenda horario compromisso';
const rotulos = (eventos) => (eventos ?? []).map((e) => `${e.type}:${e.ring ?? ''}`);

async function rodar(protocolo, capacidades, refinadores) {
  const infos = [];
  const { o } = montarConhecimento({ protocolo, capacidades, extra: { limiteDeTools: 2, aoMontar: (i) => infos.push(i), ...(refinadores ? { refinadores } : {}) } });
  const r = await o.executarTurno({ texto: TEXTO, estado: { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: ['aaa', 'bbb'] } }, ctx: {} });
  await o.fechar();
  return { info: infos[0], retorno: r };
}

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: o host sem refinador de tool não vê o refiner.* do neutro (aoMontar, retorno, tempos e refino)`, async () => {
    const sem = await rodar(protocolo, [A(), B()]);
    const com = await rodar(protocolo, [A(), B(), G1()]);
    assert.deepEqual(rotulos(com.info.eventosDoKairos), rotulos(sem.info.eventosDoKairos), 'eventosDoKairos do aoMontar');
    assert.deepEqual(rotulos(com.retorno.eventosDoKairos), rotulos(sem.retorno.eventosDoKairos), 'eventosDoKairos do retorno');
    assert.equal(com.info.tempos?.discoverInicial?.refinadores, sem.info.tempos?.discoverInicial?.refinadores, 'tempo dos refinadores');
    assert.equal(com.info.refino ?? null, sem.info.refino ?? null, 'refino');
  });

  test(`${protocolo}: o host COM refinador de tool continua vendo o refiner.applied dele`, async () => {
    const refinadores = { tool: (i) => ({ full: [...i.proposal.full], candidates: [...i.proposal.candidates] }) };
    const sem = await rodar(protocolo, [A(), B()], refinadores);
    const com = await rodar(protocolo, [A(), B(), G1()], refinadores);
    assert.ok(rotulos(sem.info.eventosDoKairos).includes('refiner.applied:tool'), 'controle: sem conhecimento o evento existe');
    assert.deepEqual(rotulos(com.info.eventosDoKairos), rotulos(sem.info.eventosDoKairos));
  });
}
