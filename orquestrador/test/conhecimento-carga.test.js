import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { normalizarRefDeCarga, validarRefsDeCarga, resolverCarga } from '../src/conhecimento/carga.js';
import { validarCargaPorChave } from '../src/carga-por-chave.js';
import { montarConhecimento, ESTADO_INICIAL, TEXTO_DO_TURNO, vezes } from './helpers-conhecimento.js';

/**
 * Carga de conhecimento por chave e por fato, direto no system (plano 2.1, spec §3.2, K11, DA2).
 *
 * O achado que isto fecha: com a cauda ligada, o que a chave carregava ia para `<manuais_do_turno>` (fora do prefixo
 * de cache), porque `separarCauda` só considerava "no system" o que estava carregado no FIM do turno anterior. A chave e o
 * fato são fato, não palpite: o que eles trazem entra no system no próprio turno.
 */

const GUIA = {
  id: 'guia-cadastro', tipo: 'conhecimento', piso: false, descricao: 'Padroes de tela de cadastro.',
  semanticText: 'cadastro formulario campo de data pesquisa de registros', instrucoes: 'TEXTO-BASE-DO-GUIA',
  itens: [
    { id: 'ok_form_container', titulo: 'OkFormContainer', resumo: 'container do formulario', texto: 'DOC-OK-FORM', fixo: true },
    { id: 'form_date_input', titulo: 'FormDateInput', resumo: 'campo de data', texto: 'DOC-FORM-DATE' },
    { id: 'pesquisa', titulo: 'Pesquisa', resumo: 'lupa com busca', texto: async () => 'DOC-PESQUISA' },
  ],
};
const AGENDA = {
  id: 'agenda', descricao: 'Consulta a agenda.', piso: false, semanticText: 'agenda reuniao compromisso horario marcar',
  instrucoes: 'INSTR-DA-AGENDA',
  tools: [
    { name: 'listar', description: 'Lista eventos.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ eventos: [] }), fixa: true },
    { name: 'criar', description: 'Cria evento.', schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: true }) },
  ],
};
const CATALOGO = {
  idsDeAcao: new Set(['agenda']),
  conhecimento: new Map([['guia-cadastro', new Set(['ok_form_container', 'form_date_input', 'pesquisa'])]]),
};
const SEM_RELACAO = 'qualquer coisa que nao fala de nada disso';

// ── funções puras ────────────────────────────────────────────────────────────────────────────────

test('normalizarRefDeCarga: capacidade, item e o que não é referência', () => {
  assert.deepEqual(normalizarRefDeCarga('guia'), { capId: 'guia', itemId: null });
  assert.deepEqual(normalizarRefDeCarga('guia/item_a'), { capId: 'guia', itemId: 'item_a' });
  for (const ruim of ['', '/a', 'a/', 'a/b/c', 5, null, undefined, {}]) assert.equal(normalizarRefDeCarga(ruim), null, String(ruim));
});

test('R14: item que não existe, item em capacidade de ação, capacidade desconhecida e referência mal escrita', () => {
  const erros = validarRefsDeCarga(
    ['guia-cadastro', 'guia-cadastro/form_date_input', 'guia-cadastro/nao_existe', 'agenda/listar', 'fantasma', 'fantasma/x', 'a/b/c'],
    CATALOGO, 'cargaPorChave: chave "cadastro"',
  );
  assert.equal(erros.length, 5, erros.join('\n'));
  assert.match(erros[0], /R14: .*"cadastro".*item "nao_existe".*"guia-cadastro"/);
  assert.match(erros[1], /R14: .*"agenda\/listar".*capacidade de ação/);
  assert.match(erros[2], /capacidade desconhecida "fantasma"/);
  assert.match(erros[3], /capacidade desconhecida "fantasma"/);
  assert.match(erros[4], /R14: .*"a\/b\/c"/);
  assert.deepEqual(validarRefsDeCarga(['agenda', 'guia-cadastro', 'guia-cadastro/pesquisa'], CATALOGO, 'x'), []);
});

