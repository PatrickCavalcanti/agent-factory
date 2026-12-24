import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { efeitoDaFalha } from '../src/loop-do-turno.js';
import { rodarLoop } from '../../decisoes/src/loop/index.js';

const marca = { ok: false, error: { code: 'tool_error', message: 'caiu', details: { efeito_desconhecido: true } } };
const recusa = (code) => ({ ok: false, error: { code, message: 'x' } });

const TABELA = [
  ['handler lançou', { lancou: true }, 'desconhecido'],
  ['argumento inválido, recusado antes de executar', { resultado: 'Erro: Argumentos invalidos para turnon. x' }, 'nao_ocorreu'],
  ['outro texto Erro:', { resultado: 'Erro: fetch failed Tool: turnon.' }, 'desconhecido'],
  ['ok: false com a marca', { resultado: marca }, 'desconhecido'],
  ['código timeout', { resultado: recusa('timeout') }, 'desconhecido'],
  ['código cancelled', { resultado: recusa('cancelled') }, 'desconhecido'],
  ['código internal', { resultado: recusa('internal') }, 'desconhecido'],
  ['outro ok: false', { resultado: recusa('validation') }, 'nao_ocorreu'],
  ['ok: false sem error', { resultado: { ok: false } }, 'nao_ocorreu'],
  ['isError', { resultado: { isError: true, content: [{ type: 'text', text: 'campo' }] } }, 'nao_ocorreu'],
  ['objeto sem falha reconhecível', { resultado: { qualquer: 1 } }, 'desconhecido'],
  ['texto que não é JSON', { resultado: 'algo deu errado' }, 'desconhecido'],
  ['sem retorno', {}, 'desconhecido'],
];

for (const [nome, falha, esperado] of TABELA) {
  test(`efeitoDaFalha: ${nome} -> ${esperado}`, () => {
    assert.equal(efeitoDaFalha(falha), esperado);
    if (falha.resultado && typeof falha.resultado === 'object') {
      assert.equal(efeitoDaFalha({ ...falha, resultado: JSON.stringify(falha.resultado) }), esperado);
    }
  });
}

const autorizacao = { id: 'a1', capacidade: 'mcp-home-assistant', funcao: 'turnon', args: {}, rotulo: 'ligar luz' };

/** Um turno em que o loop executa UMA vez a função `turnon`, autorizada ou de leitura. */
async function turno({ handler, leitura = false, can, ctx = { sessionId: 's1' }, executar, orcamento }) {
  const requests = [];
  const chamadas = [];
  const visto = {};
  const orq = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Teste.</identidade>' }],
    capacidades: [{
      id: 'mcp-home-assistant', descricao: 'HA', piso: false, preExecucao: true, prefixarTools: true,
      semanticText: 'DOC_HA ligar luz',
      tools: [{
        name: 'turnon', description: 'liga', effect: leitura ? 'read' : 'write', requires: 'ligar',
        inputSchema: { type: 'object', properties: {} }, schema: z.object({}).passthrough(), handler,
      }],
    }],
    embedder: { modelSlug: 'fake-test-v1', async embed(texto) { return texto.includes('DOC_HA') || texto.includes('MARCADOR') ? [1, 0] : [0, 0]; } },
    protocolo: 'envelope', protocoloOpts: { headless: true },
    provider: () => ({
      name: 'fake', model: 'fake-1',
      capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
      async generate(request) { requests.push(request); return { text: JSON.stringify({ blocos: [{ chat: 'ok', comandos: [] }] }), stopReason: 'completed' }; },
    }),
    decorarTool: (_n, d) => d,
    aoChamada: (c) => chamadas.push(c),
    ...(can ? { can } : {}),
    loop: {
      autorizacoes: async () => (leitura ? [] : [autorizacao]),
      aoUsarAutorizacao: async () => {},
      paramsDe: async () => [],
      rodar: (e) => {
        const fn = e.espaco.funcoes[0];
        const cliente = {
          async decidir() {
            const acao = visto.decidiu ? 'pronto' : fn.nome;
            visto.decidiu = true;
            return { answers: { acao: { choice: acao, confidence: 0.95, probabilities: { [acao]: 0.95 } }, mais: { choice: 'sim', confidence: 0.99 }, manda_agora: { noul: 0.95 }, pede_a_mais: { noul: 0.1 } }, ms: 1 };
          },
        };
        return rodarLoop({
          ...e,
          cliente,
          ...(orcamento ? { orcamento } : {}),
          executar: async (f, args, signal) => {
            visto.sinalDoLoop = signal;
            try { return await (executar ?? e.executar)(f, args, signal, e.executar); } catch (erro) { visto.rejeicao = erro; throw erro; }
          },
        });
      },
    },
  });
  try {
    const saida = await orq.executarTurno({ texto: 'MARCADOR Liga a luz.', ctx });
    return {
      saida, ...visto,
      modelo: JSON.stringify(requests[0]?.messages ?? []),
      fim: chamadas.find((c) => c.fase === 'fim' && c.origem === 'jev'),
    };
  } finally { await orq.fechar(); }
}

