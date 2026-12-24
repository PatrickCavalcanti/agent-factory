import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rodarLoop } from '../src/loop/index.js';

const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const luz = { nome: 'autorizada_a1', descricao: 'ligar luz', capacidade: 'mcp-ha', autorizada: { id: 'a1', args: {} }, params: async () => [] };
const leitura = { nome: 'task_listar', descricao: 'lista tarefas', capacidade: 'tarefas', params: async () => [] };

function clienteQue(acao) {
  let passos = 0;
  return { async decidir() {
    passos += 1;
    return { answers: {
      acao: { choice: passos === 1 ? acao : 'pronto', confidence: 0.95, probabilities: { [acao]: 0.95 } },
      mais: { choice: 'nao', confidence: 0.99 }, manda_agora: { noul: 0.95 }, pede_a_mais: { noul: 0.1 },
    }, ms: 1 };
  } };
}

/** Roda o loop com uma ferramenta que leva `demoraMs` e obedece ao sinal. */
async function rodar({ fn = luz, demoraMs = 800, orcamento = { prazoTotalMs: 400, prazoPassoMs: 200 }, signal, semAoAdiar = false }) {
  const visto = { adiadas: [], gravou: false, sinal: null };
  const t0 = performance.now();
  let acabou;
  visto.fim = new Promise((resolve) => { acabou = resolve; });
  const saida = await rodarLoop({
    pergunta: 'Liga a luz.', espaco: { funcoes: [fn], candidatas: [] }, cliente: clienteQue(fn.nome), orcamento, signal,
    executar: async (_fn, _args, sinal) => {
      visto.sinal = sinal;
      await espera(demoraMs);
      if (!sinal.aborted) visto.gravou = true;
      acabou();
      return '{"ok":true}';
    },
    ...(semAoAdiar ? {} : { aoAdiar: (a) => visto.adiadas.push(a) }),
  });
  return { saida, visto, ms: performance.now() - t0 };
}

test('passou da espera: o loop segue, avisa uma vez e a escrita termina sem ser abortada', async () => {
  const { saida, visto } = await rodar({});
  assert.equal(saida.estado, 'estourado');
  assert.equal(saida.motivo, 'ação em segundo plano');
  assert.equal(saida.rastro[0].emAndamento, true);
  assert.equal('erro' in saida.rastro[0], false);
  assert.equal(saida.rastro[0].efeitoDesconhecido, undefined);
  assert.equal(visto.adiadas.length, 1);
  assert.equal(visto.adiadas[0].fn, luz);
  assert.equal(visto.gravou, false);
  await visto.fim;
  assert.equal(visto.sinal.aborted, false);
  assert.equal(visto.gravou, true);
});

test('terminou dentro da espera: sucesso comum, sem adiar', async () => {
  const { saida, visto } = await rodar({ demoraMs: 20 });
  assert.equal(saida.estado, 'pronto');
  assert.equal(saida.rastro[0].emAndamento, undefined);
  assert.equal(visto.adiadas.length, 0);
});

test('esperaMs da ação vale sobre a sobra do loop, para menos e para mais', async () => {
  const curta = await rodar({ fn: { ...luz, autorizada: { ...luz.autorizada, esperaMs: 100 } }, orcamento: { prazoTotalMs: 4000, prazoPassoMs: 200 } });
  assert.equal(curta.saida.rastro[0].emAndamento, true);
  assert.ok(curta.ms < 700, `esperou ${curta.ms} ms`);
  const longa = await rodar({ fn: { ...luz, autorizada: { ...luz.autorizada, esperaMs: 3000 } }, demoraMs: 600 });
  assert.equal(longa.saida.rastro[0].emAndamento, undefined);
  assert.equal(longa.saida.rastro[0].erro, undefined);
  assert.equal(longa.visto.gravou, true);
});

test('Parar durante a espera cancela; Parar depois de solta não alcança a ação', async () => {
  const antes = new AbortController();
  setTimeout(() => antes.abort(), 100);
  const a = await rodar({ signal: antes.signal });
  assert.equal(a.saida.estado, 'cancelado');
  assert.equal(a.visto.sinal.aborted, true);
  assert.equal(a.visto.adiadas.length, 0);
  assert.equal(a.saida.rastro[0].efeitoDesconhecido, true);

  const depois = new AbortController();
  const d = await rodar({ signal: depois.signal });
  depois.abort();
  await d.visto.fim;
  assert.equal(d.visto.sinal.aborted, false);
  assert.equal(d.visto.gravou, true);
});

test('leitura, ou host sem aoAdiar: no prazo o sinal é abortado, como antes', async () => {
  const l = await rodar({ fn: leitura });
  assert.equal(l.saida.rastro[0].erro, 'prazo da execução');
  assert.equal(l.visto.adiadas.length, 0);
  assert.equal(l.visto.sinal.aborted, true);
  const s = await rodar({ semAoAdiar: true });
  assert.equal(s.saida.rastro[0].efeitoDesconhecido, true);
  assert.equal(s.saida.rastro[0].emAndamento, undefined);
  assert.equal(s.visto.sinal.aborted, true);
});

test('aoAdiar que lança não derruba o loop', async () => {
  const saida = await rodarLoop({
    pergunta: 'Liga a luz.', espaco: { funcoes: [luz], candidatas: [] }, cliente: clienteQue(luz.nome),
    orcamento: { prazoTotalMs: 400, prazoPassoMs: 200 }, executar: () => espera(600), aoAdiar: () => { throw new Error('host'); },
  });
  assert.equal(saida.rastro[0].emAndamento, true);
});
