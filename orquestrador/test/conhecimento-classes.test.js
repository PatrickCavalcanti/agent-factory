import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarConstrutorDePrompt, systemVazio } from '../src/prompt-builder.js';
import * as configDoConhecimento from '../src/conhecimento/config.js';
import { montarConhecimento, ESTADO_INICIAL, TEXTO_DO_TURNO } from './helpers-conhecimento.js';

/**
 * I1 (revisão da Fase 1): item NÃO fixo carregado de capacidade de PISO caía na seção estável (a decisão era só
 * `piso.has(cap.id)`), e o prefixo cacheável mudava quando o modelo pedia um item. Agora a seção estável só leva
 * texto-base e itens fixos; o item carregado vai para a seção volátil, num <capability> só de itens.
 *
 * K20 (decisão do controlador depois da Fase 1): a CLASSE de cada bloco novo (estável ou volátil) é do host, com o
 * padrão de hoje. E os itens saem na ORDEM DECLARADA, não na de chegada.
 */

const { normalizarConhecimento, validarConfigDeConhecimento } = configDoConhecimento;
const base = () => [{ nome: 'identidade', conteudo: '<identidade>Sou um agente.</identidade>' }];
const bloco = (ref, content, destination, priority) => ({ ref, label: ref, content, destination, priority });
const linha = (providerId, tool) => ({
  ref: `${providerId}/tool/${tool}#index`, providerId, nome: `${providerId}__${tool}`, conteudo: `${providerId}__${tool} — linha`,
});
const entrada = (system, extra = {}) => ({ contexto: {}, texto: 'oi', system, efemeros: [], historico: [], ...extra });

const CONHECIMENTO = (extra = {}) => ({
  ids: new Set(['regras', 'guia']), piso: new Set(['regras']), prioridade: 50.5, prioridadeDoPiso: 50.25,
  fixos: new Set(['regras/tool/r1', 'guia/tool/g1']),
  ...extra,
});

/** `regras` (piso): r1 fixo e r2 não fixo; `guia` (carregada): g1 fixo e g2 não fixo; `agenda` (ação). */
function acumular(construtor, { comR2 = true, comGuia = true, ordemDoIndice = ['r1', 'r2'] } = {}) {
  const indice = [linha('agenda', 'listar'), ...ordemDoIndice.map((i) => linha('regras', i))];
  const system = [bloco('regras/instructions', 'BASE-REGRAS', 'system:stable', 1)];
  const turno = [bloco('agenda/tool/listar', 'Lista.', 'turn:context', 1), bloco('regras/tool/r1', 'DOC-R1-FIXO', 'turn:context', 1)];
  if (comR2) turno.push(bloco('regras/tool/r2', 'DOC-R2-CARREGADO', 'turn:context', 1));
  const conscientes = ['agenda/tool/listar', 'regras/tool/r1', 'regras/tool/r2'];
  const providersCarregados = ['agenda', 'regras'];
  if (comGuia) {
    indice.push(linha('guia', 'g1'), linha('guia', 'g2'));
    system.push(bloco('guia/instructions', 'BASE-GUIA', 'system:stable', 1));
    turno.push(bloco('guia/tool/g1', 'DOC-G1', 'turn:context', 1), bloco('guia/tool/g2', 'DOC-G2', 'turn:context', 1));
    conscientes.push('guia/tool/g1', 'guia/tool/g2');
    providersCarregados.push('guia');
  }
  return construtor.acumular({ anterior: systemVazio(), system, turno, indice, conscientes, providersCarregados }).system;
}
const construtorCom = (extra = {}, conhecimento = {}) => criarConstrutorDePrompt({
  base, conhecimento: CONHECIMENTO(conhecimento), ...extra,
});
const secoes = (system) => [...system.matchAll(/<knowledge>[\s\S]*?<\/knowledge>/g)].map((m) => m[0]);

// ── I1: item carregado de capacidade de piso não entra no estável ────────────────────────────────

