import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { criarOrquestrador } from '../src/index.js';
import { systemVazio } from '../src/prompt-builder.js';

/**
 * Compatibilidade de quem NÃO usa capacidade de conhecimento (M2, revisão da Fase 1; spec §5.4: "host sem
 * conhecimento não muda um byte").
 *
 * Roda um host só de ação por uma matriz — protocolo (nativo, envelope, fence) × variante de configuração (básico,
 * índice de capacidades, system volátil, carga por chave + volátil, despejo com cauda) × o que o modelo pede (nada,
 * uma função, uma capacidade pelo id) — e compara, com valores GRAVADOS, o resumo (sha256) de: o system, as
 * mensagens, as requisições ao provider (ferramentas e mensagens, volta a volta), os retornos de ferramenta, os
 * `renderErrors`, os eventos e o estado do fim do turno.
 *
 * Os valores gravados em `compat-sem-conhecimento.snapshot.json` foram medidos na versão 0.3.0, ANTES de a
 * capacidade de conhecimento existir: o teste prova que o código novo produz os mesmos bytes. Mudança legítima de
 * prompt para quem não usa conhecimento é mudança de contrato (CHANGELOG); para regravar de forma explícita:
 *   ATUALIZAR_COMPAT=1 node --test orquestrador/test/compat-sem-conhecimento.test.js
 *
 * ÚNICA EXCEÇÃO (DA2, 0.4.0): o que a chave carrega vai para o system no mesmo turno em vez da cauda, também para
 * capacidade de ação. Só muda para quem usa carga por chave COM a cauda ligada (`VARIANTES_DA2`). Essas variantes guardam
 * DOIS valores: `v030` (medido na 0.3.0 e NUNCA regravado) e `v040` (o de hoje). O teste confere o `v040` e confere que a
 * diferença para o `v030` está só no que a DA2 explica (system, mensagens, requisições e estado: o texto muda de lugar);
 * retornos de ferramenta, erros e eventos não mudam.
 *
 * 0.4.2: a capacidade de ação carregada pela chave passou a contar como uso para o despejo (CAPACIDADES.md §13.6). Só o
 * campo `estado` (o registro de uso do despejo guarda o `ultimoUso` da capacidade) mudou, e só nas variantes com carga
 * por chave + despejo (`chavesCauda`, `chavesCaudaVolatil`); system, mensagens, requisições, retornos, erros e eventos
 * seguem iguais. Os `v040` dessas duas variantes foram regravados; os `v030` não.
 */

const arquivoSnapshot = path.join(path.dirname(fileURLToPath(import.meta.url)), 'compat-sem-conhecimento.snapshot.json');
const atualizar = process.env.ATUALIZAR_COMPAT === '1';

const sha = (s) => createHash('sha256').update(typeof s === 'string' ? s : JSON.stringify(s)).digest('hex').slice(0, 12);
const ESTADO = { system: systemVazio(), turno: 0, kairos: { loadedProviders: [], consciousTools: [], hydratedTools: [], loadedSkills: [], recentUse: [] } };
const tool = (name) => ({
  name, description: `Faz ${name}.`, schema: z.object({ a: z.string().optional() }),
  inputSchema: { type: 'object', properties: { a: { type: 'string' } } }, handler: async () => ({ ok: name }),
});
const CAPS = [
  { id: 'agenda', descricao: 'Consulta a agenda. Mais coisas.', semanticText: 'agenda reuniao compromisso horario marcar', piso: false, instrucoes: 'INSTR-AGENDA', tools: [tool('listar'), tool('criar')] },
  { id: 'base', descricao: 'Piso.', tools: [tool('ler')] },
  { id: 'rel', descricao: 'Relatorio.', semanticText: 'relatorio pdf', piso: false, tools: [tool('emitir')] },
];

function embedder() {
  const dim = 64;
  const h = (s) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x % dim; };
  return {
    modelSlug: 'fake',
    async embed(t) {
      const v = new Array(dim).fill(0);
      for (const p of t.toLowerCase().split(/[^a-zà-ú0-9]+/).filter(Boolean)) v[h(p)]++;
      const n = Math.hypot(...v) || 1;
      return v.map((x) => x / n);
    },
  };
}
const env = (chat, cmds = []) => JSON.stringify({ blocos: [{ chat, comandos: cmds.map((c) => ({ tool: c.tool, args: JSON.stringify(c.args) })) }] });

