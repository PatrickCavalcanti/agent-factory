import test from 'node:test';
import assert from 'node:assert/strict';
import { refinadorDeFuncoes, perguntaDeItem, perguntaDeFuncao } from '../src/refinadores/tool.js';
import { perguntaDeItem as perguntaDeItemPublica } from '../src/refinadores/index.js';

/**
 * Decisor do anel `tool` e o item de conhecimento (fábrica 0.4.0, plano 2.4). O Kairos trata o item como função sem
 * execução e o põe no anel `tool`; a fábrica o marca em `meta.conhecimento`. A pergunta ao Jev muda de "a função vai ser
 * chamada?" para "o texto vai ser necessário?": item não se chama, se lê.
 */

const item = (ref, position, proposedTier, meta = {}) => ({ ref, position, scores: { final: 0.5 }, proposedTier, meta });
const entrada = (items, proposal) => ({
  ring: 'tool', query: { text: 'preciso de um formulario', vectors: [] }, items, proposal,
  caps: { maxFull: 4, maxCandidates: 8, hard: { maxFull: 4, maxCandidates: 8 } }, state: { loadedProviders: [] }, ctx: {}, budgetMs: 600,
});
const clienteFake = (respostas) => ({
  chamadas: [],
  async decidir({ state, questions }) {
    this.chamadas.push({ state, questions });
    const answers = {};
    for (const k of Object.keys(questions)) answers[k] = { noul: respostas[k] ?? 0 };
    return { answers };
  },
});

test('as perguntas: função é "chamada", item é "necessário", com chaves diferentes', () => {
  const f = perguntaDeFuncao('agenda/tool/listar', 'lista eventos');
  const i = perguntaDeItem('guia/tool/data', 'campo de data');
  assert.equal(f.chave, 'fn_agenda/tool/listar');
  assert.match(f.texto, /vai ser chamada/);
  assert.equal(i.chave, 'it_guia/tool/data');
  assert.match(i.texto, /O texto guia\/tool\/data \(campo de data\) vai ser necessário neste turno\?/);
  assert.doesNotMatch(i.texto, /chamad/);
  assert.equal(perguntaDeItem('guia/tool/data').texto, 'O texto guia/tool/data vai ser necessário neste turno? Verdadeiro só se for.');
  assert.equal(perguntaDeItemPublica, perguntaDeItem, 'sai pelo índice público dos refinadores');
});

test('o refinador pergunta pelo item com a pergunta de item e pela função com a de função', async () => {
  const cliente = clienteFake({});
  const refinar = refinadorDeFuncoes({ cliente });
  await refinar(entrada(
    [
      item('agenda/tool/listar', 0, 'candidate', { description: 'lista eventos' }),
      item('guia/tool/data', 1, 'candidate', { description: 'campo de data', conhecimento: true }),
    ],
    { full: [], candidates: ['agenda/tool/listar', 'guia/tool/data'] },
  ));
  const perguntas = cliente.chamadas[0].questions;
  assert.deepEqual(Object.keys(perguntas).sort(), ['fn_agenda/tool/listar', 'it_guia/tool/data']);
  assert.match(perguntas['fn_agenda/tool/listar'].instructions, /vai ser chamada/);
  assert.match(perguntas['it_guia/tool/data'].instructions, /vai ser necessário/);
});

test('o item sobe a full pela resposta do Jev, como a função', async () => {
  const cliente = clienteFake({ 'it_guia/tool/data': 0.9, 'fn_agenda/tool/listar': 0.1 });
  const refinar = refinadorDeFuncoes({ cliente });
  const out = await refinar(entrada(
    [item('agenda/tool/listar', 0, 'candidate'), item('guia/tool/data', 1, 'candidate', { conhecimento: true })],
    { full: [], candidates: ['agenda/tool/listar', 'guia/tool/data'] },
  ));
  assert.deepEqual(out.full, ['guia/tool/data']);
  assert.ok(out.candidates.includes('agenda/tool/listar'), 'abaixo do corte mantém o proposto');
});

test('item com manual ou pinned (fixo) fica de fora da pergunta, como a função', async () => {
  const cliente = clienteFake({});
  const refinar = refinadorDeFuncoes({ cliente });
  await refinar(entrada(
    [item('guia/tool/fixo', 0, 'full', { conhecimento: true, pinned: true }), item('guia/tool/carregado', 1, 'candidate', { conhecimento: true, hasManual: true })],
    { full: [], candidates: [] },
  ));
  assert.equal(cliente.chamadas.length, 0, 'nada a perguntar: o Jev nem é chamado');
});

test('sem a marca de conhecimento nada muda: a pergunta é a de função (host sem capacidade de conhecimento)', async () => {
  const cliente = clienteFake({});
  const refinar = refinadorDeFuncoes({ cliente });
  await refinar(entrada([item('agenda/tool/listar', 0, 'candidate', { description: 'lista' })], { full: [], candidates: ['agenda/tool/listar'] }));
  assert.deepEqual(Object.keys(cliente.chamadas[0].questions), ['fn_agenda/tool/listar']);
});

test('maxFull conta só funções: o item com nota alta não toma a vaga de uma função (e não é rebaixado pelo teto)', async () => {
  const cliente = clienteFake({ 'fn_a/tool/f1': 0.8, 'fn_a/tool/f2': 0.8, 'fn_a/tool/f3': 0.8, 'it_g/tool/i1': 0.95, 'it_g/tool/i2': 0.95 });
  const refinar = refinadorDeFuncoes({ cliente, config: { maxFull: 2 } });
  const out = await refinar(entrada(
    [
      item('a/tool/f1', 0, 'full'), item('a/tool/f2', 1, 'full'), item('a/tool/f3', 2, 'candidate'),
      item('g/tool/i1', 3, 'candidate', { conhecimento: true }), item('g/tool/i2', 4, 'candidate', { conhecimento: true }),
    ],
    { full: ['a/tool/f1', 'a/tool/f2'], candidates: ['a/tool/f3', 'g/tool/i1', 'g/tool/i2'] },
  ));
  assert.deepEqual(out.full.filter((r) => r.startsWith('a/')), ['a/tool/f1', 'a/tool/f2'], 'as duas funções do teto, as do motor');
  assert.deepEqual(out.full.filter((r) => r.startsWith('g/')).sort(), ['g/tool/i1', 'g/tool/i2'], 'os itens ficam full: o teto deles é por tamanho (da fábrica)');
  assert.ok(out.candidates.includes('a/tool/f3'));
});

test('enviar conta só funções: o item vai ao Jev depois delas, mesmo com a lista cheia de funções', async () => {
  const cliente = clienteFake({});
  const refinar = refinadorDeFuncoes({ cliente, config: { enviar: 2 } });
  await refinar(entrada(
    [
      item('g/tool/i1', 0, 'candidate', { conhecimento: true }),
      item('a/tool/f1', 1, 'full'), item('a/tool/f2', 2, 'full'), item('a/tool/f3', 3, 'candidate'),
    ],
    { full: ['a/tool/f1', 'a/tool/f2'], candidates: ['a/tool/f3', 'g/tool/i1'] },
  ));
  assert.deepEqual(Object.keys(cliente.chamadas[0].questions), ['fn_a/tool/f1', 'fn_a/tool/f2', 'it_g/tool/i1'], 'duas funções (enviar) e o item, nessa ordem');
});
