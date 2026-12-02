import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { ESTADO_INICIAL, montarConhecimento, PROTOCOLOS } from './helpers-conhecimento.js';

/**
 * 0.4.3, `usoInformadoPeloHost`: o host diz ao fim do turno o que ele sabe que o turno usou (no Ariadne, a regra que o modelo
 * leu e aplicou ao escrever; o protocolo `nativo` não tem `_contribuicoes_usadas`). Conta como uso no registro do despejo,
 * com a regra do uso por `load_capability`: o item da cauda informado sobe ao system no turno seguinte. Só vale o que estava
 * ao alcance do modelo (system ou cauda) e o `can` do host permite; o resto vai a `renderErrors` e o turno segue.
 */

const SEMANTICA = 'formulario cadastro zap contato conversa';
const item = (id, texto, extra = {}) => ({ id, titulo: id, resumo: `resumo de ${id}`, texto, ...extra });
const tool = (name) => ({ name, description: `Faz ${name}.`, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({}), fixa: false });
// A semântica traz o item na cauda quando o texto do turno casa (embedder por palavras).
const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes de cadastro.', semanticText: SEMANTICA,
  instrucoes: 'TEXTO-BASE',
  itens: [item('a', 'DOC-A', { semanticText: SEMANTICA }), item('b', 'DOC-B')],
};
const AGENDA = { id: 'agenda', piso: false, descricao: 'Agenda.', semanticText: 'zzz agenda nunca casa', tools: [tool('listar')] };
const ZAP = { id: 'zap', piso: false, descricao: 'Zap.', semanticText: SEMANTICA, tools: [{ ...tool('enviar'), semanticText: SEMANTICA }] };
const SEGREDO = { id: 'segredo', piso: false, descricao: 'Segredo.', semanticText: 'zzz segredo nunca casa', requires: ['admin'], tools: [tool('ler')] };
const SEM_RELACAO = 'conversa qualquer sem relacao com nada';

async function doisTurnosCom({ uso, can, capacidades = [AGENDA, GUIA], protocolo = 'nativo', despejo = { cauda: true, despejo: true, x: 2, pausaMin: 0 } }) {
  const { o } = montarConhecimento({
    protocolo, capacidades,
    extra: { ...(despejo ? { despejo } : {}), ...(uso ? { usoInformadoPeloHost: uso } : {}), ...(can ? { can } : {}) },
  });
  const t1 = await o.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {}, medidasDoCache: { ultimaChamadaEm: Date.now() - 60_000 } });
  const t2 = await o.executarTurno({ texto: SEM_RELACAO, estado: t1.estado, historico: t1.historico, ctx: {}, medidasDoCache: { ultimaChamadaEm: Date.now() - 60_000 } });
  await o.fechar();
  return { t1, t2 };
}

