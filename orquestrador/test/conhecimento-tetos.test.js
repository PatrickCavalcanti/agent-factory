import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { aplicarTetosPorTipo, refinadorNeutroDeTool } from '../src/conhecimento/tetos.js';
import { renderizarCauda, LEGENDA_CAUDA_PADRAO, LEGENDA_CAUDA_COM_ITENS } from '../src/despejo/cauda.js';
import { legendaDoCartao, conteudoComItensSugeridos, SEM_ITENS_SUGERIDOS } from '../src/cartao-sugerido.js';
import { montarConhecimento, ESTADO_INICIAL } from './helpers-conhecimento.js';

/**
 * Tetos por tipo, cauda e cartão (plano 2.2, spec K14).
 *
 * O Kairos tem UM orçamento (`limits.tools`) para função e item (sonda 0.1). A fábrica pede a soma dos dois e depois
 * reaplica: função por contagem (`limiteDeTools`), item da semântica por tamanho (`conhecimento.tetoSemantico`).
 */

// ── a conta pura ─────────────────────────────────────────────────────────────────────────────────

const ehItem = (ref) => ref.startsWith('g/');
const base = (extra = {}) => ({
  hidratadas: [], ehItem, ehFixa: () => false, determinadas: new Set(), tamanhos: new Map(),
  limiteDeTools: 2, tetoSemantico: 100, ...extra,
});

// A fábrica não tem nota: corta na ORDEM em que o Kairos entregou `tools.hydrate` (revisão da Fase 2, B2).
test('item: entra na ordem do Kairos enquanto a soma dos tamanhos couber; o resto é cortado', () => {
  const r = aplicarTetosPorTipo(base({
    hidratadas: ['g/tool/b', 'g/tool/c', 'g/tool/a'],
    tamanhos: new Map([['g/tool/a', 30], ['g/tool/b', 60], ['g/tool/c', 60]]),
  }));
  assert.deepEqual([...r.manter], ['g/tool/b']);
  assert.deepEqual(r.itensCortados, ['g/tool/c', 'g/tool/a'], 'o c estoura (60+60>100) e o a, que vem depois, vai junto');
  assert.deepEqual(r.funcoesCortadas, []);
});

test('item: um grande que vem antes não abre vaga para um pequeno que vem depois (a ordem é a da relevância)', () => {
  const r = aplicarTetosPorTipo(base({
    hidratadas: ['g/tool/grande', 'g/tool/pequeno'],
    tamanhos: new Map([['g/tool/grande', 500], ['g/tool/pequeno', 10]]),
  }));
  assert.deepEqual([...r.manter], []);
  assert.deepEqual(r.itensCortados, ['g/tool/grande', 'g/tool/pequeno']);
});

test('função não perde vaga para item: cada tipo tem o seu teto', () => {
  const r = aplicarTetosPorTipo(base({
    limiteDeTools: 1,
    hidratadas: ['g/tool/a', 'g/tool/b', 'agenda/tool/listar', 'agenda/tool/criar'],
    tamanhos: new Map([['g/tool/a', 10], ['g/tool/b', 10]]),
  }));
  assert.deepEqual([...r.manter].sort(), ['agenda/tool/listar', 'g/tool/a', 'g/tool/b'], 'dois itens e a primeira função, na ordem do Kairos');
  assert.deepEqual(r.funcoesCortadas, ['agenda/tool/criar']);
  assert.deepEqual(r.itensCortados, []);
});

test('fixo e determinado nunca são cortados e não contam em nenhum teto', () => {
  const r = aplicarTetosPorTipo(base({
    limiteDeTools: 0, tetoSemantico: 10,
    hidratadas: ['g/tool/fixo', 'g/tool/chave', 'g/tool/palpite', 'agenda/tool/fixa', 'agenda/tool/palpite'],
    ehFixa: (ref) => ref === 'g/tool/fixo' || ref === 'agenda/tool/fixa',
    determinadas: new Set(['g/tool/chave']),
    tamanhos: new Map([['g/tool/fixo', 9999], ['g/tool/chave', 9999], ['g/tool/palpite', 50]]),
  }));
  assert.deepEqual([...r.manter].sort(), ['agenda/tool/fixa', 'g/tool/chave', 'g/tool/fixo']);
  assert.deepEqual(r.itensCortados, ['g/tool/palpite']);
  assert.deepEqual(r.funcoesCortadas, ['agenda/tool/palpite']);
});

