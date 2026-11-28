import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { calibrarLimiares, exemplosDosItens } from '../src/calibracao.js';
import { montarConhecimento, provedorFalso, ESTADO_INICIAL, embedderPalavras, PROTOCOLOS } from './helpers-conhecimento.js';
import { criarOrquestrador } from '../src/index.js';

/**
 * Capacidade de conhecimento de ponta a ponta (plano 2.4): duas capacidades de ação, duas de conhecimento (uma de piso),
 * três turnos — (1) a chave traz um item; (2) o modelo pede outro; (3) nada usa. A cada turno: o system, a mensagem, o
 * índice, a cauda e o retorno. Mais o decisor (a marca `meta.conhecimento`) e a calibração (exemplos de item).
 */

const item = (id, texto, extra = {}) => ({ id, titulo: id, resumo: `resumo de ${id}`, texto, ...extra });
const tool = (name, extra = {}) => ({ name, description: `Faz ${name}.`, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), ...extra });

const BASE = { id: 'base', descricao: 'Piso.', tools: [tool('ler')] };
const AGENDA = { id: 'agenda', piso: false, descricao: 'Consulta a agenda.', semanticText: 'zzz agenda nunca casa', tools: [tool('listar', { fixa: false })] };
const GUIA_PISO = {
  id: 'guia-piso', tipo: 'conhecimento', descricao: 'Padroes que valem sempre.', instrucoes: 'BASE-DO-PISO',
  itens: [item('regra_fixa', 'DOC-REGRA-FIXA', { fixo: true }), item('regra_avulsa', 'DOC-REGRA-AVULSA')],
};
const GUIA = {
  id: 'guia', tipo: 'conhecimento', piso: false, descricao: 'Padroes de cadastro.', semanticText: 'zzz guia nunca casa', instrucoes: 'BASE-DO-GUIA',
  itens: [item('fixo', 'DOC-FIXO', { fixo: true }), item('a', 'DOC-A'), item('b', 'DOC-B'), item('c', 'DOC-C')],
};
const CAPACIDADES = [BASE, AGENDA, GUIA_PISO, GUIA];
const SEM_RELACAO = 'conversa qualquer sem relacao com nada';

