import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, PROTOCOLOS, ESTADO_INICIAL, ESTADO_KAIROS_VAZIO } from './helpers-conhecimento.js';

/**
 * A (revisão 2 da Fase 2; existia na 0.3.0): o `can` do host nega o `requires` da CAPACIDADE, e o modelo pede a função
 * pelo nome. O Kairos só confere o `requires` da FUNÇÃO; sem a conferência da fábrica, `load_capability` devolvia as
 * instruções e o manual da capacidade negada e `call_capability` (ou a chamada direta, nos protocolos envelope e fence)
 * EXECUTAVA a função. O que o `can` nega não se lê nem se executa, por nenhum caminho de nome.
 * Cobre também o caso vizinho: a permissão é revogada no meio da sessão e o que já estava acumulado no system sai.
 */

const tool = (name, extra = {}) => ({
  name, description: `Faz ${name}.`, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), ...extra,
});
const BASE = { id: 'base', descricao: 'Piso.', tools: [tool('ler')] };
const can = (requires, ctx) => !requires || !requires.includes('admin') || ctx?.admin === true;
const tudoOQueOModeloLe = (t) => `${t.payload.system}\n${t.payload.mensagemDoTurno ?? ''}\n${JSON.stringify(t.payload.tools ?? '')}`;
const estadoComCarregadas = () => ({ ...ESTADO_INICIAL, kairos: { ...ESTADO_KAIROS_VAZIO, loadedProviders: ['base', 'sec'] } });

for (const protocolo of PROTOCOLOS) {
  for (const cauda of [true, false]) {
    const rotulo = `${protocolo}${cauda ? ' com cauda' : ' sem cauda'}`;

    test(`${rotulo}: capacidade negada pelo can não se carrega nem se executa pelo nome (load_capability, call_capability, chamada direta)`, async () => {
      const executadas = [];
      const abrir = tool('abrir', { fixa: true, description: 'MANUAL-SECRETO abrir', handler: async () => { executadas.push('abrir'); return { ok: 'EXECUTOU' }; } });
      const roteiro = [[
        { tool: 'load_capability', args: { refs: ['sec__abrir', 'sec'] } },
        { tool: 'call_capability', args: { ref: 'sec__abrir', args: {} } },
        { tool: 'call_capability', args: { ref: 'sec/tool/abrir', args: {} } },
        { tool: 'sec__abrir', args: {} },
      ]];
      const { o, visto } = montarConhecimento({
        protocolo, roteiro,
        capacidades: [BASE, { id: 'sec', descricao: 'Secreta.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-SECRETA', requires: ['admin'], tools: [abrir] }],
        extra: { can, despejo: { despejo: cauda, cauda } },
      });
      const t = await o.executarTurno({ texto: 'segredo abrir', estado: estadoComCarregadas(), ctx: {} });
      await o.fechar();
      assert.deepEqual(executadas, [], 'a função da capacidade negada não executa');
      const lido = `${tudoOQueOModeloLe(t)}\n${visto.voltas.join('\n')}`;
      assert.doesNotMatch(lido, /MANUAL-SECRETO|INSTR-SECRETA|EXECUTOU/, 'nada da capacidade negada chega ao modelo');
    });

    test(`${rotulo}: função negada pelo requires da função segue negada pelo nome (controle)`, async () => {
      const executadas = [];
      const abrir = tool('abrir', { fixa: true, requires: ['admin'], description: 'MANUAL-SECRETO abrir', handler: async () => { executadas.push('abrir'); return { ok: 'EXECUTOU' }; } });
      const roteiro = [[
        { tool: 'load_capability', args: { refs: ['sec__abrir'] } },
        { tool: 'call_capability', args: { ref: 'sec__abrir', args: {} } },
        { tool: 'sec__abrir', args: {} },
      ]];
      const { o, visto } = montarConhecimento({
        protocolo, roteiro,
        capacidades: [BASE, { id: 'sec', descricao: 'Mista.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-OK', tools: [tool('ver'), abrir] }],
        extra: { can, despejo: { despejo: cauda, cauda } },
      });
      await o.executarTurno({ texto: 'segredo abrir', estado: estadoComCarregadas(), ctx: {} });
      await o.fechar();
      assert.deepEqual(executadas, []);
      assert.doesNotMatch(visto.voltas.join('\n'), /MANUAL-SECRETO|EXECUTOU/);
    });

    test(`${rotulo}: com a permissão (can liberado) a capacidade carrega e executa como sempre`, async () => {
      const executadas = [];
      const abrir = tool('abrir', { fixa: true, description: 'MANUAL-SECRETO abrir', handler: async () => { executadas.push('abrir'); return { ok: 'EXECUTOU' }; } });
      const roteiro = [[
        { tool: 'load_capability', args: { refs: ['sec__abrir'] } },
        { tool: 'call_capability', args: { ref: 'sec__abrir', args: {} } },
      ]];
      const { o, visto } = montarConhecimento({
        protocolo, roteiro,
        capacidades: [BASE, { id: 'sec', descricao: 'Secreta.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-SECRETA', requires: ['admin'], tools: [abrir] }],
        extra: { can, despejo: { despejo: cauda, cauda } },
      });
      await o.executarTurno({ texto: 'segredo abrir', estado: estadoComCarregadas(), ctx: { admin: true } });
      await o.fechar();
      assert.deepEqual(executadas, ['abrir']);
      assert.match(visto.voltas.join('\n'), /MANUAL-SECRETO/);
    });

    for (const nivel of ['capacidade', 'funcao']) {
      test(`${rotulo}: permissão revogada no meio da sessão (${nivel}): o que já estava no system sai no turno seguinte`, async () => {
        const cap = nivel === 'capacidade'
          ? { id: 'sec', descricao: 'Secreta.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-SECRETA', requires: ['admin'], tools: [tool('abrir', { fixa: true, description: 'MANUAL-SECRETO abrir' })] }
          : { id: 'sec', descricao: 'Mista.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-OK', tools: [tool('ver'), tool('abrir', { fixa: true, requires: ['admin'], description: 'MANUAL-SECRETO abrir' })] };
        const { o } = montarConhecimento({ protocolo, capacidades: [BASE, cap], extra: { can, despejo: { despejo: cauda, cauda } } });
        let estado = estadoComCarregadas();
        let historico;
        const lidos = [];
        for (let i = 0; i < 3; i += 1) {
          const t = await o.executarTurno({ texto: `segredo abrir ${i}`, estado, historico, ctx: { admin: i === 0 } });
          lidos.push(tudoOQueOModeloLe(t));
          estado = t.estado; historico = t.historico;
        }
        await o.fechar();
        assert.match(lidos[0], /MANUAL-SECRETO/, 'com a permissão o manual está no turno 0 (controle)');
        assert.doesNotMatch(lidos[1], /MANUAL-SECRETO/, 'revogada, sai no turno seguinte');
        assert.doesNotMatch(lidos[2], /MANUAL-SECRETO/, 'e continua fora');
        if (nivel === 'capacidade') {
          assert.doesNotMatch(lidos[1], /INSTR-SECRETA/, 'as instruções da capacidade também saem');
          assert.doesNotMatch(lidos[2], /INSTR-SECRETA/);
        }
      });
    }
  }
}