test('tetoSemantico 0: nenhum item vem pela semântica, nem o de tamanho 0', () => {
  const r = aplicarTetosPorTipo(base({
    tetoSemantico: 0, hidratadas: ['g/tool/a'], tamanhos: new Map([['g/tool/a', 0]]),
  }));
  assert.deepEqual(r.itensCortados, ['g/tool/a']);
});

test('a ordem do Kairos manda, mesmo com a função "melhor" depois; tamanho desconhecido vale 0; refs repetidas contam uma vez', () => {
  const r = aplicarTetosPorTipo(base({ limiteDeTools: 1, hidratadas: ['agenda/tool/a', 'agenda/tool/b', 'agenda/tool/a'] }));
  assert.deepEqual([...r.manter], ['agenda/tool/a']);
  assert.deepEqual(r.funcoesCortadas, ['agenda/tool/b']);
  const item = aplicarTetosPorTipo(base({ hidratadas: ['g/tool/sem-tamanho'] }));
  assert.deepEqual([...item.manter], ['g/tool/sem-tamanho']);
});

test('refinador neutro: devolve a proposta do Kairos sem mudar nada, em cópias', () => {
  const proposal = { full: ['a/tool/x', 'a/tool/y'], candidates: ['b/tool/z'] };
  const r = refinadorNeutroDeTool({ proposal });
  assert.deepEqual(r, proposal);
  assert.notEqual(r.full, proposal.full);
  assert.deepEqual(refinadorNeutroDeTool({}), { full: [], candidates: [] });
});

// ── cauda e cartão ───────────────────────────────────────────────────────────────────────────────

test('cauda: com item o texto sai em <item>, a legenda avisa que item não se executa; sem item, o de sempre', () => {
  const cauda = [{
    id: 'guia', descricao: 'BASE',
    funcoes: [
      { ref: 'guia/tool/a', nome: 'guia__a', indice: 'A: resumo', manual: 'TEXTO-A' },
      { ref: 'agenda/tool/b', nome: 'agenda__b', indice: 'faz b', manual: 'MANUAL-B' },
    ],
  }];
  const com = renderizarCauda(cauda, { ehItem: (ref) => ref.startsWith('guia/') });
  assert.match(com, /<item name="guia__a">\nTEXTO-A\n<\/item>/);
  assert.match(com, /<function name="agenda__b">\nMANUAL-B\n<\/function>/);
  assert.ok(com.includes(LEGENDA_CAUDA_COM_ITENS));
  assert.ok(!com.includes(LEGENDA_CAUDA_PADRAO));
  const sem = renderizarCauda(cauda);
  assert.ok(sem.includes(LEGENDA_CAUDA_PADRAO));
  assert.match(sem, /<function name="guia__a">/);
  const soFuncao = renderizarCauda([{ id: 'agenda', descricao: null, funcoes: [{ ref: 'agenda/tool/b', nome: 'agenda__b', indice: 'x', manual: 'M' }] }], { ehItem: (ref) => ref.startsWith('guia/') });
  assert.ok(soFuncao.includes(LEGENDA_CAUDA_PADRAO), 'sem item na cauda a legenda é a de sempre');
  const tagPropria = renderizarCauda(cauda, { ehItem: (ref) => ref.startsWith('guia/'), tagDoItem: 'texto' });
  assert.match(tagPropria, /<texto name="guia__a">/);
});

test('cartão: itens sugeridos pelo nome; a legenda antiga fica intacta sem conhecimento', () => {
  assert.equal(conteudoComItensSugeridos(['guia__a', 'guia__b']), 'Itens sugeridos: guia__a, guia__b');
  assert.equal(conteudoComItensSugeridos([]), SEM_ITENS_SUGERIDOS);
  const antiga = legendaDoCartao('funcoesSugeridas');
  assert.equal(legendaDoCartao('funcoesSugeridas', { temConhecimento: false }), antiga);
  const nova = legendaDoCartao('funcoesSugeridas', { temConhecimento: true });
  assert.notEqual(nova, antiga);
  assert.match(nova, /item/i);
  assert.equal(legendaDoCartao('completo', { temConhecimento: true }), undefined, 'o cartão completo mantém a legenda do builder');
  assert.equal(legendaDoCartao('nenhum', { temConhecimento: true }), undefined);
});