test('validarCargaPorChave: aceita item de conhecimento e recusa o que a R14 recusa; sem o mapa de itens, item não existe', () => {
  const ids = new Set(['agenda', 'guia-cadastro']);
  const itens = new Map([['guia-cadastro', new Set(['form_date_input'])]]);
  const catalogo = ['cadastro'];
  assert.deepEqual(validarCargaPorChave({ cadastro: ['guia-cadastro/form_date_input', 'agenda'] }, catalogo, ids, true, itens), []);
  const erros = validarCargaPorChave({ cadastro: ['guia-cadastro/nao_existe', 'agenda/listar'] }, catalogo, ids, true, itens);
  assert.equal(erros.length, 2);
  assert.match(erros[0], /R14/);
  assert.match(erros[1], /R14.*capacidade de ação/);
  assert.equal(validarCargaPorChave({ cadastro: ['guia-cadastro/form_date_input'] }, catalogo, ids, true).length, 1, 'sem itens declarados');
});

test('resolverCarga: união de chave e fato; o item traz a capacidade; ordem do mapa e depois a do fato', () => {
  const r = resolverCarga({
    mapa: { cadastro: ['guia-cadastro/form_date_input'], agenda: ['agenda'], outra: ['guia-cadastro/pesquisa'] },
    chavesDoTurno: ['agenda', 'cadastro'],
    fatos: ['guia-cadastro/pesquisa', 'guia-cadastro/form_date_input'],
    catalogo: CATALOGO,
  });
  assert.deepEqual(r.capacidades, ['guia-cadastro', 'agenda']);
  assert.deepEqual(r.refsDeItem, ['guia-cadastro/tool/form_date_input', 'guia-cadastro/tool/pesquisa']);
  assert.deepEqual(r.porChave, { cadastro: ['guia-cadastro/form_date_input'], agenda: ['agenda'] });
  assert.deepEqual(r.porFato, ['guia-cadastro/pesquisa', 'guia-cadastro/form_date_input']);
  assert.deepEqual(r.erros, []);
});

test('resolverCarga: fato desconhecido vira erro e o resto segue; o que o host nega não entra em lugar nenhum', () => {
  const r = resolverCarga({
    mapa: { cadastro: ['guia-cadastro/form_date_input', 'guia-cadastro/pesquisa'] }, chavesDoTurno: ['cadastro'],
    fatos: ['guia-cadastro/nao_existe', 'fantasma', 5, 'guia-cadastro/ok_form_container'],
    catalogo: CATALOGO,
    pode: (capId, itemId) => itemId !== 'pesquisa',
  });
  assert.deepEqual(r.refsDeItem, ['guia-cadastro/tool/form_date_input', 'guia-cadastro/tool/ok_form_container']);
  assert.deepEqual(r.porChave, { cadastro: ['guia-cadastro/form_date_input'] });
  assert.deepEqual(r.porFato, ['guia-cadastro/ok_form_container']);
  assert.deepEqual(r.erros.map((e) => e.ref), ['guia-cadastro/nao_existe', 'fantasma', 5]);
  const semCapacidade = resolverCarga({ mapa: { c: ['guia-cadastro'] }, chavesDoTurno: ['c'], catalogo: CATALOGO, pode: () => false });
  assert.deepEqual(semCapacidade, { capacidades: [], refsDeItem: [], porChave: { c: [] }, porFato: [], erros: [] });
});

test('resolverCarga: sem mapa, sem chave do turno e sem fato não carrega nada', () => {
  assert.deepEqual(resolverCarga({ catalogo: CATALOGO }), { capacidades: [], refsDeItem: [], porChave: {}, porFato: [], erros: [] });
  assert.deepEqual(resolverCarga({ mapa: { a: ['agenda'] }, chavesDoTurno: ['b'], catalogo: CATALOGO }).capacidades, []);
});

// ── na fábrica ───────────────────────────────────────────────────────────────────────────────────