test('base: sem o campo, o item da cauda que ninguém usou não sobe ao system', async () => {
  const { t1, t2 } = await doisTurnosCom({});
  assert.ok(t1.despejo.caudaFuncoes.includes('guia/tool/a'), `o item chegou pela semântica: ${JSON.stringify(t1.despejo.caudaFuncoes)}`);
  assert.doesNotMatch(t2.payload.system, /DOC-A/);
});

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: item da cauda informado como usado sobe ao system no turno seguinte e entra no registro de uso`, async () => {
    let recebido;
    const { t1, t2 } = await doisTurnosCom({ protocolo, uso: (ctx, turno) => { recebido ??= turno; return ['guia/a']; } });
    assert.equal(recebido.numero, 0);
    assert.ok(Array.isArray(recebido.operacoes));
    assert.deepEqual(t1.renderErrors.filter((e) => e.ref === 'usoInformadoPeloHost'), []);
    assert.match(t2.payload.system, /DOC-A/, 'o informado subiu');
    assert.doesNotMatch(t2.payload.system, /DOC-B/, 'o não informado ficou fora');
    assert.ok(t1.estado.despejo.itens['guia/tool/a']?.ultimoUso !== undefined && t1.estado.despejo.itens['guia/tool/a'].ultimoUso !== null, 'entrou no registro de uso');
  });
}

test('a capacidade de ação da cauda informada como usada sobe ao system no turno seguinte; sem a informação, some', async () => {
  const sem = await doisTurnosCom({ capacidades: [AGENDA, ZAP] });
  assert.ok(sem.t1.despejo.cauda.includes('zap'), 'a semântica a trouxe na cauda');
  assert.doesNotMatch(sem.t2.payload.system, /Faz enviar/);
  const com = await doisTurnosCom({ capacidades: [AGENDA, ZAP], uso: () => ['zap'] });
  assert.deepEqual(com.t1.renderErrors.filter((e) => e.ref === 'usoInformadoPeloHost'), []);
  assert.match(com.t2.payload.system, /Faz enviar/);
});

test('referência fora do alcance (não está no system nem na cauda) é ignorada com renderError e o turno segue', async () => {
  const { t1, t2 } = await doisTurnosCom({ uso: () => ['guia/a', 'agenda'] });
  const erros = t1.renderErrors.filter((e) => e.ref === 'usoInformadoPeloHost');
  assert.equal(erros.length, 1);
  assert.match(erros[0].error, /fora do alcance.*agenda/);
  assert.match(t2.payload.system, /DOC-A/, 'a válida contou');
  assert.doesNotMatch(t2.payload.system, /Faz listar/);
});

test('referência desconhecida, mal escrita, lista que não é lista e função que lança vão a renderErrors', async () => {
  const a = await doisTurnosCom({ uso: () => ['nao-existe', 'guia/zzz', 'a/b/c', 7] });
  assert.equal(a.t1.renderErrors.filter((e) => e.ref === 'usoInformadoPeloHost').length, 4);
  const b = await doisTurnosCom({ uso: () => 'guia/a' });
  assert.match(b.t1.renderErrors.find((e) => e.ref === 'usoInformadoPeloHost').error, /não é uma lista/);
  const c = await doisTurnosCom({ uso: () => { throw new Error('quebrou'); } });
  assert.match(c.t1.renderErrors.find((e) => e.ref === 'usoInformadoPeloHost').error, /quebrou/);
  assert.doesNotMatch(c.t2.payload.system, /DOC-A/);
  const d = await doisTurnosCom({ uso: async () => { throw new Error('assíncrono'); } });
  assert.match(d.t1.renderErrors.find((e) => e.ref === 'usoInformadoPeloHost').error, /assíncrono/);
});

test('o que o `can` do host nega não conta', async () => {
  const { t1, t2 } = await doisTurnosCom({
    capacidades: [AGENDA, GUIA, SEGREDO],
    can: (requires) => !(requires ?? []).includes('admin'),
    uso: () => ['segredo', 'guia/a'],
  });
  const erros = t1.renderErrors.filter((e) => e.ref === 'usoInformadoPeloHost');
  assert.equal(erros.length, 1);
  assert.match(erros[0].error, /segredo/);
  assert.match(t2.payload.system, /DOC-A/);
  assert.doesNotMatch(t2.payload.system, /Faz ler/);
});

test('sem despejo o campo não tem efeito e não é chamado', async () => {
  let chamou = false;
  await doisTurnosCom({ despejo: false, uso: () => { chamou = true; return ['guia/a']; } });
  assert.equal(chamou, false);
});

test('R19: valor que não é função recusa a montagem', async () => {
  const { o } = montarConhecimento({ protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { usoInformadoPeloHost: ['guia/a'] } });
  await assert.rejects(o.executarTurno({ texto: SEM_RELACAO, estado: ESTADO_INICIAL, ctx: {} }), /R19/);
});

test('aoMontar traz a cauda do turno com o despejo ligado, para o host devolver só o que o turno recebeu; sem despejo, não traz', async () => {
  const montagens = [];
  const { o } = montarConhecimento({
    protocolo: 'nativo', capacidades: [AGENDA, GUIA],
    extra: { despejo: { cauda: true, despejo: true, x: 2, pausaMin: 0 }, aoMontar: (m) => montagens.push(m) },
  });
  await o.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {} });
  await o.fechar();
  const cauda = montagens.at(-1).cauda;
  assert.ok(Array.isArray(cauda), 'a cauda veio');
  const refs = cauda.flatMap((c) => c.funcoes.filter((f) => f.temManual).map((f) => f.ref));
  assert.ok(refs.includes('guia/tool/a'), `o item da semântica está na cauda: ${JSON.stringify(refs)}`);

  const semDespejo = [];
  const { o: o2 } = montarConhecimento({ protocolo: 'nativo', capacidades: [AGENDA, GUIA], extra: { aoMontar: (m) => semDespejo.push(m) } });
  await o2.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {} });
  await o2.fechar();
  assert.equal(semDespejo.at(-1).cauda, undefined);
});

test('turno cancelado não lê o uso informado', async () => {
  const controlador = new AbortController();
  let chamadas = 0;
  const provider = () => ({
    name: 'fake', model: 'f',
    capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: true, backgroundRuns: false, preferredToolProtocol: 'provider_native' },
    async generate() { controlador.abort(); await new Promise((r) => setTimeout(r, 20)); return { text: 'fim', stopReason: 'completed' }; },
  });
  const { o } = montarConhecimento({
    protocolo: 'nativo', capacidades: [AGENDA, GUIA],
    extra: { provider, despejo: { cauda: true, despejo: true, x: 2, pausaMin: 0 }, usoInformadoPeloHost: () => { chamadas += 1; return ['guia/a']; } },
  });
  const t1 = await o.executarTurno({ texto: SEMANTICA, estado: ESTADO_INICIAL, ctx: {}, abortSignal: controlador.signal });
  await o.fechar();
  assert.equal(t1.resultado?.type ?? t1.type, 'cancelled');
  assert.equal(chamadas, 0);
});
