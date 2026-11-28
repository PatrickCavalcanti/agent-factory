import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  ehConhecimento, validarConhecimento, recusaDeItem, itemParaTool, refsDeConhecimento,
} from '../src/conhecimento/declaracao.js';
import { montarProviders, toolsExpostas } from '../src/capacidades.js';

// Capacidade de conhecimento (spec 2026-11-28 §3, §5): texto-base (`instrucoes`) + itens só de leitura.
// Aqui, o contrato de declaração: recusas R12/R13, item → função do Kairos, refs e tamanhos.

const item = (id, extra = {}) => ({ id, resumo: `Resumo de ${id}.`, texto: `Texto de ${id}.`, ...extra });
const guia = (extra = {}) => ({
  id: 'guia-cadastro', tipo: 'conhecimento', descricao: 'Padrões de cadastro.', instrucoes: 'TEXTO-BASE',
  itens: [item('form_date_input'), item('ok_form_container', { fixo: true })],
  ...extra,
});
const acao = (id, extra = {}) => ({
  id, descricao: `A capacidade ${id}.`,
  tools: [{ name: 'fazer', description: 'Faz algo.', schema: z.object({}), handler: async () => null }],
  ...extra,
});

// ── ehConhecimento ───────────────────────────────────────────────────────────────────────────────

test('ehConhecimento: só o tipo "conhecimento" conta; ação e ausência de tipo não', () => {
  assert.equal(ehConhecimento(guia()), true);
  assert.equal(ehConhecimento(acao('agenda')), false);
  assert.equal(ehConhecimento({ id: 'x', tipo: 'acao' }), false);
  assert.equal(ehConhecimento(undefined), false);
  assert.equal(ehConhecimento(null), false);
});

// ── validarConhecimento: o que passa ─────────────────────────────────────────────────────────────

test('validarConhecimento: catálogo só de ação não tem nada a dizer (sem o campo, nada roda)', () => {
  assert.deepEqual(validarConhecimento([acao('agenda'), acao('notas', { piso: false })]), []);
  assert.deepEqual(validarConhecimento([]), []);
});

test('validarConhecimento: capacidade de conhecimento bem formada passa; só texto-base ou só itens também', () => {
  assert.deepEqual(validarConhecimento([guia()]), []);
  assert.deepEqual(validarConhecimento([guia({ itens: undefined })]), [], 'só o texto-base basta');
  assert.deepEqual(validarConhecimento([guia({ instrucoes: undefined })]), [], 'só os itens bastam');
  assert.deepEqual(validarConhecimento([{ ...acao('agenda'), tipo: 'acao' }]), []);
});

test('validarConhecimento: tools vazio em capacidade de conhecimento é aceito (só o não vazio é recusado: os tipos não se misturam)', () => {
  assert.deepEqual(validarConhecimento([guia({ tools: [] })]), []);
});

// ── R12 ──────────────────────────────────────────────────────────────────────────────────────────

test('R12: tipo fora de acao|conhecimento', () => {
  const msgs = validarConhecimento([guia({ tipo: 'texto' })]);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /R12/);
  assert.match(msgs[0], /guia-cadastro/);
  assert.match(msgs[0], /"texto"/);
});

test('R12: conhecimento com tools não vazio', () => {
  const msgs = validarConhecimento([guia({ tools: acao('x').tools })]);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /R12/);
  assert.match(msgs[0], /guia-cadastro/);
  assert.match(msgs[0], /tools/);
});

test('R12: itens em capacidade que não é de conhecimento (sem tipo e com tipo acao)', () => {
  for (const extra of [{}, { tipo: 'acao' }]) {
    const msgs = validarConhecimento([acao('agenda', { ...extra, itens: [item('a')] })]);
    assert.equal(msgs.length, 1, JSON.stringify(extra));
    assert.match(msgs[0], /R12/);
    assert.match(msgs[0], /agenda/);
    assert.match(msgs[0], /itens/);
  }
});

test('R12: conhecimento sem texto-base (instrucoes vazia ou só espaço) e sem item', () => {
  for (const extra of [{ instrucoes: undefined, itens: undefined }, { instrucoes: '   ', itens: [] }, { instrucoes: '', itens: undefined }]) {
    const msgs = validarConhecimento([guia(extra)]);
    assert.equal(msgs.length, 1, JSON.stringify(extra));
    assert.match(msgs[0], /R12/);
    assert.match(msgs[0], /guia-cadastro/);
    assert.match(msgs[0], /instrucoes/);
  }
});

