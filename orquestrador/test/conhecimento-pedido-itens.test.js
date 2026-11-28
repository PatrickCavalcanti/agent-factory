import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarConhecimento, doisTurnos, PROTOCOLOS, ESTADO_INICIAL, TEXTO_DO_TURNO, vezes } from './helpers-conhecimento.js';

/**
 * Achados I2, I3 e M4 da revisão da Fase 1, nos três protocolos (nativo, envelope e fence):
 *  - I2: a recusa de EXECUTAR um item diz a verdade sobre o texto — "já está no retorno" só quando ele foi carregado.
 *  - I3: pedir um item pelo nome traz também os itens FIXOS da capacidade que ainda não estão no prompt.
 *  - M4: pedir um item que não existe diz que não existe e mostra os itens da capacidade.
 */

const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes de tela.', semanticText: 'cadastro formulario',
  instrucoes: 'TEXTO-BASE',
  itens: [
    { id: 'fixo_a', titulo: 'FixoA', resumo: 'resumo fixo a', texto: 'DOC-FIXO-A', fixo: true },
    { id: 'fixo_b', titulo: 'FixoB', resumo: 'resumo fixo b', texto: 'DOC-FIXO-B', fixo: true },
    { id: 'item_c', titulo: 'ItemC', resumo: 'resumo item c', texto: 'DOC-ITEM-C' },
    { id: 'item_d', titulo: 'ItemD', resumo: 'resumo item d', texto: 'DOC-ITEM-D' },
  ],
};
const PISO = {
  id: 'guia-piso', tipo: 'conhecimento', piso: true, descricao: 'Padroes de piso.', instrucoes: 'BASE-PISO',
  itens: [{ id: 'p_fixo', resumo: 'fixo de piso', texto: 'DOC-P-FIXO', fixo: true }, { id: 'p_item', resumo: 'item de piso', texto: 'DOC-P-ITEM' }],
};

/** Os retornos de ferramenta de um turno, na ordem (o que o modelo leu de volta). */
async function retornos(r) {
  const snap = await r.runStore.load(r.runId);
  return snap.history.filter((m) => m.role === 'tool_result').map((m) => String(m.content));
}
/** O comando que EXECUTA o item, no jeito de cada protocolo. */
const executar = (protocolo, nome) => (protocolo === 'nativo'
  ? { tool: 'call_capability', args: { ref: nome, args: {} } }
  : { tool: nome, args: {} });
const carregar = (...refs) => ({ tool: 'load_capability', args: { refs } });

// ── I2 ────────────────────────────────────────────────────────────────────────────────────────────

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: executar item que NUNCA foi carregado manda carregar, e não diz que o texto já está lá`, async () => {
    const { o } = montarConhecimento({ protocolo, capacidades: [GUIA], roteiro: [[executar(protocolo, 'guia__item_c')]] });
    const r = await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await o.fechar();
    const [primeiro] = await retornos(r);
    assert.match(primeiro, /item_de_conhecimento/);
    assert.match(primeiro, /guia__item_c/);
    assert.match(primeiro, /load_capability/, primeiro);
    assert.doesNotMatch(primeiro, /já está no retorno|já está no bloco/, primeiro);
  });

  test(`${protocolo}: executar item que já foi carregado no turno diz que o texto está no retorno do carregamento`, async () => {
    const { o } = montarConhecimento({
      protocolo, capacidades: [GUIA],
      roteiro: [[carregar('guia__item_c')], [executar(protocolo, 'guia__item_c')]],
    });
    const r = await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await o.fechar();
    const rs = await retornos(r);
    const recusa = rs.find((t) => /item_de_conhecimento/.test(t));
    assert.ok(recusa, JSON.stringify(rs));
    assert.match(recusa, /já está no retorno|já está no bloco/);
    assert.doesNotMatch(recusa, /load_capability/);
  });
}

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: a tentativa de executar item sem texto carregado não conta como uso (recusadas), a com texto não é recusa`, async () => {
    const despejo = { despejo: true, cauda: true };
    const sem = montarConhecimento({ protocolo, capacidades: [GUIA], extra: { despejo }, roteiro: [[executar(protocolo, 'guia__item_c')]] });
    const r1 = await sem.o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await sem.o.fechar();
    assert.ok(r1.despejo.recusadas.includes('guia__item_c'), JSON.stringify(r1.despejo));
    const com = montarConhecimento({ protocolo, capacidades: [GUIA], extra: { despejo }, roteiro: [[carregar('guia__item_c')], [executar(protocolo, 'guia__item_c')]] });
    const r2 = await com.o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await com.o.fechar();
    assert.deepEqual(r2.despejo.recusadas, []);
  });
}