for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: três turnos — a chave traz um item, o modelo pede outro, nada usa`, async () => {
    // Turno 1: a chave `cadastro` traz guia/a. Turno 2: sem a chave; o modelo pede guia__b. Turno 3: nada.
    const { provider, visto } = provedorFalso(protocolo, [[], [{ tool: 'load_capability', args: { refs: ['guia__b'] } }], [], []]);
    const infos = [];
    const o = criarOrquestrador({
      base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente.</identidade>' }],
      capacidades: CAPACIDADES, embedder: embedderPalavras(), protocolo,
      ...(protocolo === 'envelope' ? { protocoloOpts: { headless: true } } : {}),
      provider, decorarTool: (n, d) => d,
      separarSystemVolatil: true,
      catalogoDeChaves: ['cadastro'], chaves: (ctx) => ctx.chaves ?? [], cargaPorChave: { cadastro: ['guia/a'] },
      despejo: { cauda: true },
      aoMontar: (i) => infos.push(i),
    });

    // ── turno 1 ──
    const t1 = await o.executarTurno({ texto: SEM_RELACAO, estado: ESTADO_INICIAL, ctx: { chaves: ['cadastro'] } });
    const s1 = t1.payload.system;
    // índice: uma linha por item não fixo, de piso ou não; nenhum fixo
    const indiceDoS1 = s1.match(/<knowledge_index>[\s\S]*<\/knowledge_index>/)[0];
    for (const linha of ['- guia — Padroes de cadastro.', '  - guia__a — a: resumo de a', '  - guia__b — b: resumo de b', '  - guia__c — c: resumo de c',
      '- guia-piso — Padroes que valem sempre.', '  - guia-piso__regra_avulsa — regra_avulsa: resumo de regra_avulsa']) {
      assert.ok(indiceDoS1.includes(linha), `falta a linha "${linha}" no índice:\n${indiceDoS1}`);
    }
    assert.ok(indiceDoS1.indexOf('guia__a') < indiceDoS1.indexOf('guia__b') && indiceDoS1.indexOf('guia__b') < indiceDoS1.indexOf('guia__c'), 'itens na ordem declarada');
    assert.doesNotMatch(s1.match(/<knowledge_index>[\s\S]*<\/knowledge_index>/)[0], /regra_fixa|guia__fixo/, 'fixo não está no índice');
    // piso: texto-base e fixo no system; o avulso (não fixo) não
    assert.match(s1, /BASE-DO-PISO/);
    assert.match(s1, /DOC-REGRA-FIXA/);
    assert.doesNotMatch(s1, /DOC-REGRA-AVULSA/);
    // a chave: capacidade do item, texto-base, fixo e o item, no system do próprio turno
    assert.match(s1, /BASE-DO-GUIA/);
    assert.match(s1, /DOC-FIXO/);
    assert.match(s1, /DOC-A/);
    assert.doesNotMatch(s1, /DOC-B|DOC-C/);
    // a mensagem não leva conhecimento: nada na cauda
    assert.doesNotMatch(t1.payload.mensagemDoTurno ?? '', /DOC-|BASE-DO/);
    assert.deepEqual(t1.cargaPorChave, { cadastro: ['guia/a'] });
    // a conversa só foi ao modelo uma vez e sem retorno de ferramenta
    assert.equal(visto.requests.length, 1);

    // ── turno 2 ──
    const t2 = await o.executarTurno({ texto: SEM_RELACAO, estado: t1.estado, historico: t1.historico, ctx: { chaves: [] } });
    assert.match(t2.payload.system, /DOC-A/, 'a chave saiu e o item continua (quem tira é o despejo)');
    assert.doesNotMatch(t2.payload.system, /DOC-B/, 'o b ainda não foi pedido no começo do turno');
    // o retorno do pedido do modelo: o texto do item, sem repetir o texto-base que já está no system; sem a linha de execução
    const retorno = visto.voltas[2] ?? '';
    assert.match(retorno, /DOC-B/);
    assert.doesNotMatch(retorno, /Para executar: call_capability/);
    assert.equal(t2.operacoes.filter((op) => op.nome === 'load_capability').length, 1);

    // ── turno 3 ──
    const t3 = await o.executarTurno({ texto: SEM_RELACAO, estado: t2.estado, historico: t2.historico, ctx: { chaves: [] } });
    await o.fechar();
    const s3 = t3.payload.system;
    assert.match(s3, /DOC-A/, 'o item da chave, agora sem chave e sem uso, segue (o despejo está desligado)');
    assert.match(s3, /DOC-B/, 'o pedido do turno 2 entrou no system');
    assert.doesNotMatch(s3, /DOC-C/);
    assert.equal(s3.split('<knowledge_index>').length, 2, 'o índice aparece uma vez');
    assert.doesNotMatch(t3.payload.mensagemDoTurno ?? '', /DOC-|BASE-DO/, 'a cauda não repete conhecimento');

    // índice e prefixo estável: iguais nos três turnos, seja qual for a combinação de itens carregados
    const indice = (s) => s.match(/<knowledge_index>[\s\S]*<\/knowledge_index>/)[0];
    assert.equal(indice(s1), indice(t2.payload.system));
    assert.equal(indice(s1), indice(s3));
    const estavel = (req) => req.messages.filter((m) => m.role === 'system' || m.role === 'developer')[0].content;
    const porTurno = [visto.requests[0], visto.requests[1], visto.requests[visto.requests.length - 1]];
    assert.equal(estavel(porTurno[0]), estavel(porTurno[1]), 'o prefixo estável não mudou quando o item b entrou');
    assert.equal(estavel(porTurno[0]), estavel(porTurno[2]));
    assert.doesNotMatch(estavel(porTurno[0]), /DOC-A|DOC-B/, 'os itens carregados ficam depois do corte estável');
    assert.match(estavel(porTurno[0]), /BASE-DO-PISO|DOC-REGRA-FIXA/, 'o guia de piso fica dentro do prefixo estável');
    // o aoMontar viu os três turnos e o teto não cortou nada
    assert.equal(infos.length, 3);
    assert.deepEqual(infos.map((i) => i.conhecimento.itensCortados), [[], [], []]);
  });
}

// M5: o mesmo roteiro com o despejo LIGADO. No turno 3 o item da chave (sem chave e sem uso) sai sozinho; o pedido do
// turno 2, usado há pouco, fica; a capacidade fica com o texto-base e o fixo.
for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: três turnos com o despejo ligado — no turno 3 o item parado sai e o resto fica`, async () => {
    const { provider, visto } = provedorFalso(protocolo, [[], [{ tool: 'load_capability', args: { refs: ['guia__b'] } }], [], []]);
    const infos = [];
    const o = criarOrquestrador({
      base: () => [{ nome: 'identidade', conteudo: '<identidade>Agente.</identidade>' }],
      capacidades: CAPACIDADES, embedder: embedderPalavras(), protocolo,
      ...(protocolo === 'envelope' ? { protocoloOpts: { headless: true } } : {}),
      provider, decorarTool: (n, d) => d,
      separarSystemVolatil: true,
      catalogoDeChaves: ['cadastro'], chaves: (ctx) => ctx.chaves ?? [], cargaPorChave: { cadastro: ['guia/a'] },
      despejo: { cauda: true, despejo: true, x: 1, pausaMin: 0 },
      aoMontar: (i) => infos.push(i),
    });
    const medidasDoCache = { ultimaChamadaEm: Date.now() - 60_000 };
    const t1 = await o.executarTurno({ texto: SEM_RELACAO, estado: ESTADO_INICIAL, ctx: { chaves: ['cadastro'] }, medidasDoCache });
    assert.match(t1.payload.system, /DOC-A/, 'turno 1: a chave traz o item');
    const t2 = await o.executarTurno({ texto: SEM_RELACAO, estado: t1.estado, historico: t1.historico, ctx: { chaves: [] }, medidasDoCache });
    assert.match(t2.payload.system, /DOC-A/, 'turno 2: a chave saiu, o item fica (dentro de x)');
    assert.match(visto.voltas[2] ?? '', /DOC-B/, 'turno 2: o modelo pediu o b e leu o texto');
    const t3 = await o.executarTurno({ texto: SEM_RELACAO, estado: t2.estado, historico: t2.historico, ctx: { chaves: [] }, medidasDoCache });
    await o.fechar();
    const s3 = t3.payload.system;
    assert.doesNotMatch(s3, /DOC-A/, 'turno 3: o item da chave, sem chave e sem uso, saiu');
    assert.match(s3, /guia__a — a: resumo de a/, 'e continua como linha do índice, que pode ser pedida de novo');
    assert.match(s3, /DOC-B/, 'o pedido do turno 2, usado há pouco, fica');
    assert.match(s3, /BASE-DO-GUIA/, 'a capacidade fica com o texto-base');
    assert.match(s3, /DOC-FIXO/, 'e com o fixo');
    assert.doesNotMatch(t3.payload.mensagemDoTurno ?? '', /DOC-A/, 'a cauda não o traz de volta');
    assert.equal(infos.length, 3);
  });
}

