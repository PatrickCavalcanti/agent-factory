import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizarConhecimento, validarConfigDeConhecimento, avisosDeClasseDoConhecimento, TETO_SEMANTICO_PADRAO,
} from '../src/conhecimento/config.js';

// `config.conhecimento` (spec §5.1) e recusas R15/R16 (§5.2). O LUGAR de cada bloco no prompt é do host.

test('normalizarConhecimento: padrões em relação à posição do bloco de capacidades', () => {
  const n = normalizarConhecimento(undefined, { prioridadeDasCapacidades: 50 });
  assert.equal(n.prioridade, 50.5);
  assert.equal(n.prioridadeDoPiso, 50.25);
  assert.equal(n.prioridadeDoIndice, 49.6);
  assert.equal(n.tetoSemantico, TETO_SEMANTICO_PADRAO);
  assert.equal(TETO_SEMANTICO_PADRAO, 8000);
  assert.equal(n.cabecalhoDoIndice, undefined);
});

test('normalizarConhecimento: o padrão acompanha prioridadeDasCapacidades do host', () => {
  const n = normalizarConhecimento({}, { prioridadeDasCapacidades: 70 });
  assert.equal(n.prioridade, 70.5);
  assert.equal(n.prioridadeDoPiso, 70.25);
  assert.equal(n.prioridadeDoIndice, 69.6);
});

test('normalizarConhecimento: o host troca o lugar de cada bloco e o teto; zero é valor válido', () => {
  const n = normalizarConhecimento({
    prioridade: 40, prioridadeDoPiso: 41, prioridadeDoIndice: 39, tetoSemantico: 0, cabecalhoDoIndice: 'X',
    classe: 'estavel', classeDoPiso: 'volatil', classeDoIndice: 'volatil',
  });
  assert.deepEqual(n, {
    prioridade: 40, prioridadeDoPiso: 41, prioridadeDoIndice: 39, tetoSemantico: 0, cabecalhoDoIndice: 'X',
    classe: 'estavel', classeDoPiso: 'volatil', classeDoIndice: 'volatil',
  });
});

test('normalizarConhecimento: valor fora do domínio NÃO é corrigido (a validação o recusa)', () => {
  const n = normalizarConhecimento({ tetoSemantico: '100', prioridade: 'alta' });
  assert.equal(n.tetoSemantico, '100');
  assert.equal(n.prioridade, 'alta');
});

const entrada = (extra = {}) => ({
  bruto: undefined,
  cargaPorFato: undefined,
  normalizado: normalizarConhecimento(extra.bruto),
  temCapacidadeDeConhecimento: true,
  ...extra,
});

test('sem conhecimento nem cargaPorFato nada é conferido (host que não usa não muda)', () => {
  assert.deepEqual(validarConfigDeConhecimento({ ...entrada(), temCapacidadeDeConhecimento: false }), []);
});

test('configuração válida passa', () => {
  assert.deepEqual(validarConfigDeConhecimento(entrada({ bruto: { tetoSemantico: 0, prioridade: 60 }, cargaPorFato: () => [] })), []);
  assert.deepEqual(validarConfigDeConhecimento(entrada({ bruto: {} })), []);
});

test('R16: conhecimento ou cargaPorFato sem capacidade de conhecimento', () => {
  for (const extra of [{ bruto: {} }, { cargaPorFato: () => [] }]) {
    const msgs = validarConfigDeConhecimento({ ...entrada(extra), temCapacidadeDeConhecimento: false });
    assert.equal(msgs.length, 1);
    assert.match(msgs[0], /R16/);
  }
});

test('R15: cargaPorFato que não é função', () => {
  const msgs = validarConfigDeConhecimento(entrada({ cargaPorFato: 'oi' }));
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /R15/);
  assert.match(msgs[0], /cargaPorFato/);
});

test('R15: conhecimento que não é objeto', () => {
  for (const bruto of [null, 'x', 3, []]) {
    const msgs = validarConfigDeConhecimento({ ...entrada(), bruto, normalizado: normalizarConhecimento(bruto) });
    assert.equal(msgs.length, 1, JSON.stringify(bruto));
    assert.match(msgs[0], /R15/);
    assert.match(msgs[0], /objeto/);
  }
});

test('R15: tetoSemantico que não é inteiro >= 0', () => {
  for (const tetoSemantico of ['8000', -1, 1.5, null, NaN]) {
    const bruto = { tetoSemantico };
    const msgs = validarConfigDeConhecimento(entrada({ bruto }));
    assert.equal(msgs.length, 1, JSON.stringify(tetoSemantico));
    assert.match(msgs[0], /R15/);
    assert.match(msgs[0], /tetoSemantico/);
  }
});