// ── na fábrica ───────────────────────────────────────────────────────────────────────────────────

const tool = (name, description, extra = {}) => ({
  name, description, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), ...extra,
});
const item = (id, resumo, texto, extra = {}) => ({ id, titulo: id, resumo, texto, ...extra });
const GUIA = (itens, extra = {}) => ({
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes de formulario de cadastro.',
  semanticText: 'formulario de cadastro campo de data registro', instrucoes: 'TEXTO-BASE', itens, ...extra,
});
const AGENDA = (extra = {}) => ({
  id: 'agenda', piso: false, descricao: 'Consulta a agenda.', semanticText: 'agenda reuniao compromisso horario marcar',
  tools: [tool('listar', 'listar reuniao compromisso horario', { fixa: false }), tool('criar', 'criar reuniao compromisso horario', { fixa: false })],
  ...extra,
});
const PEDIDO = 'quero marcar reuniao e preencher o formulario de cadastro com campo de data';

// As capacidades semânticas já carregadas (estado de sessão) deixam o ranking de FUNÇÃO e de ITEM decidir o que hidrata:
// é o que a sonda do Kairos mede, sem depender do limiar do anel de capacidade (com poucas capacidades o z não separa).
const estadoCom = (ids) => ({ ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: ids } });

async function turno(capacidades, extra = {}, { texto = PEDIDO, carregadas = capacidades.map((c) => c.id) } = {}) {
  const infos = [];
  const { o } = montarConhecimento({ capacidades, extra: { ...extra, aoMontar: (i) => infos.push(i) } });
  const t = await o.executarTurno({ texto, estado: estadoCom(carregadas), ctx: {} });
  await o.fechar();
  return { t, info: infos[0] };
}

test('sem cauda (job): o item trazido pela semântica entra no system, até o teto', async () => {
  const itens = [
    item('campo_de_data', 'campo de data do formulario de cadastro', 'DOC-CAMPO-DE-DATA formulario cadastro campo data'),
    item('registro', 'registro do formulario de cadastro', 'DOC-REGISTRO formulario cadastro registro'),
  ];
  const { t } = await turno([GUIA(itens)]);
  assert.match(t.payload.system, /DOC-CAMPO-DE-DATA/);
  assert.match(t.payload.system, /DOC-REGISTRO/);
  assert.ok(!/<manuais_do_turno>/.test(t.payload.mensagemDoTurno ?? ''), 'sem cauda não há cauda');
});

test('o teto por tamanho corta o item de menor nota; o cortado fica no índice e é dito no aoMontar', async () => {
  const grande = `DOC-GRANDE ${'x'.repeat(400)}`;
  const itens = [
    item('campo_de_data', 'campo de data do formulario de cadastro', `DOC-CAMPO-DE-DATA formulario cadastro campo data ${'y'.repeat(300)}`),
    item('registro', 'registro do formulario de cadastro', grande),
  ];
  const { t, info } = await turno([GUIA(itens)], { conhecimento: { tetoSemantico: 500 } });
  const noSystem = [/DOC-CAMPO-DE-DATA/.test(t.payload.system), /DOC-GRANDE/.test(t.payload.system)];
  assert.equal(noSystem.filter(Boolean).length, 1, `só um cabe em 500: ${noSystem}`);
  assert.equal(info.conhecimento.itensCortados.length, 1);
  assert.match(t.payload.system, /guia__(campo_de_data|registro) —/, 'o cortado continua no índice de conhecimento');
});

test('tetoSemantico 0: a semântica não hidrata item nenhum, mas o que a chave determina entra', async () => {
  const itens = [
    item('campo_de_data', 'campo de data do formulario de cadastro', 'DOC-CAMPO-DE-DATA'),
    item('registro', 'registro do formulario de cadastro', 'DOC-REGISTRO'),
  ];
  const { t, info } = await turno([GUIA(itens)], {
    conhecimento: { tetoSemantico: 0 },
    catalogoDeChaves: ['cadastro'], chaves: () => ['cadastro'], cargaPorChave: { cadastro: ['guia/registro'] },
  });
  assert.doesNotMatch(t.payload.system, /DOC-CAMPO-DE-DATA/);
  assert.match(t.payload.system, /DOC-REGISTRO/, 'item determinado não conta no teto');
  assert.deepEqual(info.conhecimento.itensCortados.map((r) => r.split('/').pop()), ['campo_de_data']);
});