const CAUDA = { despejo: { cauda: true } };
const comChave = (extra = {}) => ({
  catalogoDeChaves: ['cadastro', 'agenda'],
  chaves: (ctx) => ctx.chaves ?? ['cadastro'],
  cargaPorChave: { cadastro: ['guia-cadastro/form_date_input'], agenda: ['agenda'] },
  ...CAUDA,
  ...extra,
});

async function umTurno(extra, { ctx = {}, texto = SEM_RELACAO, capacidades = [AGENDA, GUIA] } = {}) {
  const infos = [];
  const { o } = montarConhecimento({ capacidades, extra: { ...extra, aoMontar: (i) => infos.push(i) } });
  const t = await o.executarTurno({ texto, estado: ESTADO_INICIAL, ctx });
  await o.fechar();
  return { t, infos, o };
}

test('R14 na montagem: a chave aponta item que não existe, ou item de capacidade de ação', async () => {
  await assert.rejects(
    () => umTurno({ catalogoDeChaves: ['cadastro'], chaves: () => ['cadastro'], cargaPorChave: { cadastro: ['guia-cadastro/nao_existe'] } }),
    /cargaPorChave inválida: .*R14.*"nao_existe"/,
  );
  await assert.rejects(
    () => umTurno({ catalogoDeChaves: ['cadastro'], chaves: () => ['cadastro'], cargaPorChave: { cadastro: ['agenda/listar'] } }),
    /cargaPorChave inválida: .*R14.*capacidade de ação/,
  );
});

test('a chave que aponta um item o põe no system NO MESMO turno, com a cauda ligada — e não na cauda', async () => {
  const { t, infos } = await umTurno(comChave());
  const s = t.payload.system;
  assert.match(s, /TEXTO-BASE-DO-GUIA/, 'o texto-base da capacidade do item');
  assert.match(s, /DOC-OK-FORM/, 'o item fixo da capacidade');
  assert.match(s, /DOC-FORM-DATE/, 'o item que a chave apontou');
  assert.doesNotMatch(s, /DOC-PESQUISA/, 'o item que ninguém trouxe fica de fora');
  const mensagem = t.payload.mensagemDoTurno ?? '';
  assert.doesNotMatch(mensagem, /DOC-FORM-DATE|TEXTO-BASE-DO-GUIA/, `nada disso na cauda: ${mensagem}`);
  // O que a SEMÂNTICA trouxe (aqui, a "pesquisa", por palavra solta do texto) continua sendo palpite: cauda.
  assert.deepEqual(t.cargaPorChave, { cadastro: ['guia-cadastro/form_date_input'] });
  assert.deepEqual(infos[0].cargaPorChave, { cadastro: ['guia-cadastro/form_date_input'] });
});

test('sem a cauda o item da chave também chega ao system (nada muda para quem não usa a cauda)', async () => {
  const { t } = await umTurno(comChave({ despejo: undefined }));
  assert.match(t.payload.system, /DOC-FORM-DATE/);
});

test('o fato traz o item pelo mesmo caminho da chave, e a lista do fato sai no retorno e no aoMontar', async () => {
  const { t, infos } = await umTurno({ ...CAUDA, cargaPorFato: () => ['guia-cadastro/pesquisa'] });
  assert.match(t.payload.system, /DOC-PESQUISA/, 'o texto é uma função assíncrona: resolve antes do system');
  assert.match(t.payload.system, /TEXTO-BASE-DO-GUIA/);
  assert.doesNotMatch(t.payload.mensagemDoTurno ?? '', /DOC-PESQUISA/);
  assert.deepEqual(t.cargaPorFato, ['guia-cadastro/pesquisa']);
  assert.deepEqual(infos[0].cargaPorFato, ['guia-cadastro/pesquisa']);
  assert.ok(!('cargaPorChave' in t), 'sem cargaPorChave declarado o campo não existe');
});