test('R12: itens que não é lista', () => {
  const msgs = validarConhecimento([guia({ itens: 'oi' })]);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /R12/);
  assert.match(msgs[0], /lista/);
});

// ── R13 ──────────────────────────────────────────────────────────────────────────────────────────

test('R13: id do item fora do padrão, com "__" ou repetido — a mensagem nomeia capacidade e item', () => {
  for (const [id, trecho] of [['Form-Date', /padr/], ['', /padr/], ['a__b', /__/], ['ab cd', /padr/]]) {
    const msgs = validarConhecimento([guia({ itens: [item(id)] })]);
    assert.equal(msgs.length, 1, `id "${id}"`);
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /guia-cadastro/);
    assert.match(msgs[0], trecho);
  }
  const repetido = validarConhecimento([guia({ itens: [item('a'), item('b'), item('a')] })]);
  assert.equal(repetido.length, 1);
  assert.match(repetido[0], /R13/);
  assert.match(repetido[0], /guia-cadastro/);
  assert.match(repetido[0], /"a"/);
  assert.match(repetido[0], /repetid/);
});

test('R13: resumo vazio, não texto ou com quebra de linha', () => {
  for (const resumo of [undefined, '', '  ', 5, 'duas\nlinhas', 'duas\r\nlinhas']) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { resumo })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(resumo));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /guia-cadastro/);
    assert.match(msgs[0], /"a"/);
    assert.match(msgs[0], /resumo/);
  }
});

test('R13: texto que não é texto não vazio nem função; função e texto são aceitos', () => {
  for (const texto of [undefined, '', '   ', 7, {}, null]) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { texto })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(texto));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /"a"/);
    assert.match(msgs[0], /texto/);
  }
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { texto: () => 'x' }), item('b', { texto: async () => 'y' })] })]), []);
});

test('R13: fixo presente e não booleano', () => {
  for (const fixo of ['sim', 1, null, {}]) {
    const msgs = validarConhecimento([guia({ itens: [item('a', { fixo })] })]);
    assert.equal(msgs.length, 1, JSON.stringify(fixo));
    assert.match(msgs[0], /R13/);
    assert.match(msgs[0], /"a"/);
    assert.match(msgs[0], /fixo/);
  }
  assert.deepEqual(validarConhecimento([guia({ itens: [item('a', { fixo: false }), item('b', { fixo: true }), item('c')] })]), []);
});

test('validarConhecimento: junta as mensagens de todas as capacidades (um erro por defeito)', () => {
  const msgs = validarConhecimento([
    guia({ id: 'g1', itens: [item('a', { resumo: '' })] }),
    guia({ id: 'g2', tipo: 'texto' }),
    acao('agenda', { itens: [item('x')] }),
  ]);
  assert.equal(msgs.length, 3);
  assert.ok(msgs.some((m) => m.includes('g1')));
  assert.ok(msgs.some((m) => m.includes('g2')));
  assert.ok(msgs.some((m) => m.includes('agenda')));
});

// ── recusaDeItem ─────────────────────────────────────────────────────────────────────────────────

test('recusaDeItem: erro item_de_conhecimento com orientação, nomeando "<cap>__<item>"', () => {
  const r = recusaDeItem('guia-cadastro', 'form_date_input');
  assert.equal(r.erro, 'item_de_conhecimento');
  assert.match(r.mensagem, /guia-cadastro__form_date_input/);
  assert.match(r.mensagem, /texto para ler/);
});

// ── itemParaTool ─────────────────────────────────────────────────────────────────────────────────

test('itemParaTool: item vira função do Kairos só-leitura, contrato = o texto, sem seção de argumentos', async () => {
  const cap = guia();
  const t = itemParaTool(item('form_date_input', { titulo: 'FormDateInput', texto: 'CORPO DO ITEM' }), cap);
  assert.equal(t.key, 'form_date_input');
  assert.equal(t.description, 'FormDateInput: Resumo de form_date_input.');
  assert.equal(t.effect, 'read');
  assert.deepEqual(t.inputSchema, { type: 'object', properties: {} });
  assert.equal(t.contract, 'CORPO DO ITEM');
  assert.doesNotMatch(String(t.contract), /Args:/);
  assert.equal(t.pinned, undefined, 'item sem fixo não tem a chave pinned');
  assert.equal('semanticText' in t, false);
  assert.equal('examples' in t, false);
  assert.equal('requires' in t, false);
  assert.deepEqual(await t.handler({}, {}), recusaDeItem('guia-cadastro', 'form_date_input'));
});