test('o item não tira a vaga de função: o limite de funções vale só entre funções', async () => {
  const itens = [
    item('campo_de_data', 'campo de data do formulario de cadastro', 'DOC-CAMPO-DE-DATA', { semanticText: 'formulario de cadastro campo de data registro' }),
    item('registro', 'registro do formulario de cadastro', 'DOC-REGISTRO', { semanticText: 'formulario de cadastro campo de data registro' }),
    item('mascara', 'mascara do formulario de cadastro', 'DOC-MASCARA', { semanticText: 'formulario de cadastro campo de data registro' }),
  ];
  const { t, info } = await turno([AGENDA(), GUIA(itens)], { limiteDeTools: 1 });
  const hidratadas = info.discover.tools.hydrate;
  assert.ok(hidratadas.some((r) => r.startsWith('agenda/tool/')), `uma função da agenda hidrata: ${hidratadas}`);
  assert.equal(hidratadas.filter((r) => r.startsWith('agenda/tool/')).length, 1, 'e só uma (limiteDeTools: 1)');
  assert.equal(info.conhecimento.funcoesCortadas.length, 0, 'o limite de função não foi estourado por causa do item');
  assert.ok(hidratadas.some((r) => r.startsWith('guia/tool/')), 'os itens foram hidratados no orçamento separado');
  assert.match(t.payload.system, /DOC-CAMPO-DE-DATA|DOC-REGISTRO|DOC-MASCARA/);
});