function provider(protocolo, cmds, log) {
  let n = 0;
  const nativo = protocolo === 'nativo';
  return () => ({
    name: 'fake', model: 'f',
    capabilities: { streaming: false, usage: false, cancellation: false, structuredOutput: true, nativeTools: nativo, backgroundRuns: false, preferredToolProtocol: nativo ? 'provider_native' : 'command_fence' },
    async generate(req) {
      n += 1;
      log.push({ n, tools: sha(req.tools ?? null), nmsg: req.messages.length, msgs: sha(req.messages.map((m) => [m.role, String(m.content)])) });
      if (n === 1) {
        if (nativo) return { text: '', stopReason: 'tool_calls', toolCalls: cmds.map((c, i) => ({ id: `t${i}`, toolName: c.tool, args: c.args })) };
        if (protocolo === 'envelope') return { text: env('x', cmds), stopReason: 'completed' };
        return { text: cmds.map((c) => '```command\n' + JSON.stringify({ type: c.tool, args: c.args }) + '\n```').join('\n'), stopReason: 'completed' };
      }
      return nativo ? { text: 'fim', stopReason: 'completed' } : protocolo === 'envelope' ? { text: env('fim'), stopReason: 'completed' } : { text: 'fim', stopReason: 'completed' };
    },
  });
}

const VARIANTES = {
  basico: {},
  indice: { indiceDeCapacidades: true },
  volatil: { separarSystemVolatil: true },
  chaves: {
    catalogoDeChaves: ['grafico'], chaves: () => ['grafico'], cargaPorChave: { grafico: ['rel'] },
    contribuicoes: [
      { ref: 'x/regra/a', kind: 'regra', description: 'a', floor: true, destination: 'system:stable', priority: 55, chaves: ['grafico'], read: async () => 'REGRA-GRAFICO' },
      { ref: 'x/regra/b', kind: 'regra', description: 'b', floor: true, volatil: false, destination: 'system:stable', priority: 10, read: async () => 'PISO-VOL' },
    ],
    separarSystemVolatil: true,
  },
  despejo: { despejo: { despejo: true, cauda: true } },
};
// DA2 (0.4.0): o que a chave carrega passa a ir para o system no mesmo turno — também capacidade de AÇÃO. Só muda para
// quem usa carga por chave COM a cauda ligada; por isso estas variantes têm DOIS valores gravados (`v030`, medido na 0.3.0,
// e `v040`, o de hoje) e o teste confere que o que mudou é o que a DA2 explica.
const VARIANTES_DA2 = {
  chavesCauda: {
    catalogoDeChaves: ['grafico'], chaves: () => ['grafico'], cargaPorChave: { grafico: ['rel'] },
    despejo: { despejo: true, cauda: true },
  },
  chavesCaudaVolatil: {
    catalogoDeChaves: ['grafico'], chaves: () => ['grafico'], cargaPorChave: { grafico: ['rel'] },
    despejo: { despejo: true, cauda: true }, separarSystemVolatil: true,
  },
};
const TODAS = { ...VARIANTES, ...VARIANTES_DA2 };
const PEDIDOS = [
  [],
  [{ tool: 'load_capability', args: { refs: ['agenda__listar'] } }],
  [{ tool: 'load_capability', args: { refs: ['agenda'] } }],
];

async function medir(protocolo) {
  const saida = {};
  for (const [nomeDaVariante, extra] of Object.entries(TODAS)) {
    for (const cmds of PEDIDOS) {
      const log = [];
      const eventos = [];
      const o = criarOrquestrador({
        base: () => [{ nome: 'id', conteudo: '<id>A</id>' }], capacidades: CAPS, embedder: embedder(), protocolo,
        ...(protocolo === 'envelope' ? { protocoloOpts: { headless: true } } : {}),
        provider: provider(protocolo, cmds, log), decorarTool: (n, d) => d, aoEvento: (e) => eventos.push(e.tipo), ...extra,
      });
      let r;
      let erro;
      try {
        r = await o.executarTurno({ texto: 'preciso marcar uma reuniao e emitir relatorio pdf', estado: ESTADO, ctx: {} });
      } catch (e) { erro = String(e.message).slice(0, 80); }
      await o.fechar();
      const snap = r ? await r.runStore.load(r.runId) : null;
      saida[`${protocolo}/${nomeDaVariante}/${cmds.length ? cmds[0].args.refs[0] : 'nada'}`] = erro ? { err: erro } : {
        system: sha(r.payload.system),
        msgs: sha(r.payload.mensagens),
        plog: sha(log),
        res: sha((snap?.history ?? []).filter((m) => m.role === 'tool_result').map((m) => m.content)),
        errs: sha(r.renderErrors ?? null),
        ev: sha(eventos),
        estado: sha({ k: r.estado?.kairos, d: r.estado?.despejo }),
      };
    }
  }
  return saida;
}