test('I1: na seção estável da capacidade de piso só o texto-base e os fixos; o carregado vai para a volátil, só item', () => {
  const c = construtorCom();
  const { system } = c.montar(entrada(acumular(c)));
  const [piso, carregados] = secoes(system);
  assert.match(piso, /<capability name="regras">\nBASE-REGRAS\n\n<item name="regras__r1">\nDOC-R1-FIXO\n<\/item>\n<\/capability>/);
  assert.doesNotMatch(piso, /DOC-R2-CARREGADO/);
  assert.match(carregados, /<capability name="regras">\n<item name="regras__r2">\nDOC-R2-CARREGADO\n<\/item>\n<\/capability>/,
    'a volátil leva o item carregado da capacidade de piso, sem repetir o texto-base');
  assert.equal((system.match(/BASE-REGRAS/g) ?? []).length, 1, 'o texto-base não se repete');
});

test('I1: com separarSystemVolatil o prefixo estável não muda quando o modelo pede um item de capacidade de piso', () => {
  const c = construtorCom({ separarSystemVolatil: true });
  const sem = c.montar(entrada(acumular(c, { comR2: false })));
  const com = c.montar(entrada(acumular(c, { comR2: true })));
  assert.equal(sem.mensagens[0].content, com.mensagens[0].content, 'a mensagem estável é a mesma');
  assert.ok(com.mensagens[1].content.includes('DOC-R2-CARREGADO'), 'o item vai na volátil');
  assert.ok(!com.mensagens[0].content.includes('DOC-R2-CARREGADO'));
});

test('capacidade de piso sem item fixo: texto-base na estável, item carregado só na volátil', () => {
  const c = construtorCom({}, { fixos: new Set() });
  const { system } = c.montar(entrada(acumular(c, { comGuia: false })));
  const [piso, carregados] = secoes(system);
  assert.match(piso, /<capability name="regras">\nBASE-REGRAS\n<\/capability>/);
  assert.match(carregados, /DOC-R1-FIXO[\s\S]*DOC-R2-CARREGADO/);
});

test('sem `fixos` no construtor, a capacidade de piso fica toda na estável (o contrato anterior)', () => {
  const c = criarConstrutorDePrompt({ base, conhecimento: { ids: new Set(['regras']), piso: new Set(['regras']), prioridade: 50.5, prioridadeDoPiso: 50.25 } });
  const { system } = c.montar(entrada(acumular(c, { comGuia: false })));
  const todas = secoes(system);
  assert.equal(todas.length, 1);
  assert.match(todas[0], /DOC-R1-FIXO[\s\S]*DOC-R2-CARREGADO/);
});

test('capacidade fora do piso: texto-base, fixos e carregados juntos na volátil', () => {
  const c = construtorCom();
  const { system } = c.montar(entrada(acumular(c)));
  const carregados = secoes(system)[1];
  assert.match(carregados, /<capability name="guia">\nBASE-GUIA\n\n<item name="guia__g1">\nDOC-G1\n<\/item>\n\n<item name="guia__g2">\nDOC-G2\n<\/item>\n<\/capability>/);
});

// ── K20: a classe de cada bloco é do host ────────────────────────────────────────────────────────

test('classes padrão: índice e guia de piso estáveis, guia carregado volátil', () => {
  assert.deepEqual(configDoConhecimento.CLASSES_PADRAO, { classeDoIndice: 'estavel', classeDoPiso: 'estavel', classe: 'volatil' });
  const n = normalizarConhecimento(undefined);
  assert.equal(n.classeDoIndice, 'estavel');
  assert.equal(n.classeDoPiso, 'estavel');
  assert.equal(n.classe, 'volatil');
});

