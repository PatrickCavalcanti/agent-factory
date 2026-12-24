import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { rodarLoop } from '../../decisoes/src/loop/index.js';

// Cancelar enquanto a resposta ainda é preparada: a ação não roda, nem pelo decisor nem pelo modelo.
const AUTORIZACAO = { id: 'a1', capacidade: 'casa', funcao: 'ligar', args: {}, rotulo: 'ligar luz' };

async function turno(momento, { peloDecisor = false } = {}) {
  const controlador = new AbortController();
  const conta = { modelo: 0, handler: 0, passouPor: [] };
  const passar = (nome) => { conta.passouPor.push(nome); if (nome === momento) controlador.abort('user-cancelled'); };
  const orq = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Teste.</identidade>' }],
    capacidades: [{
      id: 'casa', descricao: 'Casa', piso: false, preExecucao: true, prefixarTools: true, semanticText: 'DOC_CASA ligar luz',
      tools: [{
        name: 'ligar', description: 'liga', effect: 'write', fixa: true, inputSchema: { type: 'object', properties: {} }, schema: z.object({}).passthrough(),
        handler: async () => { conta.handler += 1; return '{"ok":true}'; },
      }],
    }],
    embedder: {
      modelSlug: 'fake-test-v1',
      async embed(texto) {
        if (texto.includes('MARCADOR')) passar('ranking');
        return texto.includes('DOC_CASA') || texto.includes('MARCADOR') ? [1, 0] : [0, 0];
      },
    },
    protocolo: 'envelope', protocoloOpts: { headless: true },
    provider: () => ({
      name: 'fake', model: 'fake-1',
      capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: false, backgroundRuns: false, preferredToolProtocol: 'command_fence' },
      async generate() {
        conta.modelo += 1;
        const comandos = conta.modelo === 1 && !peloDecisor ? [{ tool: 'casa__ligar', args: '{}' }] : [];
        return { text: JSON.stringify({ blocos: [{ chat: 'ok', comandos }] }), stopReason: 'completed' };
      },
    }),
    decorarTool: (_n, d) => d,
    aoMontar: () => passar('montagem'),
    aoChamada: (c) => { if (c.fase === 'inicio') passar(`inicio-${c.origem ?? 'modelo'}`); },
    loop: {
      autorizacoes: async () => { passar('autorizacoes'); return [AUTORIZACAO]; },
      paramsDe: async () => [],
      rodar: (e) => rodarLoop({
        ...e,
        cliente: {
          async decidir() {
            passar('decisor');
            const acao = momento === 'montagem' || (momento === null && !peloDecisor) ? 'pronto' : e.espaco.funcoes[0].nome;
            return { answers: { acao: { choice: acao, confidence: 0.95, probabilities: { [acao]: 0.95 } }, mais: { choice: 'nao', confidence: 0.99 }, manda_agora: { noul: 0.95 }, pede_a_mais: { noul: 0.1 } }, ms: 1 };
          },
        },
      }),
    },
  });
  if (momento === 'antes') controlador.abort('user-cancelled');
  try {
    const saida = await orq.executarTurno({ texto: 'MARCADOR liga a luz', ctx: { sessionId: 's1' }, abortSignal: controlador.signal });
    return { saida, ...conta };
  } finally { await orq.fechar(); }
}

test('controle: sem cancelar, o modelo é chamado e a ação roda', async () => {
  const r = await turno(null);
  assert.equal(r.handler, 1);
  assert.equal(r.modelo, 2);
});

test('controle: sem cancelar, a ação roda também pelo decisor', async () => {
  const r = await turno(null, { peloDecisor: true });
  assert.equal(r.handler, 1);
  assert.equal(r.modelo, 1);
});

for (const momento of ['antes', 'ranking', 'autorizacoes', 'decisor', 'montagem']) {
  test(`cancelar em "${momento}": nem o modelo nem a ação rodam, e o turno devolve a forma de sempre`, async () => {
    const r = await turno(momento);
    if (momento !== 'antes') assert.ok(r.passouPor.includes(momento), `não passou por ${momento}`);
    assert.equal(r.handler, 0);
    assert.equal(r.modelo, 0);
    assert.equal(r.saida.texto, '');
    assert.ok(r.saida.estado);
    assert.ok(Array.isArray(r.saida.historico));
    assert.deepEqual(r.saida.operacoes, []);
  });
}

test('cancelar no aviso de início da ação escolhida pelo decisor: ela não roda, e não fica como efeito desconhecido', async () => {
  const r = await turno('inicio-jev');
  assert.ok(r.passouPor.includes('inicio-jev'));
  assert.equal(r.handler, 0);
  assert.equal(r.modelo, 0);
  assert.equal(r.saida.operacoes[0].ok, false);
  assert.equal(r.saida.operacoes[0].efeitoDesconhecido, undefined);
});
