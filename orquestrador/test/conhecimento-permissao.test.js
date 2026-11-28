import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarConhecimento, doisTurnos, PROTOCOLOS, ESTADO_INICIAL, TEXTO_DO_TURNO } from './helpers-conhecimento.js';

/**
 * B1 (revisão da Fase 1): `load_capability` com o ID de uma capacidade de conhecimento lia `cap.itens` direto, sem
 * `config.can(requires, ctx)`. O texto de item (e da capacidade) cujo `requires` o host nega chegava ao modelo.
 * O gate vale em todo caminho que devolve texto de conhecimento: o id, o item pelo nome, a lista dos pedíveis e o
 * fecho do turno (promoção dos fixos).
 */

const can = (requires) => !requires || !requires.includes('admin');

const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes de tela.', semanticText: 'cadastro formulario',
  instrucoes: 'TEXTO-BASE-PUBLICO',
  itens: [
    { id: 'fixo_negado', titulo: 'FixoNegado', resumo: 'resumo-fixo-negado', texto: 'SEGREDO-FIXO', fixo: true, requires: ['admin'] },
    { id: 'fixo_livre', titulo: 'FixoLivre', resumo: 'resumo-fixo-livre', texto: 'PUBLICO-FIXO', fixo: true },
    { id: 'pedivel_negado', titulo: 'PedivelNegado', resumo: 'resumo-pedivel-negado', texto: 'SEGREDO-PEDIVEL', requires: ['admin'] },
    { id: 'pedivel_livre', titulo: 'PedivelLivre', resumo: 'resumo-pedivel-livre', texto: 'PUBLICO-PEDIVEL' },
  ],
};
const GUIA_NEGADO = {
  id: 'guia-fechado', tipo: 'conhecimento', piso: false, requires: ['admin'], descricao: 'Padroes do admin.',
  semanticText: 'cadastro formulario', instrucoes: 'SEGREDO-BASE-FECHADA',
  itens: [
    { id: 'fx', resumo: 'fixo da fechada', texto: 'SEGREDO-FX', fixo: true },
    { id: 'pd', resumo: 'pedivel da fechada', texto: 'SEGREDO-PD' },
  ],
};
const SEGREDOS = /SEGREDO/;

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: pedir o id de capacidade negada não traz texto-base nem item, e diz que não está disponível`, async () => {
    const { o, visto } = montarConhecimento({
      protocolo, capacidades: [GUIA, GUIA_NEGADO], extra: { can },
      roteiro: [[{ tool: 'load_capability', args: { refs: ['guia-fechado'] } }]],
    });
    const { t2 } = await doisTurnos(o);
    await o.fechar();
    assert.doesNotMatch(visto.depois, SEGREDOS, visto.depois);
    assert.match(visto.depois, /guia-fechado[^\n]*(permiss|dispon)/i, 'o modelo recebe uma resposta, não um vazio');
    assert.doesNotMatch(t2.payload.system, SEGREDOS, 'o fecho do turno não promove o que o host nega');
  });

  test(`${protocolo}: pedir o id de capacidade liberada filtra o item negado (fixo e pedível) do texto e da lista`, async () => {
    const { o, visto } = montarConhecimento({
      protocolo, capacidades: [GUIA], extra: { can },
      roteiro: [[{ tool: 'load_capability', args: { refs: ['guia'] } }]],
    });
    const { t2 } = await doisTurnos(o);
    await o.fechar();
    assert.match(visto.depois, /TEXTO-BASE-PUBLICO/);
    assert.match(visto.depois, /PUBLICO-FIXO/);
    assert.match(visto.depois, /guia__pedivel_livre/);
    assert.doesNotMatch(visto.depois, SEGREDOS, visto.depois);
    assert.doesNotMatch(visto.depois, /fixo_negado|pedivel_negado|resumo-fixo-negado|resumo-pedivel-negado/, 'nem o nome do que o host nega');
    assert.doesNotMatch(t2.payload.system, SEGREDOS, t2.payload.system);
    assert.match(t2.payload.system, /PUBLICO-FIXO/, 'o permitido continua indo para o system');
  });

  test(`${protocolo}: pedir item pelo nome de capacidade negada não devolve o item nem o texto-base`, async () => {
    const { o, visto } = montarConhecimento({
      protocolo, capacidades: [GUIA, GUIA_NEGADO], extra: { can },
      roteiro: [[{ tool: 'load_capability', args: { refs: ['guia-fechado__pd'] } }]],
    });
    const { t2 } = await doisTurnos(o);
    await o.fechar();
    assert.doesNotMatch(visto.depois, SEGREDOS, visto.depois);
    assert.doesNotMatch(t2.payload.system, SEGREDOS, t2.payload.system);
  });

  test(`${protocolo}: pedir item negado de capacidade liberada não devolve o texto`, async () => {
    const { o, visto } = montarConhecimento({
      protocolo, capacidades: [GUIA], extra: { can },
      roteiro: [[{ tool: 'load_capability', args: { refs: ['guia__pedivel_negado', 'guia__pedivel_livre'] } }]],
    });
    const { t2 } = await doisTurnos(o);
    await o.fechar();
    assert.match(visto.depois, /PUBLICO-PEDIVEL/, 'o item liberado do mesmo pedido chega');
    assert.doesNotMatch(visto.depois, SEGREDOS, visto.depois);
    assert.doesNotMatch(t2.payload.system, SEGREDOS, t2.payload.system);
  });
}

test('item pela key crua ou pela ref interna, de capacidade negada, também não vaza', async () => {
  for (const ref of ['pd', 'guia-fechado/tool/pd']) {
    const { o, visto } = montarConhecimento({
      capacidades: [GUIA, GUIA_NEGADO], extra: { can },
      roteiro: [[{ tool: 'load_capability', args: { refs: [ref] } }]],
    });
    await doisTurnos(o);
    await o.fechar();
    assert.doesNotMatch(visto.depois, SEGREDOS, `${ref}: ${visto.depois}`);
  }
});

test('sem `can` (padrão), nada muda: o que o host não restringe chega inteiro', async () => {
  const { o, visto } = montarConhecimento({
    capacidades: [GUIA, GUIA_NEGADO],
    roteiro: [[{ tool: 'load_capability', args: { refs: ['guia-fechado'] } }]],
  });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /SEGREDO-BASE-FECHADA/);
  assert.match(visto.depois, /SEGREDO-FX/);
});

test('o `can` recebe o contexto do turno do host', async () => {
  const vistos = [];
  const { o } = montarConhecimento({
    capacidades: [GUIA_NEGADO],
    extra: { can: (requires, ctx) => { vistos.push(ctx?.usuario); return !requires; } },
    roteiro: [[{ tool: 'load_capability', args: { refs: ['guia-fechado'] } }]],
  });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: { usuario: 'ana' } });
  await o.fechar();
  assert.ok(vistos.includes('ana'), JSON.stringify(vistos));
});