test('o host troca a classe: guia carregado estável (sem corte) e guia de piso volátil', () => {
  const estavel = construtorCom({ separarSystemVolatil: true }, { classe: 'estavel' });
  const p1 = estavel.montar(entrada(acumular(estavel)));
  assert.deepEqual(p1.mensagens.map((m) => m.id), ['sys', 'usr'], 'tudo estável: não há corte');

  const pisoVolatil = construtorCom({ separarSystemVolatil: true }, { classeDoPiso: 'volatil', classe: 'estavel' });
  const p2 = pisoVolatil.montar(entrada(acumular(pisoVolatil)));
  const devs = p2.mensagens.filter((m) => m.role === 'developer');
  assert.equal(devs.length, 2, 'o corte cai no guia de piso');
  assert.ok(devs[1].content.startsWith('<knowledge>'));
  assert.ok(devs[1].content.includes('BASE-REGRAS'));
  assert.ok(!devs[0].content.includes('BASE-REGRAS'));
});

test('classe do índice de conhecimento: a contribuição sai com `volatil` conforme a classe', async () => {
  const { contribuicaoDoIndiceDeConhecimento } = await import('../src/conhecimento/indice.js');
  const caps = [{ id: 'g', tipo: 'conhecimento', piso: false, descricao: 'G.', itens: [{ id: 'a', resumo: 'r', texto: 't' }] }];
  assert.equal(contribuicaoDoIndiceDeConhecimento(caps).volatil, false);
  assert.equal(contribuicaoDoIndiceDeConhecimento(caps, { classe: 'estavel' }).volatil, false);
  assert.equal(contribuicaoDoIndiceDeConhecimento(caps, { classe: 'volatil' }).volatil, true);
});

test('validar: classe fora de estavel|volatil é R15', () => {
  const dado = (bruto) => ({ bruto, cargaPorFato: undefined, normalizado: normalizarConhecimento(bruto), temCapacidadeDeConhecimento: true });
  for (const campo of ['classe', 'classeDoPiso', 'classeDoIndice']) {
    const msgs = validarConfigDeConhecimento(dado({ [campo]: 'fixa' }));
    assert.equal(msgs.length, 1, campo);
    assert.match(msgs[0], new RegExp(`R15.*${campo}`));
  }
  assert.deepEqual(validarConfigDeConhecimento(dado({ classe: 'estavel', classeDoPiso: 'volatil', classeDoIndice: 'volatil' })), []);
});

// ── ordem declarada ──────────────────────────────────────────────────────────────────────────────

test('os itens saem na ordem declarada, não na do índice que o Kairos devolveu', () => {
  const ordem = new Map([['regras', ['regras/tool/r1', 'regras/tool/r2']]]);
  const ordemDoIndice = ['r2', 'r1'];
  const semOrdem = construtorCom({}, { ordem: undefined, fixos: undefined });
  const { system: antes } = semOrdem.montar(entrada(acumular(semOrdem, { comGuia: false, ordemDoIndice })));
  assert.ok(antes.indexOf('DOC-R2-CARREGADO') < antes.indexOf('DOC-R1-FIXO'), 'sem a ordem, vale a do índice (a de chegada)');
  const comOrdem = construtorCom({}, { ordem, fixos: undefined });
  const { system: depois } = comOrdem.montar(entrada(acumular(comOrdem, { comGuia: false, ordemDoIndice })));
  assert.ok(depois.indexOf('DOC-R1-FIXO') < depois.indexOf('DOC-R2-CARREGADO'), 'com a ordem, vale a declarada');
});

test('item fora da lista de ordem vai depois dos declarados, na ordem em que chegou', () => {
  const ordem = new Map([['guia', ['guia/tool/g2']]]);
  const c = construtorCom({}, { ordem });
  const { system } = c.montar(entrada(acumular(c)));
  assert.ok(system.indexOf('DOC-G2') < system.indexOf('DOC-G1'));
});

// ── integração: a fábrica passa fixos, ordem e classes ───────────────────────────────────────────

