import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import * as declaracao from '../src/conhecimento/declaracao.js';
import { nomeExposto } from '../src/capacidades.js';
import { montarConhecimento, ESTADO_INICIAL, TEXTO_DO_TURNO } from './helpers-conhecimento.js';

const { validarConhecimento } = declaracao;

/**
 * M1 (R17): o id de uma capacidade de conhecimento não pode ser igual ao nome exposto de uma função (ou de um item):
 * `load_capability` com esse nome é ambíguo e o id da capacidade sequestra o pedido da função.
 * M3 (R13 estendida): título, exemplos, requires e semanticText do item com forma válida, e o nome exposto
 * (`<capacidade>__<item>`) dentro do limite de 64 caracteres do Kairos.
 */

const item = (id, extra = {}) => ({ id, resumo: `Resumo de ${id}.`, texto: `Texto de ${id}.`, ...extra });
const guia = (extra = {}) => ({
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padrões.', semanticText: 'cadastro', instrucoes: 'BASE',
  itens: [item('a')], ...extra,
});
const acao = (id, nomesDeTool, extra = {}) => ({
  id, descricao: `Capacidade ${id}.`, semanticText: 'x', piso: false,
  tools: nomesDeTool.map((name) => ({ name, description: 'Faz.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => null })),
  ...extra,
});

// ── M3 ────────────────────────────────────────────────────────────────────────────────────────────

test('R13: título vazio, não texto ou com quebra de linha', () => {
  for (const titulo of ['', '   ', 5, 'duas\nlinhas', 'duas\rlinhas']) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { titulo })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(titulo));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /titulo/);
  }
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { titulo: 'FormDateInput' })] })]), []);
});

test('R13: exemplos que não é lista de textos não vazios', () => {
  for (const exemplos of ['uma frase', [1], [''], ['ok', '  '], {}]) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { exemplos })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(exemplos));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /exemplos/);
  }
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { exemplos: ['como faço um campo de data'] })] })]), []);
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { exemplos: [] })] })]), []);
});

test('R13: requires que não é lista de textos', () => {
  for (const requires of ['admin', [1], [''], {}]) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { requires })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(requires));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /requires/);
  }
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { requires: ['admin'] })] })]), []);
});

test('R13: semanticText do item que não é texto não vazio', () => {
  for (const semanticText of ['', '  ', 5, []]) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { semanticText })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(semanticText));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /semanticText/);
  }
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { semanticText: 'cadastro de data' })] })]), []);
});

test('R13: o nome exposto (<capacidade>__<item>) passa de 64 caracteres — o limite do Kairos', () => {
  const idCapacidade = 'guia-de-padroes-de-tela-de-cadastro';
  const idLongo = 'a'.repeat(64 - idCapacidade.length - 2 + 1);
  assert.equal(`${idCapacidade}__${idLongo}`.length, 65);
  const msgs = validarConhecimento([guia({ id: idCapacidade, itens: [item(idLongo)] })]);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /R13/);
  assert.match(msgs[0], /64/);
  assert.match(msgs[0], new RegExp(idCapacidade));
  const cabe = 'a'.repeat(64 - idCapacidade.length - 2);
  assert.equal(`${idCapacidade}__${cabe}`.length, 64);
  assert.deepEqual(validarConhecimento([guia({ id: idCapacidade, itens: [item(cabe)] })]), []);
});

test('R13: várias falhas do mesmo item saem todas, uma mensagem cada', () => {
  const msgs = validarConhecimento([guia({ itens: [item('a', { titulo: 'a\nb', exemplos: 'x', requires: 'y', semanticText: '' })] })]);
  assert.equal(msgs.length, 4, msgs.join('\n'));
});

test('fábrica: item com título de duas linhas recusa a montagem (R13)', async () => {
  const { o } = montarConhecimento({ capacidades: [guia({ itens: [item('a', { titulo: 'duas\nlinhas' })] })] });
  await assert.rejects(o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} }), /R13.*titulo/s);
  await o.fechar();
});

// ── M1 / R17 ──────────────────────────────────────────────────────────────────────────────────────

const validarNomes = (caps) => declaracao.validarNomesDeConhecimento(caps, nomeExposto);

test('R17: o id da capacidade de conhecimento igual ao nome exposto de uma função', () => {
  const msgs = validarNomes([guia(), acao('outra', ['guia'], { prefixarTools: false })]);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /R17/);
  assert.match(msgs[0], /guia/);
  assert.match(msgs[0], /outra/);
});

test('R17: função prefixada não colide (o nome exposto é <capacidade>__<função>)', () => {
  assert.deepEqual(validarNomes([guia(), acao('outra', ['guia'])]), []);
  assert.deepEqual(validarNomes([guia(), acao('outra', ['x'], { prefixarTools: false })]), []);
});

test('R17: item de capacidade sem prefixo cujo nome é igual ao id de outra capacidade de conhecimento, ou a uma função', () => {
  const semPrefixo = guia({ id: 'dono', prefixarTools: false, itens: [item('guia'), item('fazer')] });
  const msgs = validarNomes([guia(), semPrefixo, acao('outra', ['fazer'], { prefixarTools: false })]);
  assert.equal(msgs.length, 2, msgs.join('\n'));
  assert.ok(msgs.every((m) => /R17/.test(m)));
  assert.ok(msgs.some((m) => /dono/.test(m) && /guia/.test(m)));
  assert.ok(msgs.some((m) => /fazer/.test(m) && /outra/.test(m)));
});

test('R17: catálogo só de ação (ou sem colisão) não diz nada', () => {
  assert.deepEqual(validarNomes([acao('a', ['x'], { prefixarTools: false }), acao('b', ['x'], { prefixarTools: false })]), []);
  assert.deepEqual(validarNomes([guia()]), []);
});

test('fábrica: a colisão recusa a montagem com R17 junto das demais recusas de conhecimento', async () => {
  const { o } = montarConhecimento({ capacidades: [guia(), acao('outra', ['guia'], { prefixarTools: false })] });
  await assert.rejects(o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} }), /R17/);
  await o.fechar();
});
