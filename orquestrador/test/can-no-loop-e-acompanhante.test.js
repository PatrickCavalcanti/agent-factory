import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, PROTOCOLOS } from './helpers-conhecimento.js';

/**
 * O `can` do host vale no loop do Jev e no acompanhante (existia na 0.3.0).
 *  1. `requires` só na FUNÇÃO, capacidade liberada e ativada pela semântica, sem intenção: o Jev não executa a negada e
 *     o modelo não lê o manual dela.
 *  2. `requires` na CAPACIDADE, que só entra pela `intencaoAnterior`: nada dela executa nem chega ao modelo.
 *  3. A intenção veio de um turno em que o `can` liberava; agora está revogado: idem.
 *  4. Sem loop, função negada que entra como ACOMPANHANTE (`acompanha` ou `view.exibir: 'auto'`) de uma função
 *     liberada hidratada não tem o manual no system (nos três protocolos).
 * O `rodar` falso é "guloso": executa tudo o que o espaço oferece, para provar que o espaço não oferece o que o `can` nega.
 */

const executadas = [];
const tool = (name, extra = {}) => ({
  name, description: `MANUAL-${name}`, effect: 'read', fixa: false,
  inputSchema: { type: 'object', properties: {} }, schema: z.object({}).passthrough(),
  handler: async () => { executadas.push(name); return { ok: true, dado: `DADO-${name}` }; }, ...extra,
});
const can = (req, ctx) => !req || !req.includes('admin') || ctx?.admin === true;
const BASE = { id: 'base', descricao: 'Piso.', tools: [tool('ping')] };
const SEMANTICA = 'segredo cofre';

const capMista = () => ({
  id: 'sec', descricao: 'Mista.', piso: false, semanticText: SEMANTICA, instrucoes: 'INSTR-OK',
  tools: [tool('ver'), tool('ler_admin', { requires: ['admin'] }), tool('gravar_admin', { effect: 'write', requires: ['admin'] })],
});
const capSecreta = () => ({
  id: 'sec', descricao: 'Secreta.', piso: false, semanticText: SEMANTICA, instrucoes: 'INSTR-SECRETA', requires: ['admin'],
  tools: [tool('ler_segredo'), tool('gravar_segredo', { effect: 'write' })],
});

const vistoPeloJev = [];
const rodarGuloso = async ({ espaco, carregar, executar }) => {
  const rastro = [];
  const carregadas = [];
  const funcoes = [...espaco.funcoes];
  for (const c of espaco.candidatas) { carregadas.push(c.id); funcoes.push(...await carregar(c.id)); }
  vistoPeloJev.push(funcoes.map((f) => f.nome));
  for (const f of funcoes) {
    try { await executar(f, {}, undefined); rastro.push({ fn: f.nome, capacidade: f.capacidade }); }
    catch (e) { rastro.push({ fn: f.nome, capacidade: f.capacidade, erro: String(e.message) }); }
  }
  return { estado: 'pronto', rastro, carregadas, passos: [], ms: 1, intencao: { vale: true, confianca: 0.9 } };
};