const PISO = {
  id: 'guia-piso', tipo: 'conhecimento', piso: true, descricao: 'Padroes de piso.', instrucoes: 'BASE-PISO',
  itens: [
    { id: 'z_fixo', resumo: 'fixo', texto: 'DOC-Z-FIXO', fixo: true },
    { id: 'b_pedivel', resumo: 'pedivel', texto: 'DOC-B-PEDIVEL' },
    { id: 'a_fixo', resumo: 'fixo a', texto: 'DOC-A-FIXO', fixo: true },
  ],
};

const GUIA = {
  id: 'guia-solto', tipo: 'conhecimento', piso: false, descricao: 'Guia fora do piso.', semanticText: 'cadastro formulario',
  instrucoes: 'BASE-SOLTO', itens: [{ id: 's1', resumo: 'um', texto: 'DOC-S1', fixo: true }],
};

async function segundoTurno({ pedir = [], capacidades = [PISO], extra = {} }) {
  const { o } = montarConhecimento({
    capacidades, extra: { separarSystemVolatil: true, ...extra },
    roteiro: pedir.length ? [[{ tool: 'load_capability', args: { refs: pedir } }]] : [],
  });
  const t1 = await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
  const t2 = await o.executarTurno({ texto: 'e agora o relatorio', estado: t1.estado, historico: t1.historico, ctx: {} });
  await o.fechar();
  return t2.payload.mensagens.filter((m) => m.role === 'developer').map((m) => String(m.content));
}

test('fábrica: o modelo pede item de capacidade de piso e a mensagem estável do system não muda', async () => {
  const sem = await segundoTurno({});
  const com = await segundoTurno({ pedir: ['guia-piso__b_pedivel'] });
  assert.equal(com[0], sem[0], 'o prefixo cacheável é o mesmo');
  assert.ok(!com[0].includes('DOC-B-PEDIVEL'));
  assert.ok(com[1]?.includes('DOC-B-PEDIVEL'), 'o item pedido está na parte volátil');
  assert.match(com[0], /BASE-PISO/);
  assert.match(com[0], /DOC-A-FIXO/);
});

test('fábrica: os itens fixos saem na ordem declarada (z antes de a), não na alfabética', async () => {
  const msgs = await segundoTurno({});
  assert.ok(msgs[0].indexOf('DOC-Z-FIXO') < msgs[0].indexOf('DOC-A-FIXO'), msgs[0]);
});

test('fábrica: a classe do guia carregado é do host (volátil por padrão, estável se o host quiser)', async () => {
  const padrao = await segundoTurno({ capacidades: [PISO, GUIA], pedir: ['guia-solto'] });
  assert.equal(padrao.length, 2, 'o guia carregado é volátil: o corte cai antes dele');
  assert.ok(padrao[1].includes('DOC-S1') && !padrao[0].includes('DOC-S1'));
  const estavel = await segundoTurno({ capacidades: [PISO, GUIA], pedir: ['guia-solto'], extra: { conhecimento: { classe: 'estavel' } } });
  assert.equal(estavel.length, 1, 'sem parte volátil, o system é uma mensagem só');
  assert.match(estavel[0], /DOC-S1/);
});

test('fábrica: classe inválida recusa a montagem (R15)', async () => {
  const { o } = montarConhecimento({ capacidades: [PISO], extra: { conhecimento: { classeDoIndice: 'meio' } } });
  await assert.rejects(o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} }), /R15.*classeDoIndice/);
  await o.fechar();
});

test('fábrica: o índice de conhecimento é estável por padrão e o host pode marcá-lo volátil', async () => {
  const padrao = await segundoTurno({ capacidades: [PISO, GUIA] });
  assert.ok(padrao[0].includes('<knowledge_index>'), 'estável: dentro do prefixo');
  const volatil = await segundoTurno({ capacidades: [PISO, GUIA], extra: { conhecimento: { classeDoIndice: 'volatil' } } });
  assert.ok(!volatil[0]?.includes('<knowledge_index>'), 'volátil: o corte cai antes dele');
  assert.ok(volatil.join('\n').includes('<knowledge_index>'));
});