test('o fato pode apontar a capacidade inteira: texto-base e fixos entram, o item não fixo não', async () => {
  const { t } = await umTurno({ ...CAUDA, cargaPorFato: () => ['guia-cadastro'] });
  assert.match(t.payload.system, /TEXTO-BASE-DO-GUIA/);
  assert.match(t.payload.system, /DOC-OK-FORM/);
  assert.doesNotMatch(t.payload.system, /DOC-FORM-DATE/);
});

test('cargaPorFato que lança ou devolve referência ruim não derruba o turno: vai para renderErrors e o resto carrega', async () => {
  const lanca = await umTurno({ ...CAUDA, cargaPorFato: () => { throw new Error('banco fora do ar'); } });
  assert.ok(lanca.t.renderErrors.some((e) => e.ref === 'cargaPorFato' && /banco fora do ar/.test(e.error)), JSON.stringify(lanca.t.renderErrors));
  assert.ok(lanca.t.payload.system, 'o turno rodou');
  assert.deepEqual(lanca.t.cargaPorFato, []);

  const ruim = await umTurno({ ...CAUDA, cargaPorFato: async () => ['guia-cadastro/nao_existe', 'guia-cadastro/pesquisa', 42] });
  assert.equal(ruim.t.renderErrors.filter((e) => e.ref === 'cargaPorFato').length, 2, JSON.stringify(ruim.t.renderErrors));
  assert.match(ruim.t.payload.system, /DOC-PESQUISA/, 'a referência boa carrega');
  assert.deepEqual(ruim.t.cargaPorFato, ['guia-cadastro/pesquisa']);

  const naoLista = await umTurno({ ...CAUDA, cargaPorFato: () => 'guia-cadastro' });
  assert.ok(naoLista.t.renderErrors.some((e) => e.ref === 'cargaPorFato'));
});

test('M1: fato com BigInt, objeto circular ou objeto sem protótipo vira erro em renderErrors, nunca lança', async () => {
  const circular = {};
  circular.self = circular;
  const semPrototipo = Object.create(null);
  // puro: a mensagem nasce sem lançar
  const r = resolverCarga({ fatos: [1n, circular, semPrototipo, Symbol('x'), 'guia-cadastro/pesquisa'], catalogo: CATALOGO });
  assert.equal(r.erros.length, 4);
  assert.ok(r.erros.every((e) => /^referência desconhecida: /.test(e.error)));
  assert.deepEqual(r.porFato, ['guia-cadastro/pesquisa']);
  // o mapa também: a recusa R14 nunca lança ao descrever a referência ruim
  assert.equal(validarRefsDeCarga([1n, circular], CATALOGO, 'cargaPorChave: chave "k"').length, 2);
  // no turno
  for (const ruim of [[1n], [circular], [semPrototipo]]) {
    const { t } = await umTurno({ ...CAUDA, cargaPorFato: () => ruim });
    assert.equal(t.renderErrors.filter((e) => e.ref === 'cargaPorFato').length, 1, JSON.stringify(t.renderErrors));
    assert.ok(t.payload.system, 'o turno rodou');
  }
});

test('chave e fato juntos: união, sem repetir o texto-base nem o item', async () => {
  const { t } = await umTurno(comChave({ cargaPorFato: () => ['guia-cadastro/form_date_input', 'guia-cadastro/pesquisa'] }));
  const s = t.payload.system;
  assert.equal(vezes(s, 'TEXTO-BASE-DO-GUIA'), 1);
  assert.equal(vezes(s, 'DOC-FORM-DATE'), 1);
  assert.match(s, /DOC-PESQUISA/);
});