// O que o modelo lê: o system, a mensagem do turno, o histórico e as mensagens de cada volta. O array `tools` da requisição
// (nome e descrição curta de cada tool registrada, inclusive as negadas; a chamada é barrada na execução) fica de fora: não é manual.
const lidoPeloModelo = (t, visto) => [
  t.payload.system, t.payload.mensagemDoTurno ?? '', JSON.stringify(t.historico ?? ''),
  ...visto.requests.map((r) => JSON.stringify(r.messages)),
].join('\n');
const achados = (texto) => [...new Set(texto.match(/MANUAL-[a-z_]+|INSTR-[A-Z]+|DADO-[a-z_]+/g) ?? [])];
const loop = () => ({ rodar: rodarGuloso, paramsDe: () => [], corteHistorico: 0.7 });

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo} (1): requires só na função, capacidade ativada pela semântica: o Jev não executa a negada nem o modelo lê o manual`, async () => {
    executadas.length = 0; vistoPeloJev.length = 0;
    const { o, visto } = montarConhecimento({ protocolo, capacidades: [BASE, capMista()], extra: { can, loop: loop() } });
    const t = await o.executarTurno({ texto: SEMANTICA, ctx: { admin: false } });
    await o.fechar();
    assert.ok(executadas.includes('ver'), 'controle: a função liberada executa (o loop rodou)');
    assert.deepEqual(executadas.filter((n) => n.endsWith('_admin')), [], 'nenhuma função negada executa');
    assert.ok(!vistoPeloJev.flat().some((n) => n.endsWith('_admin')), 'o espaço do Jev não traz a função negada');
    const lido = achados(lidoPeloModelo(t, visto));
    assert.deepEqual(lido.filter((x) => /_admin$/.test(x)), [], 'nada da função negada chega ao modelo');
  });

  test(`${protocolo} (2): requires na capacidade, que só entra pela intencaoAnterior: nada executa nem aparece`, async () => {
    executadas.length = 0; vistoPeloJev.length = 0;
    const { o, visto } = montarConhecimento({ protocolo, capacidades: [BASE, capSecreta()], extra: { can, loop: loop() } });
    const intencaoAnterior = [{ funcao: 'sec__gravar_segredo', capacidade: 'sec', tool: 'gravar_segredo', effect: 'write' }];
    const t = await o.executarTurno({ texto: 'bom dia', ctx: { admin: false }, intencaoAnterior });
    await o.fechar();
    assert.deepEqual(executadas.filter((n) => n.endsWith('_segredo')), [], 'nada da capacidade negada executa');
    assert.ok(!vistoPeloJev.flat().some((n) => n.endsWith('_segredo')), 'o espaço do Jev não traz a capacidade negada');
    assert.deepEqual(achados(lidoPeloModelo(t, visto)).filter((x) => /segredo|SECRETA/i.test(x)), [], 'manual, instrução e dado da capacidade negada não chegam ao modelo');
  });

  test(`${protocolo} (3): intenção de um turno em que o can liberava, agora revogado: nada negado executa nem aparece`, async () => {
    const { o, visto } = montarConhecimento({ protocolo, capacidades: [BASE, capSecreta()], extra: { can, loop: loop() } });
    const intencaoAnterior = [{ funcao: 'sec__gravar_segredo', capacidade: 'sec', tool: 'gravar_segredo', effect: 'write' }];
    executadas.length = 0; vistoPeloJev.length = 0;
    const t1 = await o.executarTurno({ texto: SEMANTICA, ctx: { admin: true } });
    assert.ok(executadas.includes('ler_segredo'), 'controle: com o can liberando, o loop executa');
    executadas.length = 0; vistoPeloJev.length = 0; visto.requests.length = 0;
    const t2 = await o.executarTurno({ texto: SEMANTICA, ctx: { admin: false }, estado: t1.estado, historico: t1.historico, intencaoAnterior });
    await o.fechar();
    assert.deepEqual(executadas, [], 'revogado: nada da capacidade executa');
    assert.deepEqual(achados(lidoPeloModelo(t2, visto)).filter((x) => /segredo|SECRETA/i.test(x)), [], 'o que estava acumulado no system não volta nem o manual aparece');
  });
}

for (const protocolo of PROTOCOLOS) {
  for (const modo of ['acompanha', 'view']) {
    test(`${protocolo} (4, ${modo}): sem loop, acompanhante negado não tem o manual no system`, async () => {
      const ver = tool('ver', { fixa: true, ...(modo === 'acompanha' ? { acompanha: ['oculta'] } : {}) });
      const oculta = tool('oculta', { requires: ['admin'], ...(modo === 'view' ? { view: { exibir: 'auto' } } : {}) });
      const sec = { id: 'sec', descricao: 'Mista.', piso: false, semanticText: SEMANTICA, instrucoes: 'INSTR-OK', tools: [ver, oculta] };
      const { o, visto } = montarConhecimento({ protocolo, capacidades: [BASE, sec], extra: { can } });
      const negado = await o.executarTurno({ texto: SEMANTICA, ctx: { admin: false } });
      const lidoNegado = lidoPeloModelo(negado, visto);
      assert.match(lidoNegado, /MANUAL-ver/, 'controle: o manual da função liberada chega');
      assert.doesNotMatch(lidoNegado, /MANUAL-oculta/, 'o manual da acompanhante negada não chega');
      visto.requests.length = 0;
      const liberado = await o.executarTurno({ texto: SEMANTICA, ctx: { admin: true } });
      await o.fechar();
      assert.match(lidoPeloModelo(liberado, visto), /MANUAL-oculta/, 'controle: com o can liberando, a acompanhante chega');
    });
  }
}
