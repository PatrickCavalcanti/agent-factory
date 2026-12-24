import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { rodarLoop } from '../../decisoes/src/loop/index.js';

const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Um turno com o motor real e uma ação autorizada que leva `demoraMs`. */
async function turno({ demoraMs = 700, responder = () => '{"ok":true}', esperaMs = 150, comAdiar = true }) {
  const requests = [], chamadas = [], terminadas = [], usos = [];
  let execucoes = 0;
  const orq = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Teste.</identidade>' }],
    capacidades: [{
      id: 'mcp-ha', descricao: 'HA', piso: false, preExecucao: true, prefixarTools: true, semanticText: 'DOC_HA ligar luz',
      tools: [{ name: 'turnon', description: 'liga', effect: 'write', inputSchema: { type: 'object', properties: {} }, schema: z.object({}).passthrough(),
        handler: async () => { execucoes += 1; await espera(demoraMs); return responder(); } }],
    }],
    embedder: { modelSlug: 'fake-test-v1', async embed() { return [1, 0]; } },
    protocolo: 'envelope', protocoloOpts: { headless: true },
    provider: () => ({ name: 'fake', model: 'fake-1',
      capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
      async generate(request) { requests.push(request); return { text: JSON.stringify({ blocos: [{ chat: 'ok', comandos: [] }] }), stopReason: 'completed' }; },
    }),
    decorarTool: (_n, d) => d,
    aoChamada: (c) => chamadas.push(c),
    loop: {
      autorizacoes: async () => [{ id: 'a1', capacidade: 'mcp-ha', funcao: 'turnon', args: { area: 'sala' }, rotulo: 'ligar luz', esperaMs }],
      aoUsarAutorizacao: (id) => usos.push(id),
      ...(comAdiar ? { aoTerminarAdiada: (f) => terminadas.push(f) } : {}),
      paramsDe: async () => [],
      rodar: (e) => rodarLoop({ ...e, orcamento: { prazoTotalMs: 400, prazoPassoMs: 200 }, cliente: { async decidir() {
        return { answers: { acao: { choice: 'autorizada_a1', confidence: 0.95, probabilities: { autorizada_a1: 0.95 } }, mais: { choice: 'nao', confidence: 0.99 } }, ms: 1 };
      } } }),
    },
  });
  try {
    const saida = await orq.executarTurno({ texto: 'Liga a luz.' });
    const operacoesNoFimDoTurno = structuredClone(saida.operacoes);
    await espera(demoraMs + 100);
    return { saida, operacoesNoFimDoTurno, visto: JSON.stringify(requests[0].messages), chamadas, terminadas, usos, execucoes };
  } finally { await orq.fechar(); }
}

test('ação adiada: bloco EM ANDAMENTO, fase adiada, e o fim só por aoTerminarAdiada', async () => {
  const r = await turno({});
  assert.match(r.visto, /EM ANDAMENTO: a ação foi disparada/);
  assert.doesNotMatch(r.visto, /EFEITO DESCONHECIDO \(/);
  assert.deepEqual(r.chamadas.map((c) => c.fase), ['inicio', 'adiada']);
  assert.equal(r.operacoesNoFimDoTurno[0].emAndamento, true);
  assert.equal(r.operacoesNoFimDoTurno[0].ok, false);
  assert.deepEqual(r.saida.operacoes, r.operacoesNoFimDoTurno);
  assert.equal(r.terminadas.length, 1);
  assert.equal(r.terminadas[0].ok, true);
  assert.equal(r.terminadas[0].adiadaId, r.chamadas[1].adiadaId);
  assert.deepEqual(r.terminadas[0].args, { area: 'sala' });
  assert.deepEqual(r.usos, ['a1']);
  assert.equal(r.execucoes, 1);
});

test('desfecho da adiada: falha confirmada e sem confirmação chegam separadas', async () => {
  const falhou = await turno({ responder: () => ({ ok: false, error: { code: 'nao_achei', message: 'lâmpada não encontrada' } }) });
  assert.equal(falhou.terminadas[0].ok, false);
  assert.equal(falhou.terminadas[0].efeitoDesconhecido, undefined);
  assert.match(falhou.terminadas[0].erro, /lâmpada não encontrada/);
  assert.deepEqual(falhou.usos, []);
  const caiu = await turno({ responder: () => { throw new Error('conexão caiu'); } });
  assert.equal(caiu.terminadas[0].efeitoDesconhecido, true);
});

test('host sem aoTerminarAdiada: tudo como na 0.4.5', async () => {
  const r = await turno({ comAdiar: false });
  assert.match(r.visto, /EFEITO DESCONHECIDO \(prazo da execução\)/);
  assert.equal(r.chamadas.some((c) => c.fase === 'adiada'), false);
  assert.equal(r.saida.loop.rastro[0].emAndamento, undefined);
});