test('itemParaTool: sem titulo a descrição usa o id; fixo vira pinned; semanticText, exemplos e requires passam', () => {
  const t = itemParaTool(item('x', {
    fixo: true, semanticText: 'doc de embedding', exemplos: ['frase 1', 'frase 2'], requires: ['ler.x'],
  }), guia());
  assert.equal(t.description, 'x: Resumo de x.');
  assert.equal(t.pinned, true);
  assert.equal(t.semanticText, 'doc de embedding');
  assert.deepEqual(t.examples, ['frase 1', 'frase 2']);
  assert.deepEqual(t.requires, ['ler.x']);
});

test('itemParaTool: fixo false e exemplos vazios não deixam rastro; texto função segue função', async () => {
  const t = itemParaTool(item('x', { fixo: false, exemplos: [], texto: async () => 'ASSINCRONO' }), guia());
  assert.equal(t.pinned, undefined);
  assert.equal('examples' in t, false);
  assert.equal(await t.contract(), 'ASSINCRONO');
});

// ── refsDeConhecimento ───────────────────────────────────────────────────────────────────────────

test('refsDeConhecimento: ids, refs no formato do Kairos, fixos e tamanhos', () => {
  const r = refsDeConhecimento([
    acao('agenda'),
    guia({
      itens: [
        item('a', { texto: 'x'.repeat(30) }),
        item('b', { fixo: true, texto: 'y'.repeat(10) }),
        item('c', { texto: () => 'dinamico' }),
      ],
    }),
    guia({ id: 'guia-grafico', itens: [item('d')] }),
  ]);
  assert.deepEqual([...r.ids].sort(), ['guia-cadastro', 'guia-grafico']);
  assert.deepEqual([...r.refs].sort(), [
    'guia-cadastro/tool/a', 'guia-cadastro/tool/b', 'guia-cadastro/tool/c', 'guia-grafico/tool/d',
  ]);
  assert.deepEqual([...r.fixos], ['guia-cadastro/tool/b']);
  assert.equal(r.tamanhos.get('guia-cadastro/tool/a'), 30);
  assert.equal(r.tamanhos.get('guia-cadastro/tool/b'), 10);
  assert.equal(r.tamanhos.get('guia-cadastro/tool/c'), null, 'texto função: tamanho desconhecido');
  assert.equal(r.tamanhos.get('guia-grafico/tool/d'), 'Texto de d.'.length);
});

test('refsDeConhecimento: sem capacidade de conhecimento tudo vazio', () => {
  const r = refsDeConhecimento([acao('agenda')]);
  assert.equal(r.ids.size, 0);
  assert.equal(r.refs.size, 0);
  assert.equal(r.fixos.size, 0);
  assert.equal(r.tamanhos.size, 0);
});

// ── montarProviders e toolsExpostas ──────────────────────────────────────────────────────────────

test('montarProviders: capacidade de conhecimento registra um provedor com uma função por item', async () => {
  const [p] = montarProviders([guia({ semanticText: 'cadastro formulario', piso: false })]);
  assert.equal(p.provider.id, 'guia-cadastro');
  assert.equal(p.provider.instructions, 'TEXTO-BASE');
  assert.equal(p.provider.loading, undefined);
  assert.deepEqual(p.tools.map((t) => t.key), ['form_date_input', 'ok_form_container']);
  const fixo = p.tools.find((t) => t.key === 'ok_form_container');
  const solto = p.tools.find((t) => t.key === 'form_date_input');
  assert.equal(fixo.pinned, true);
  assert.ok(!solto.pinned, 'o item não herda o piso');
  assert.equal(await solto.contract(), 'Texto de form_date_input.');
  assert.equal(solto.effect, 'read');
});