test('executar item de capacidade de piso que já está no system (fixo) usa a mensagem de "já carregado"', async () => {
  const { o } = montarConhecimento({ capacidades: [PISO], roteiro: [[executar('envelope', 'guia-piso__p_fixo')]] });
  const r = await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  const [primeiro] = await retornos(r);
  assert.match(primeiro, /já está no retorno|já está no bloco/, primeiro);
});

// ── I3 ────────────────────────────────────────────────────────────────────────────────────────────

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: pedir um item pelo nome traz o texto-base e os fixos da capacidade, antes do item`, async () => {
    const { o, visto } = montarConhecimento({ protocolo, capacidades: [GUIA], roteiro: [[carregar('guia__item_c')]] });
    await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await o.fechar();
    const lido = visto.depois;
    for (const trecho of ['TEXTO-BASE', 'DOC-FIXO-A', 'DOC-FIXO-B', 'DOC-ITEM-C']) assert.match(lido, new RegExp(trecho), lido);
    assert.doesNotMatch(lido, /DOC-ITEM-D/);
    const pos = ['TEXTO-BASE', 'DOC-FIXO-A', 'DOC-FIXO-B', 'DOC-ITEM-C'].map((t) => lido.indexOf(t));
    assert.deepEqual(pos, [...pos].sort((a, b) => a - b), 'base, fixos e só então o item pedido');
    assert.match(lido, /## guia__fixo_a\nDOC-FIXO-A/, 'o fixo vem com o cabeçalho do nome exposto');
  });
}

test('pedir um segundo item da mesma capacidade no turno não repete o texto-base nem os fixos', async () => {
  const { o, visto } = montarConhecimento({
    capacidades: [GUIA],
    roteiro: [[carregar('guia__item_c')], [carregar('guia__item_d')]],
  });
  const r = await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  const rs = await retornos(r);
  assert.equal(rs.length, 2);
  assert.match(rs[1], /DOC-ITEM-D/);
  assert.doesNotMatch(rs[1], /DOC-FIXO-A|DOC-FIXO-B|TEXTO-BASE/, rs[1]);
  assert.equal(vezes(rs.join('\n'), 'DOC-FIXO-A'), 1);
  assert.ok(visto.voltas.length >= 3);
});

test('depois de pedir o id, pedir um item no mesmo turno não repete texto-base e fixos', async () => {
  const { o } = montarConhecimento({ capacidades: [GUIA], roteiro: [[carregar('guia')], [carregar('guia__item_c')]] });
  const r = await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  const rs = await retornos(r);
  assert.equal(vezes(rs.join('\n'), 'DOC-FIXO-A'), 1, rs.join('\n'));
  assert.equal(vezes(rs.join('\n'), 'TEXTO-BASE'), 1, rs.join('\n'));
  assert.match(rs[1], /DOC-ITEM-C/);
});

test('o fixo que já está no system (capacidade de piso) não volta no retorno do item', async () => {
  const { o, visto } = montarConhecimento({ capacidades: [PISO], roteiro: [[carregar('guia-piso__p_item')]] });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /DOC-P-ITEM/);
  // O fixo está no system (sistemaDepois) e NÃO no retorno da ferramenta.
  assert.match(visto.sistemaDepois, /DOC-P-FIXO/);
  assert.equal(vezes(visto.depois, 'DOC-P-FIXO'), 0, 'fora do retorno');
});

test('o fixo que o host nega não vem junto do item pedido', async () => {
  const guia = { ...GUIA, itens: [{ ...GUIA.itens[0], requires: ['admin'], texto: 'SEGREDO-FIXO' }, ...GUIA.itens.slice(1)] };
  const { o, visto } = montarConhecimento({
    capacidades: [guia], extra: { can: (req) => !req || !req.includes('admin') },
    roteiro: [[carregar('guia__item_c')]],
  });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /DOC-FIXO-B/);
  assert.doesNotMatch(visto.depois, /SEGREDO-FIXO/);
});

test('pedir item e função juntos mantém a função e os fixos do item', async () => {
  const agenda = {
    id: 'agenda', descricao: 'Agenda.', semanticText: 'agenda reuniao',
    tools: [{ name: 'listar', description: 'Lista.', inputSchema: { type: 'object', properties: {} }, handler: async () => ({}) }],
  };
  const { z } = await import('zod');
  agenda.tools[0].schema = z.object({});
  const { o, visto } = montarConhecimento({ capacidades: [GUIA, agenda], roteiro: [[carregar('guia__item_c', 'agenda__listar')]] });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /DOC-ITEM-C/);
  assert.match(visto.depois, /DOC-FIXO-A/);
  assert.match(visto.depois, /## agenda__listar/);
});

// ── M4 ────────────────────────────────────────────────────────────────────────────────────────────

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: item que não existe numa capacidade de conhecimento diz isso e mostra os itens dela`, async () => {
    const { o, visto } = montarConhecimento({ protocolo, capacidades: [GUIA], roteiro: [[carregar('guia__nao_existe')]] });
    await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await o.fechar();
    const lido = visto.depois;
    assert.match(lido, /guia__nao_existe[^\n]*não existe/, lido);
    for (const nome of ['guia__fixo_a', 'guia__fixo_b', 'guia__item_c', 'guia__item_d']) assert.match(lido, new RegExp(`- ${nome} — `), nome);
    assert.doesNotMatch(lido, /DOC-FIXO-A|DOC-ITEM-C/, 'a lista é de nomes, não de texto');
  });
}