// ── o decisor ────────────────────────────────────────────────────────────────────────────────────

test('o refinador de tool do host recebe o item marcado em meta.conhecimento; a função, não', async () => {
  const vistos = [];
  const estado = { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: ['agenda', 'guia'] } };
  const GUIA_COM_TEXTO = { ...GUIA, itens: [item('a', 'DOC-A', { semanticText: 'cadastro formulario campo' }), item('b', 'DOC-B')] };
  const { o } = montarConhecimento({
    capacidades: [AGENDA, GUIA_COM_TEXTO],
    extra: {
      refinadores: {
        tool: (input) => {
          for (const it of input.items) vistos.push({ ref: it.ref, conhecimento: it.meta?.conhecimento, pinned: it.meta?.pinned });
          return { full: input.proposal.full, candidates: input.proposal.candidates };
        },
      },
    },
  });
  await o.executarTurno({ texto: 'preciso de um formulario de cadastro com campo', estado, ctx: {} });
  await o.fechar();
  const porRef = Object.fromEntries(vistos.map((v) => [v.ref, v]));
  assert.equal(porRef['guia/tool/a'].conhecimento, true);
  assert.equal(porRef['guia/tool/b'].conhecimento, true);
  assert.equal(porRef['agenda/tool/listar'].conhecimento, undefined, 'função não é item');
});