// Embedder por vetor explícito (molde de `card-com-funcoes.test.js`): `notas` lidera, o guia fica CANDIDATO (cosseno 0,85) e
// `arquivos` puxa a média para baixo. É o jeito de ter um cartão de capacidade candidata sem depender de limiar.
function embedderVetorial() {
  return {
    modelSlug: 'fake-test-v1',
    async embed(texto) {
      if (texto.includes('PERGUNTA_DO_USUARIO_MARCADOR') || texto.includes('DOC_SEMANTICO_NOTAS')) return [1, 0];
      if (texto.includes('DOC_SEMANTICO_GUIA')) return [0.85, Math.sqrt(1 - 0.85 * 0.85)];
      if (texto.includes('DOC_SEMANTICO_ARQUIVOS')) return [0, 1];
      return [0, 0];
    },
  };
}
const PERGUNTA = 'PERGUNTA_DO_USUARIO_MARCADOR preciso organizar minhas coisas pessoais esta semana';
const capacidadesDoCartao = () => [
  { id: 'notas', piso: false, descricao: 'Gerencia notas.', semanticText: 'DOC_SEMANTICO_NOTAS', tools: [tool('gravar', 'Grava uma nota.')] },
  GUIA([item('campo_de_data', 'campo de data do formulario', 'DOC-CAMPO-DE-DATA'), item('registro', 'registro do formulario', 'DOC-REGISTRO')], { semanticText: 'DOC_SEMANTICO_GUIA' }),
  { id: 'arquivos', piso: false, descricao: 'Gerencia arquivos.', semanticText: 'DOC_SEMANTICO_ARQUIVOS', tools: [tool('listar', 'Lista arquivos.')] },
];
async function cartao(extra) {
  const { o } = montarConhecimento({ capacidades: capacidadesDoCartao(), extra: { embedder: embedderVetorial(), ...extra } });
  const t = await o.executarTurno({ texto: PERGUNTA, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.ok((t.discover.providers?.candidates ?? []).some((c) => c.id === 'guia'), 'pré-condição: o guia é candidato');
  return t.payload.mensagemDoTurno;
}

test('o cartão da capacidade de conhecimento candidata NÃO lista os itens (a lista é do índice) e a legenda fala de item', async () => {
  const msg = await cartao({ cartaoSugerido: 'funcoesSugeridas' });
  assert.match(msg, /Capacidade sugerida; itens no índice de conhecimento\./);
  assert.doesNotMatch(msg, /Funções desta capacidade:|guia__campo_de_data|guia__registro/, msg);
  assert.match(msg, /Item de conhecimento é texto para ler/, 'a legenda com itens, só porque o catálogo tem conhecimento');
  const completo = await cartao({});
  assert.match(completo, /Capacidade sugerida; itens no índice de conhecimento\./, 'o cartão completo também não despeja os itens do guia');
  assert.doesNotMatch(completo, /guia__campo_de_data/);
});

test('o cartão sugere só o item que o anel tool marcou, pelo nome, sem o texto', async () => {
  const msg = await cartao({
    cartaoSugerido: 'funcoesSugeridas',
    refinadores: { tool: (input) => ({ full: input.proposal.full, candidates: [...new Set([...input.proposal.candidates, 'guia/tool/campo_de_data'])] }) },
  });
  assert.match(msg, /Itens sugeridos: guia__campo_de_data(?![\w,])/, msg);
  assert.doesNotMatch(msg, /guia__registro|DOC-CAMPO-DE-DATA/);
});

test('item que o host nega não é sugerido no cartão', async () => {
  const msg = await cartao({
    can: (requires) => !requires,
    cartaoSugerido: 'funcoesSugeridas',
    refinadores: { tool: (input) => ({ full: input.proposal.full, candidates: [...new Set([...input.proposal.candidates, 'guia/tool/campo_de_data'])] }) },
  });
  assert.match(msg, /Itens sugeridos: guia__campo_de_data/, 'sem requires o item é sugerido (controle)');
  const negado = capacidadesDoCartao();
  negado[1].itens[0].requires = ['admin'];
  const { o } = montarConhecimento({
    capacidades: negado,
    extra: {
      embedder: embedderVetorial(), can: (requires) => !requires, cartaoSugerido: 'funcoesSugeridas',
      refinadores: { tool: (input) => ({ full: input.proposal.full, candidates: [...new Set([...input.proposal.candidates, 'guia/tool/campo_de_data'])] }) },
    },
  });
  const t = await o.executarTurno({ texto: PERGUNTA, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.doesNotMatch(t.payload.mensagemDoTurno, /guia__campo_de_data/);
});

// O Kairos já tira do `explain` o item que o `can` nega, então aqui o filtro é defesa (a prova do corte-depois-do-filtro é o
// teste unitário em `cartao-sugerido.test.js`); este caso garante que, com 6 itens e 5 negados, o cartão mostra o permitido.
test('M3: com mais de 5 itens sugeridos, o que o host nega não tira a vaga do permitido no cartão', async () => {
  const negado = capacidadesDoCartao();
  negado[1].itens = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6'].map((id) => item(id, `registro do formulario ${id}`, `DOC-${id}`, id === 'i6' ? {} : { requires: ['admin'] }));
  const todos = negado[1].itens.map((i) => `guia/tool/${i.id}`);
  const { o } = montarConhecimento({
    capacidades: negado,
    extra: {
      embedder: embedderVetorial(), can: (requires) => !requires, cartaoSugerido: 'funcoesSugeridas',
      refinadores: { tool: (input) => ({ full: input.proposal.full, candidates: [...new Set([...input.proposal.candidates, ...todos])] }) },
    },
  });
  const t = await o.executarTurno({ texto: PERGUNTA, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(t.payload.mensagemDoTurno, /Itens sugeridos: guia__i6(?![\w,])/, t.payload.mensagemDoTurno);
  assert.doesNotMatch(t.payload.mensagemDoTurno, /guia__i[1-5]/);
});

test('sem capacidade de conhecimento, o limite de funções que o Kairos recebe é o de sempre', async () => {
  const infos = [];
  const { o } = montarConhecimento({ capacidades: [AGENDA()], extra: { limiteDeTools: 1, aoMontar: (i) => infos.push(i) } });
  await o.executarTurno({ texto: PEDIDO, estado: estadoCom(['agenda']), ctx: {} });
  await o.fechar();
  assert.ok(!('conhecimento' in infos[0]), 'o aoMontar não ganha campo sem conhecimento');
  assert.equal(infos[0].discover.tools.hydrate.filter((r) => r.startsWith('agenda/tool/')).length, 1);
});
