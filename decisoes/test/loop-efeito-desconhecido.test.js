import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rodarLoop } from '../src/loop/index.js';

const luz = {
  nome: 'autorizada_a1',
  descricao: 'ligar luz do escritório',
  capacidade: 'mcp-ha',
  autorizada: { id: 'a1', args: { area: 'escritório' } },
  params: async () => [],
};

const leitura = {
  nome: 'task_listar',
  descricao: 'lista tarefas',
  capacidade: 'tarefas',
  params: async () => [],
};

function clienteQue(acao, conf) {
  const chamadas = [];
  return {
    chamadas,
    async decidir({ state, questions }) {
      chamadas.push({ state, questions });
      return {
        answers: {
          acao: { choice: chamadas.length === 1 ? acao : 'pronto', confidence: conf, probabilities: { [acao]: conf } },
          mais: { choice: 'nao', confidence: 0.99 }, manda_agora: { noul: 0.95 }, pede_a_mais: { noul: 0.1 },
        },
        ms: 3,
      };
    },
  };
}

test('ação autorizada cujo executar estoura prazo -> efeitoDesconhecido: true, erro: prazo da execução, estado: estourado', async () => {
  const r = await rodarLoop({
    pergunta: 'Liga a luz.',
    espaco: { funcoes: [luz], candidatas: [] },
    cliente: clienteQue(luz.nome, 0.95),
    executar: async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return '{}';
    },
    orcamento: { prazoTotalMs: 400, prazoPassoMs: 200 },
  });

  assert.equal(r.estado, 'estourado');
  assert.equal(r.rastro.length, 1);
  assert.equal(r.rastro[0].efeitoDesconhecido, true);
  assert.equal(r.rastro[0].erro, 'prazo da execução');
});

test('função de leitura cujo executar estoura prazo -> efeitoDesconhecido indefinido', async () => {
  const r = await rodarLoop({
    pergunta: 'listar tarefas',
    espaco: { funcoes: [leitura], candidatas: [] },
    cliente: clienteQue(leitura.nome, 0.95),
    executar: async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return '[]';
    },
    orcamento: { prazoTotalMs: 400, prazoPassoMs: 200 },
  });

  assert.equal(r.estado, 'estourado');
  assert.equal(r.rastro.length, 1);
  assert.equal(r.rastro[0].efeitoDesconhecido, undefined);
  assert.equal(r.rastro[0].erro, 'prazo da execução');
});

const comOrcamento = { prazoTotalMs: 1000, prazoPassoMs: 500 };

/** Roda UMA execução de `fn` e devolve o resultado do loop. */
function rodarCom(fn, executar, extra = {}) {
  return rodarLoop({
    pergunta: 'Liga a luz.',
    espaco: { funcoes: [fn], candidatas: [] },
    cliente: clienteQue(fn.nome, 0.95),
    executar,
    orcamento: comOrcamento,
    ...extra,
  });
}

test('execução que lança erro comum numa autorizada -> efeitoDesconhecido: true (pode ter acontecido)', async () => {
  const r = await rodarCom(luz, async () => { throw new Error('conexão caiu'); });

  assert.equal(r.rastro.length, 1);
  assert.equal(r.rastro[0].efeitoDesconhecido, true);
  assert.equal(r.rastro[0].erro, 'conexão caiu');
});

test('rejeição com falhaConfirmada numa autorizada -> falha comum, sem a marca', async () => {
  const r = await rodarCom(luz, async () => { throw Object.assign(new Error('permissão negada'), { falhaConfirmada: true }); });

  assert.equal(r.rastro[0].erro, 'permissão negada');
  assert.equal(r.rastro[0].efeitoDesconhecido, undefined);
});

test('{ ok: false } devolvido por uma autorizada -> falha confirmada, sem a marca', async () => {
  const r = await rodarCom(luz, async () => ({ ok: false, error: { message: 'dispositivo offline' } }));

  assert.equal(r.rastro[0].erro, 'dispositivo offline');
  assert.equal(r.rastro[0].efeitoDesconhecido, undefined);
});

test('leitura que lança -> sem a marca', async () => {
  const r = await rodarCom(leitura, async () => { throw new Error('conexão caiu'); });

  assert.equal(r.rastro[0].erro, 'conexão caiu');
  assert.equal(r.rastro[0].efeitoDesconhecido, undefined);
});

test('rejeição sem texto continua sendo erro: nunca vira sucesso', async () => {
  const r = await rodarCom(luz, () => Promise.reject(''));

  assert.ok(r.rastro[0].erro, 'rejeição vazia saiu como sucesso');
  assert.equal(r.rastro[0].efeitoDesconhecido, true);
});

test('turno cancelado durante a execução -> estado cancelado, com a marca', async () => {
  const turno = new AbortController();
  const r = await rodarCom(luz, () => {
    turno.abort();
    return new Promise(() => {});
  }, { signal: turno.signal });

  assert.equal(r.estado, 'cancelado');
  assert.equal(r.rastro[0].erro, 'cancelado');
  assert.equal(r.rastro[0].efeitoDesconhecido, true);
});

// Os dois relógios do motor (o da corrida e o do sinal) vencem juntos: quem chamou `executar` precisa ver o sinal
// abortado qualquer que seja o que dispare primeiro. Várias durações porque o empate depende da fração do milissegundo.
// Folga: o motor só executa se sobrarem 150 ms depois da decisão; com prazo curto, uma máquina carregada nem chega lá.
for (const [rotulo, fn] of [['escrita autorizada', luz], ['leitura', leitura]]) {
  test(`prazo do loop estourado aborta o sinal entregue a executar: ${rotulo}`, async () => {
    for (let i = 0; i < 12; i += 1) {
      let sinal;
      const r = await rodarCom(fn, (_fn, _args, s) => {
        sinal = s;
        return new Promise(() => {});
      }, { orcamento: { prazoTotalMs: 400 + i, prazoPassoMs: 200 } });

      assert.equal(r.rastro[0].erro, 'prazo da execução');
      assert.equal(sinal.aborted, true, `sinal não abortado com prazo de ${400 + i} ms`);
    }
  });
}