const gravado = () => (fs.existsSync(arquivoSnapshot) ? JSON.parse(fs.readFileSync(arquivoSnapshot, 'utf8')) : {});
const atuais = {};
const ehDA2 = (chave) => Object.keys(VARIANTES_DA2).includes(chave.split('/')[1]);
/** O que a DA2 muda: o lugar do texto (system), o que o modelo lê (mensagens, requisições) e o estado de sessão. */
const CAMPOS_QUE_A_DA2_MUDA = ['estado', 'msgs', 'plog', 'system'];

for (const protocolo of ['nativo', 'envelope', 'fence']) {
  test(`${protocolo}: host sem capacidade de conhecimento gera os mesmos bytes da 0.3.0 (system, mensagens, requisições, retornos, erros, eventos, estado)`, async () => {
    const medido = await medir(protocolo);
    Object.assign(atuais, medido);
    if (atualizar) return;
    const esperado = gravado();
    const chaves = Object.keys(medido);
    assert.equal(chaves.length, Object.keys(TODAS).length * PEDIDOS.length, 'a matriz toda rodou');
    const diferencas = [];
    for (const chave of chaves) {
      if (!(chave in esperado)) { diferencas.push(`+ ${chave} (sem valor gravado)`); continue; }
      const gravadoDaChave = ehDA2(chave) ? esperado[chave].v040 : esperado[chave];
      for (const campo of Object.keys(gravadoDaChave)) {
        if (medido[chave][campo] !== gravadoDaChave[campo]) diferencas.push(`${chave} → ${campo}: gravado ${gravadoDaChave[campo]}, medido ${medido[chave][campo]}`);
      }
      if (medido[chave].err !== undefined) diferencas.push(`${chave} → erro: ${medido[chave].err}`);
      if (ehDA2(chave)) {
        // Só a DA2 explica a diferença para a 0.3.0.
        const v030 = esperado[chave].v030;
        const mudou = Object.keys(v030).filter((campo) => v030[campo] !== gravadoDaChave[campo]);
        const inesperado = mudou.filter((campo) => !CAMPOS_QUE_A_DA2_MUDA.includes(campo));
        if (inesperado.length) diferencas.push(`${chave}: a diferença para a 0.3.0 passou do que a DA2 explica (${inesperado.join(', ')})`);
        if (!mudou.length) diferencas.push(`${chave}: a variante DA2 não difere da 0.3.0 (o teste deixou de provar a mudança)`);
      }
    }
    assert.deepEqual(diferencas, [], `o host sem conhecimento mudou:\n${diferencas.join('\n')}`);
  });
}

test('a matriz gravada cobre os três protocolos e as variantes', () => {
  if (atualizar) {
    // O `v030` é a medida da 0.3.0 e nunca se regrava; o `v040` é o de hoje.
    const antes = gravado();
    const saida = {};
    for (const [chave, valor] of Object.entries(atuais)) {
      saida[chave] = ehDA2(chave) ? { v030: antes[chave]?.v030 ?? valor, v040: valor } : valor;
    }
    fs.writeFileSync(arquivoSnapshot, `${JSON.stringify(saida, null, 1)}\n`);
    return;
  }
  const chaves = Object.keys(gravado());
  assert.equal(chaves.length, 3 * Object.keys(TODAS).length * PEDIDOS.length);
  for (const protocolo of ['nativo', 'envelope', 'fence']) {
    for (const variante of Object.keys(TODAS)) {
      assert.ok(chaves.some((c) => c.startsWith(`${protocolo}/${variante}/`)), `${protocolo}/${variante}`);
    }
  }
});
