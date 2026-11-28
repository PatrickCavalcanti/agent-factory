// Apoio dos testes da capacidade de conhecimento (não é teste: o nome não termina em `.test.js`).
// Provider falso nos três protocolos (nativo, envelope e fence), embedder por palavras e o estado inicial.
import { criarOrquestrador } from '../src/index.js';
import { systemVazio } from '../src/prompt-builder.js';

export const ESTADO_KAIROS_VAZIO = { loadedProviders: [], consciousTools: [], hydratedTools: [], loadedSkills: [], recentUse: [] };
export const ESTADO_INICIAL = { system: systemVazio(), turno: 0, kairos: ESTADO_KAIROS_VAZIO };
export const PROTOCOLOS = ['envelope', 'fence', 'nativo'];
export const TEXTO_DO_TURNO = 'preciso de um formulario de cadastro';

export function embedderPalavras() {
  const dim = 64;
  const hash = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % dim; };
  return {
    modelSlug: 'fake-test-v1',
    async embed(texto) {
      const v = new Array(dim).fill(0);
      for (const palavra of texto.toLowerCase().split(/[^a-zà-ú0-9]+/).filter(Boolean)) v[hash(palavra)] += 1;
      const norma = Math.hypot(...v) || 1;
      return v.map((x) => x / norma);
    },
  };
}

const envelope = (chat, comandos = []) => JSON.stringify({
  blocos: [{ chat, comandos: comandos.map((c) => ({ tool: c.tool, args: JSON.stringify(c.args) })) }],
});

/**
 * Provider falso. `roteiro` = uma lista de listas de comandos `{ tool, args }`: a chamada `i` do modelo emite os
 * comandos `roteiro[i]` (ausente ou vazio = encerra o turno). `visto` guarda o que o modelo leu em cada volta
 * (`visto.voltas[i]` = as mensagens que não são do system, juntas; `visto.sistemas[i]` = as do system, juntas) e `visto.requests` as requisições inteiras.
 */
export function provedorFalso(protocolo, roteiro) {
  const visto = { voltas: [], sistemas: [], requests: [], get depois() { return this.voltas[1] ?? ''; }, get sistemaDepois() { return this.sistemas[1] ?? ''; } };
  const nativo = protocolo === 'nativo';
  let n = 0;
  const provider = () => ({
    name: 'fake', model: 'f',
    capabilities: {
      streaming: false, usage: false, cancellation: false, structuredOutput: true,
      nativeTools: nativo, backgroundRuns: false, preferredToolProtocol: nativo ? 'provider_native' : 'command_fence',
    },
    async generate(req) {
      const i = n; n += 1;
      visto.requests.push(req);
      const doSistema = (m) => m.role === 'system' || m.role === 'developer';
      visto.voltas.push(req.messages.filter((m) => !doSistema(m)).map((m) => String(m.content)).join('\n'));
      visto.sistemas.push(req.messages.filter(doSistema).map((m) => String(m.content)).join('\n'));
      const cmds = roteiro[i] ?? [];
      if (nativo) {
        return cmds.length
          ? { text: '', stopReason: 'tool_calls', toolCalls: cmds.map((c, k) => ({ id: `t${i}_${k}`, toolName: c.tool, args: c.args })) }
          : { text: 'fim', stopReason: 'completed' };
      }
      if (protocolo === 'fence') {
        return { text: cmds.length ? cmds.map((c) => '```command\n' + JSON.stringify({ type: c.tool, args: c.args }) + '\n```').join('\n') : 'fim', stopReason: 'completed' };
      }
      return { text: envelope(cmds.length ? 'x' : 'fim', cmds), stopReason: 'completed' };
    },
  });
  return { provider, visto };
}

export function montarConhecimento({ protocolo = 'envelope', roteiro = [], capacidades, extra = {} }) {
  const { provider, visto } = provedorFalso(protocolo, roteiro);
  const o = criarOrquestrador({
    base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente.</identidade>' }],
    capacidades,
    embedder: embedderPalavras(),
    protocolo,
    ...(protocolo === 'envelope' ? { protocoloOpts: { headless: true } } : {}),
    provider,
    decorarTool: (n, d) => d,
    ...extra,
  });
  return { o, visto };
}

/** Dois turnos seguidos (o 2º com o estado e o histórico do 1º) — o que "turno seguinte" quer dizer nos testes. */
export async function doisTurnos(o, { texto1 = TEXTO_DO_TURNO, texto2 = 'e agora o relatorio do mes' } = {}) {
  const t1 = await o.executarTurno({ texto: texto1, estado: ESTADO_INICIAL, ctx: {} });
  const t2 = await o.executarTurno({ texto: texto2, estado: t1.estado, historico: t1.historico, ctx: {} });
  return { t1, t2 };
}

export const vezes = (texto, trecho) => texto.split(trecho).length - 1;