test('a ref com a forma interna também recebe a mensagem; a lista não traz item que o host nega', async () => {
  const guia = { ...GUIA, itens: [...GUIA.itens, { id: 'segredo', resumo: 'item negado', texto: 'SEGREDO', requires: ['admin'] }] };
  const { o, visto } = montarConhecimento({
    capacidades: [guia], extra: { can: (req) => !req || !req.includes('admin') },
    roteiro: [[carregar('guia/tool/nao_existe')]],
  });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /guia\/tool\/nao_existe[^\n]*não existe/);
  assert.match(visto.depois, /guia__item_c/);
  assert.doesNotMatch(visto.depois, /guia__segredo|item negado/);
});

test('capacidade negada: o item inexistente recebe "não está disponível", sem lista', async () => {
  const fechada = { ...GUIA, id: 'fechada', requires: ['admin'] };
  const { o, visto } = montarConhecimento({
    capacidades: [fechada], extra: { can: (req) => !req || !req.includes('admin') },
    roteiro: [[carregar('fechada__nao_existe')]],
  });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /fechada__nao_existe[^\n]*não está disponível/);
  assert.doesNotMatch(visto.depois, /- fechada__item_c — /);
});

test('ref que não tem prefixo de capacidade de conhecimento segue como antes (nenhuma mensagem nova)', async () => {
  const { o, visto } = montarConhecimento({ capacidades: [GUIA], roteiro: [[carregar('qualquer_coisa__x')]] });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.doesNotMatch(visto.depois, /não existe/);
  assert.doesNotMatch(visto.depois, /- guia__item_c — /);
});

test('item inexistente junto de um item válido: o válido chega e o inexistente recebe a mensagem', async () => {
  const { o, visto } = montarConhecimento({ capacidades: [GUIA], roteiro: [[carregar('guia__nao_existe', 'guia__item_c')]] });
  await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  assert.match(visto.depois, /DOC-ITEM-C/);
  assert.match(visto.depois, /guia__nao_existe[^\n]*não existe/);
});

test('doisTurnos exportado e usável (apoio)', async () => {
  const { o } = montarConhecimento({ capacidades: [GUIA], roteiro: [[carregar('guia__item_c')]] });
  const { t2 } = await doisTurnos(o);
  await o.fechar();
  assert.match(t2.payload.system, /DOC-ITEM-C/, 'o item pedido está no system do turno seguinte');
});