function assertDesconhecida(r, motivo) {
  assert.equal(r.rejeicao.message, motivo);
  assert.equal(r.rejeicao.falhaConfirmada, undefined);
  assert.equal(r.fim.efeitoDesconhecido, true);
  assert.equal(r.fim.erro, `efeito desconhecido — ${motivo}`);
  assert.equal(r.saida.operacoes[0].efeitoDesconhecido, true);
  assert.equal(r.saida.operacoes[0].erro, `efeito desconhecido — ${motivo}`);
  assert.equal(r.saida.loop.rastro[0].efeitoDesconhecido, true);
  assert.ok(r.modelo.includes(`EFEITO DESCONHECIDO (${motivo})`), r.modelo);
  assert.doesNotMatch(r.modelo, /FALHOU \(confirmado\)/);
}

function assertConfirmada(r, motivo) {
  assert.equal(r.rejeicao.message, motivo);
  assert.equal(r.rejeicao.falhaConfirmada, true);
  assert.equal(r.fim.efeitoDesconhecido, undefined);
  assert.equal(r.fim.erro, motivo);
  assert.equal(r.saida.operacoes[0].efeitoDesconhecido, undefined);
  assert.equal(r.saida.loop.rastro[0].efeitoDesconhecido, undefined);
  assert.ok(r.modelo.includes(`FALHOU (confirmado): ${motivo}`), r.modelo);
}

test('escrita cujo handler lança: efeito desconhecido, com o motivo', async () => {
  assertDesconhecida(await turno({ handler: async () => { throw new Error('fetch failed'); } }), 'fetch failed');
});

test('escrita cujo retorno traz a marca: efeito desconhecido', async () => {
  assertDesconhecida(await turno({ handler: async () => JSON.stringify(marca) }), 'caiu');
});

test('escrita que devolve Erro: em texto, sem a marca: efeito desconhecido', async () => {
  assertDesconhecida(await turno({ handler: async () => 'Erro: fetch failed' }), 'Erro: fetch failed');
});

test('handler que lança sem texto nunca vira sucesso', async () => {
  assertDesconhecida(await turno({ handler: () => Promise.reject('') }), 'erro sem mensagem');
});

test('escrita que responde isError: falha confirmada', async () => {
  assertConfirmada(await turno({ handler: async () => ({ isError: true, content: [{ type: 'text', text: 'campo' }] }) }), 'campo');
});

test('can que nega na hora de executar: falha confirmada, sem chamar o handler', async () => {
  let chamou = false;
  let negar = false;
  const r = await turno({
    handler: async () => { chamou = true; return '{}'; },
    can: (requires) => !(negar && requires === 'ligar'),
    executar: (f, args, signal, original) => { negar = true; return original(f, args, signal); },
  });

  assert.equal(chamou, false);
  assert.equal(r.rejeicao.message, 'permissão negada');
  assert.equal(r.rejeicao.falhaConfirmada, true);
  assert.equal(r.saida.loop.rastro[0].efeitoDesconhecido, undefined);
});

test('o handler recebe o sinal do loop, mesmo que o ctx do turno traga outro', async () => {
  const doHost = new AbortController().signal;
  let recebido;
  const r = await turno({
    ctx: { sessionId: 's1', signal: doHost, abortSignal: doHost },
    handler: async (_args, toolCtx) => { recebido = toolCtx; return '{"ok":true}'; },
  });

  assert.ok(r.sinalDoLoop);
  assert.equal(recebido.signal, r.sinalDoLoop);
  assert.equal(recebido.abortSignal, r.sinalDoLoop);
});

test('leitura que lança: falha comum, sem a marca', async () => {
  const r = await turno({ leitura: true, handler: async () => { throw new Error('fetch failed'); } });

  assert.equal(r.fim.erro, 'fetch failed');
  assert.equal(r.fim.efeitoDesconhecido, undefined);
  assert.equal(r.saida.operacoes[0].efeitoDesconhecido, undefined);
  assert.equal(r.saida.loop.rastro[0].efeitoDesconhecido, undefined);
  assert.match(r.modelo, /— falhou: fetch failed/);
  assert.doesNotMatch(r.modelo, /EFEITO DESCONHECIDO/);
});

test('leitura: o handler recebe o sinal do loop, e ele é abortado no prazo', async () => {
  const doHost = new AbortController().signal;
  let recebido;
  const r = await turno({
    leitura: true,
    ctx: { sessionId: 's1', signal: doHost, abortSignal: doHost },
    orcamento: { prazoTotalMs: 600, prazoPassoMs: 300 },
    handler: (_args, toolCtx) => { recebido = toolCtx; return new Promise(() => {}); },
  });

  assert.equal(r.saida.loop.rastro[0].erro, 'prazo da execução');
  assert.equal(recebido.signal, r.sinalDoLoop);
  assert.equal(recebido.abortSignal, r.sinalDoLoop);
  assert.equal(recebido.signal.aborted, true);
});