test('turno trivial: a carga entra no estado e o item chega ao system sem depender do texto', async () => {
  const infos = [];
  const { o } = montarConhecimento({
    capacidades: [AGENDA, GUIA],
    extra: { ...comChave({ chaves: (ctx) => ctx.chaves }), aoMontar: (i) => infos.push(i) },
  });
  const t1 = await o.executarTurno({ texto: SEM_RELACAO, estado: ESTADO_INICIAL, ctx: { chaves: [] } });
  assert.doesNotMatch(t1.payload.system, /DOC-FORM-DATE/);
  const t2 = await o.executarTurno({ texto: 'x', estado: t1.estado, historico: t1.historico, ctx: { chaves: ['cadastro'] } });
  await o.fechar();
  assert.ok(t2.discover.unchanged, 'o turno 2 é trivial');
  assert.deepEqual(t2.cargaPorChave, { cadastro: ['guia-cadastro/form_date_input'] }, 'a chave não depende do texto');
  assert.match(t2.payload.system, /DOC-FORM-DATE/, 'o contrato do item vem do estado, sem discover');
});

test('a chave sai no turno seguinte e o item continua no system: quem tira é o despejo', async () => {
  const { o } = montarConhecimento({
    capacidades: [AGENDA, GUIA],
    extra: comChave({ chaves: (ctx) => ctx.chaves }),
  });
  const t1 = await o.executarTurno({ texto: SEM_RELACAO, estado: ESTADO_INICIAL, ctx: { chaves: ['cadastro'] } });
  assert.match(t1.payload.system, /DOC-FORM-DATE/);
  const t2 = await o.executarTurno({ texto: SEM_RELACAO, estado: t1.estado, historico: t1.historico, ctx: { chaves: [] } });
  await o.fechar();
  assert.deepEqual(t2.cargaPorChave, {});
  assert.match(t2.payload.system, /DOC-FORM-DATE/, 'o item já carregado não sai quando a chave sai');
  assert.match(t2.payload.system, /TEXTO-BASE-DO-GUIA/);
});

test('can: o item e a capacidade que o host nega não entram por chave nem por fato, e o rastro só conta o que carregou', async () => {
  const can = (requires) => !requires || !requires.includes('admin');
  const GUIA_COM_NEGADOS = {
    ...GUIA, id: 'guia-misto',
    itens: [
      { id: 'livre', resumo: 'livre', texto: 'TEXTO-LIVRE' },
      { id: 'negado', resumo: 'negado', texto: 'SEGREDO-ITEM', requires: ['admin'] },
    ],
  };
  const FECHADO = { ...GUIA, id: 'guia-fechado', requires: ['admin'], instrucoes: 'SEGREDO-BASE', itens: [{ id: 'x', resumo: 'x', texto: 'SEGREDO-X', fixo: true }] };
  const { t } = await umTurno(
    {
      ...CAUDA, can,
      catalogoDeChaves: ['cadastro'], chaves: () => ['cadastro'],
      cargaPorChave: { cadastro: ['guia-misto/livre', 'guia-misto/negado', 'guia-fechado'] },
      cargaPorFato: () => ['guia-fechado/x', 'guia-misto/negado'],
    },
    { capacidades: [GUIA_COM_NEGADOS, FECHADO] },
  );
  assert.match(t.payload.system, /TEXTO-LIVRE/);
  assert.doesNotMatch(t.payload.system, /SEGREDO/, t.payload.system);
  assert.doesNotMatch(t.payload.mensagemDoTurno ?? '', /SEGREDO/);
  assert.deepEqual(t.cargaPorChave, { cadastro: ['guia-misto/livre'] });
  assert.deepEqual(t.cargaPorFato, []);
});

test('DA2: capacidade de AÇÃO carregada pela chave vai ao system no mesmo turno (instruções e função fixa), não à cauda', async () => {
  const { t } = await umTurno(comChave({ cargaPorChave: { cadastro: ['agenda'] } }));
  assert.match(t.payload.system, /INSTR-DA-AGENDA/, 'as instruções da capacidade');
  assert.doesNotMatch(t.payload.mensagemDoTurno ?? '', /INSTR-DA-AGENDA/, t.payload.mensagemDoTurno);
  assert.match(t.payload.system, /Lista eventos|agenda__listar/, 'a função fixa sobe junto');
});
