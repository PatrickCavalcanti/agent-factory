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

test('o item sobe a full pela resposta do Jev, como a função, sob o mesmo teto', async () => {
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