test('R15: prioridade que não é número', () => {
  for (const campo of ['prioridade', 'prioridadeDoPiso', 'prioridadeDoIndice']) {
    const msgs = validarConfigDeConhecimento(entrada({ bruto: { [campo]: '50.5' } }));
    assert.equal(msgs.length, 1, campo);
    assert.match(msgs[0], new RegExp(campo));
  }
  const infinita = validarConfigDeConhecimento(entrada({ bruto: { prioridade: Infinity } }));
  assert.equal(infinita.length, 1);
});

test('R15: empate de prioridade com o bloco de capacidades, entre os blocos de conhecimento e com contribuição estável do host', () => {
  const comCapacidades = validarConfigDeConhecimento(entrada({ bruto: { prioridade: 50 } }));
  assert.equal(comCapacidades.length, 1);
  assert.match(comCapacidades[0], /R15/);
  assert.match(comCapacidades[0], /capacidades de ação/);

  const entreSi = validarConfigDeConhecimento(entrada({ bruto: { prioridade: 60, prioridadeDoPiso: 60 } }));
  assert.equal(entreSi.length, 1);
  assert.match(entreSi[0], /mesma prioridade \(60\)/);

  const comContribuicao = validarConfigDeConhecimento({
    ...entrada(), prioridadesEstaveisDoHost: [{ ref: 'host/base/regra', priority: 50.5 }],
  });
  assert.equal(comContribuicao.length, 1);
  assert.match(comContribuicao[0], /host\/base\/regra/);
});

test('R15: a posição do host vale em relação à prioridadeDasCapacidades dele', () => {
  const n = normalizarConhecimento({ prioridade: 70 }, { prioridadeDasCapacidades: 70 });
  const msgs = validarConfigDeConhecimento({ ...entrada(), bruto: { prioridade: 70 }, normalizado: n, prioridadeDasCapacidades: 70 });
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /\(70\)/);
});

// S-1: bloco `estavel` depois de um `volatil` pela prioridade vira volátil de fato — aviso, nunca recusa.
test('S-1: os padrões não avisam (estáveis antes do volátil)', () => {
  assert.deepEqual(avisosDeClasseDoConhecimento(normalizarConhecimento(undefined)), []);
});

test('S-1: guia de piso estável com posição depois dos carregados (volátil) avisa, nomeando os dois', () => {
  const avisos = avisosDeClasseDoConhecimento(normalizarConhecimento({ prioridadeDoPiso: 60 }));
  assert.equal(avisos.length, 1, avisos.join(' | '));
  assert.match(avisos[0], /guias de piso/);
  assert.match(avisos[0], /guias carregados/);
  assert.match(avisos[0], /volátil de fato/);
  // não é recusa: a validação segue aceitando a combinação
  const normalizado = normalizarConhecimento({ prioridadeDoPiso: 60 });
  assert.deepEqual(validarConfigDeConhecimento({ bruto: { prioridadeDoPiso: 60 }, normalizado, temCapacidadeDeConhecimento: true }), []);
});

test('S-1: guias carregados marcados estáveis, ou tudo volátil, não avisam; classe inválida fica para a R15', () => {
  assert.deepEqual(avisosDeClasseDoConhecimento(normalizarConhecimento({ classe: 'estavel' })), []);
  assert.deepEqual(avisosDeClasseDoConhecimento(normalizarConhecimento({ classe: 'volatil', classeDoPiso: 'volatil', classeDoIndice: 'volatil' })), []);
  assert.deepEqual(avisosDeClasseDoConhecimento(normalizarConhecimento({ classe: 'xx', prioridadeDoPiso: 60 })), []);
});

test('S-1: a montagem avisa no console e não recusa', async () => {
  const { montarConhecimento, ESTADO_INICIAL, TEXTO_DO_TURNO } = await import('./helpers-conhecimento.js');
  const avisos = [];
  const original = console.warn;
  console.warn = (...a) => { avisos.push(a.join(' ')); };
  try {
    const { o } = montarConhecimento({
      capacidades: [{ id: 'guia', tipo: 'conhecimento', piso: true, descricao: 'd', semanticText: 'x', instrucoes: 'I', itens: [{ id: 'a', resumo: 'r', texto: 't' }] }],
      extra: { conhecimento: { prioridadeDoPiso: 60 } },
    });
    await o.executarTurno({ texto: TEXTO_DO_TURNO, estado: ESTADO_INICIAL, ctx: {} });
    await o.fechar();
  } finally { console.warn = original; }
  assert.ok(avisos.some((a) => /volátil de fato/.test(a)), avisos.join(' | '));
});