test('sem capacidade de conhecimento o refinador do host recebe os itens como vieram do Kairos', async () => {
  const vistos = [];
  const estado = { ...ESTADO_INICIAL, kairos: { ...ESTADO_INICIAL.kairos, loadedProviders: ['agenda'] } };
  const { o } = montarConhecimento({
    capacidades: [AGENDA],
    extra: { refinadores: { tool: (input) => { vistos.push(...input.items); return { full: input.proposal.full, candidates: input.proposal.candidates }; } } },
  });
  await o.executarTurno({ texto: 'agenda de hoje', estado, ctx: {} });
  await o.fechar();
  assert.ok(vistos.length > 0);
  assert.ok(vistos.every((it) => !('conhecimento' in (it.meta ?? {}))));
});

// ── a calibração ─────────────────────────────────────────────────────────────────────────────────

test('calibração: os exemplos dos itens não fixos entram numa lista à parte; item sem exemplo não é recusa', async () => {
  const guia = {
    ...GUIA,
    itens: [
      item('fixo', 'DOC-FIXO', { fixo: true, exemplos: ['frase do fixo, que nao conta'] }),
      item('a', 'DOC-A', { exemplos: ['quero um campo de data', 'preciso de um campo de data'] }),
      item('b', 'DOC-B'),
    ],
  };
  const { exemplos, semExemplos, temConhecimento } = exemplosDosItens([BASE, AGENDA, guia]);
  assert.equal(temConhecimento, true);
  assert.deepEqual(exemplos.map((e) => `${e.capacidade}/${e.item}`), ['guia/a', 'guia/a']);
  assert.deepEqual(semExemplos, ['guia/b']);
  assert.deepEqual(exemplosDosItens([BASE, AGENDA]), { exemplos: [], semExemplos: [], temConhecimento: false });
  assert.deepEqual(exemplosDosItens([{ ...guia, calibravel: false }]).exemplos, [], 'calibravel: false fica de fora');

  const r = await calibrarLimiares({ capacidades: [BASE, AGENDA, guia], embedder: embedderPalavras(), padrao: { zFull: 1 } });
  assert.equal(r.resumo.exemplosDeItens, 2);
  assert.deepEqual(r.resumo.itensSemExemplos, ['guia/b']);
  assert.equal(r.resumo.itensSemExemplosTotal, 1);
  assert.equal(r.origem, 'padrao', 'poucos exemplos de função: padrão (o item sem exemplo não é o motivo)');
  assert.equal(r.resumo.exemplos, 0, 'os exemplos de item não entram na conta de função');
});

test('calibração: sem capacidade de conhecimento o resumo é o de antes (sem os campos de item)', async () => {
  const r = await calibrarLimiares({ capacidades: [BASE, AGENDA], embedder: embedderPalavras(), padrao: {} });
  assert.ok(!('exemplosDeItens' in r.resumo));
  assert.ok(!('itensSemExemplos' in r.resumo));
});