test('em capacidade de conhecimento de PISO o item continua não fixo por padrão', () => {
  const [p] = montarProviders([guia()]);
  assert.deepEqual(p.provider.loading, { always: true });
  assert.equal(p.tools.find((t) => t.key === 'form_date_input').pinned, undefined);
  assert.equal(p.tools.find((t) => t.key === 'ok_form_container').pinned, true);
});

test('montarProviders: conhecimento só com itens (sem texto-base) usa a descrição como instrução', () => {
  const [p] = montarProviders([guia({ instrucoes: undefined })]);
  assert.equal(p.provider.instructions, 'Padrões de cadastro.');
});

test('montarProviders: conhecimento só com texto-base registra provedor sem função', () => {
  const [p] = montarProviders([guia({ itens: undefined })]);
  assert.deepEqual(p.tools, []);
  assert.equal(p.provider.instructions, 'TEXTO-BASE');
});

test('montarProviders: capacidade de ação sem tools continua recusada', () => {
  assert.throws(() => montarProviders([{ id: 'guia', descricao: 'Guia', tools: [] }]), /sem tools/);
  assert.throws(() => montarProviders([{ id: 'guia', descricao: 'Guia', tipo: 'acao', tools: [] }]), /sem tools/);
});

test('toolsExpostas: item de conhecimento nunca é executável em protocolo nenhum', () => {
  const expostas = toolsExpostas([acao('agenda'), guia()]);
  assert.deepEqual(expostas.map((t) => t.nome), ['agenda__fazer']);
});

// Forma anterior à 0.4.0, gravada ANTES da mudança em `montarProviders`: um catálogo só de ação tem de
// sair idêntico (as funções viram "[fn]" — o que importa aqui é a forma e a ordem das chaves).
const FORMA_ANTERIOR = '[{"provider":{"id":"agenda","name":"agenda","description":"A capacidade agenda.","loading":{"always":true},"instructions":"Texto da agenda.","requires":["x.y"],"kind":"native"},"tools":[{"ref":"agenda/tool/fazer","kind":"tool","providerId":"agenda","key":"fazer","description":"Faz algo.","indexLine":"fazer — Faz algo.","contract":"[fn]","inputSchema":{"type":"object","properties":{}},"effect":"write","pinned":true,"examples":["marcar reunião"],"invoke":{"handler":"[fn]"},"read":"[fn]"}],"fonte":null},{"provider":{"id":"notas","name":"notas","description":"A capacidade notas.","semanticText":"notas anotar","awareness":{"useWhen":["anotar"]},"instructions":"A capacidade notas.","kind":"native"},"tools":[{"ref":"notas/tool/minima","kind":"tool","providerId":"notas","key":"minima","description":"Mínima.","indexLine":"minima — Mínima.","contract":"[fn]","inputSchema":{"type":"object","properties":{}},"effect":"read","pinned":true,"invoke":{"handler":"[fn]"},"read":"[fn]"},{"ref":"notas/tool/avancada","kind":"tool","providerId":"notas","key":"avancada","description":"Avançada.","semanticText":"avançada","indexLine":"avancada — Avançada.","contract":"[fn]","inputSchema":{"type":"object","properties":{}},"effect":"write","invoke":{"handler":"[fn]"},"read":"[fn]"}],"fonte":null}]';

test('montarProviders: catálogo só de ação sai idêntico ao de antes da capacidade de conhecimento', () => {
  const caps = [
    {
      id: 'agenda', descricao: 'A capacidade agenda.', instrucoes: 'Texto da agenda.', requires: ['x.y'],
      tools: [{ name: 'fazer', description: 'Faz algo.', contract: 'Prosa.', schema: z.object({}), exemplos: ['marcar reunião'], handler: async () => null }],
    },
    {
      id: 'notas', descricao: 'A capacidade notas.', piso: false, semanticText: 'notas anotar', awareness: { useWhen: ['anotar'] },
      tools: [
        { name: 'minima', description: 'Mínima.', schema: z.object({}), fixa: true, effect: 'read', handler: async () => null },
        { name: 'avancada', description: 'Avançada.', schema: z.object({}), semanticText: 'avançada', handler: async () => null },
      ],
    },
  ];
  const agora = JSON.stringify(montarProviders(caps), (k, v) => (typeof v === 'function' ? '[fn]' : v));
  assert.equal(agora, FORMA_ANTERIOR);
});
