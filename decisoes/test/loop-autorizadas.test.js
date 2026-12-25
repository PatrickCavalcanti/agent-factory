import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rodarLoop, PISO_ESCRITA, PISO_MANDA_AGORA, TETO_PEDE_A_MAIS, PISO_CONJUNTO_ESCRITA } from '../src/loop/index.js';
import { perguntasDoPasso } from '../src/loop/passo.js';

const luz = { nome: 'autorizada_a1', descricao: 'ligar luz do escritório', capacidade: 'mcp-ha', autorizada: { id: 'a1', args: { area: 'escritório' } }, params: async () => [] };
const leitura = { nome: 'task_listar', descricao: 'lista', capacidade: 'tarefas', params: async () => [] };
function clienteQue(acao, conf, probs, mandaAgora = { noul: 0.95 }, pedeAMais = { noul: 0.1 }) {
  const chamadas = [];
  return { chamadas, async decidir({ state, questions }) {
    chamadas.push({ state, questions });
    return { answers: { acao: { choice: chamadas.length === 1 ? acao : 'pronto', confidence: conf, probabilities: probs ?? { [acao]: conf } }, mais: { choice: 'nao', confidence: 0.99 }, ...(mandaAgora ? { manda_agora: mandaAgora } : {}), ...(pedeAMais ? { pede_a_mais: pedeAMais } : {}) }, ms: 3 };
  } };
}
const base = { candidatas: [], comArgs: [], rastro: [] };

test('pergunta marca AUTORIZADA e inclui exceção só quando há autorizada', () => {
  const q = perguntasDoPasso({ ...base, funcoes: [luz] });
  assert.match(JSON.stringify(q.acao), /AUTORIZADA/);
  assert.match(JSON.stringify(q.acao), /exceção/);
  assert.doesNotMatch(JSON.stringify(perguntasDoPasso({ ...base, funcoes: [leitura] }).acao), /AUTORIZADA|exceção/);
});

test('escrita com confiança alta executa e a flag chega à pergunta', async () => {
  const chamadas = [];
  const cliente = clienteQue(luz.nome, 0.95);
  const r = await rodarLoop({ pergunta: 'Liga a luz.', espaco: { funcoes: [luz], candidatas: [] }, cliente, executar: async (fn) => { chamadas.push(fn); return '{"ok":true}'; } });
  assert.deepEqual(chamadas.map(f => f.nome), [luz.nome]);
  assert.deepEqual(chamadas[0].autorizada, luz.autorizada);
  assert.equal(r.rastro[0].fn, luz.nome);
  assert.match(JSON.stringify(cliente.chamadas[0].questions.acao), /AUTORIZADA/);
  assert.ok(!Object.keys(cliente.chamadas[0].questions).some(k => k.startsWith('arg_')));
});

test('escrita abaixo de 0,7 não executa e vai para o modelo', async () => {
  assert.equal(PISO_ESCRITA, 0.7);
  const chamadas = [];
  const r = await rodarLoop({ pergunta: 'Liga a luz.', espaco: { funcoes: [luz], candidatas: [] }, cliente: clienteQue(luz.nome, 0.55), executar: async (fn) => { chamadas.push(fn.nome); return '{}'; } });
  assert.deepEqual(chamadas, []);
  assert.equal(r.estado, 'pronto');
  assert.deepEqual(r.paraOModelo, [{ nome: luz.nome, capacidade: luz.capacidade }]);
});

test('leitura continua executando a 0,55', async () => {
  const chamadas = [];
  await rodarLoop({ pergunta: 'minhas tarefas', espaco: { funcoes: [leitura], candidatas: [] }, cliente: clienteQue(leitura.nome, 0.55), executar: async fn => { chamadas.push(fn.nome); return '[]'; } });
  assert.deepEqual(chamadas, [leitura.nome]);
});

test('cortes.escrita é configurável e respeita o piso geral', async () => {
  for (const [cortes, esperado] of [[{ escrita: 0.5 }, [luz.nome]], [{ escrita: 0.5, execucao: 0.6 }, []]]) {
    const chamadas = [];
    await rodarLoop({ pergunta: 'Liga a luz.', espaco: { funcoes: [luz], candidatas: [] }, cortes, cliente: clienteQue(luz.nome, 0.55), executar: async fn => { chamadas.push(fn.nome); return '{}'; } });
    assert.deepEqual(chamadas, esperado);
  }
});

test('soma de probabilidades não promove ação autorizada abaixo do corte de ação', async () => {
  const chamadas = [];
  const r = await rodarLoop({ pergunta: 'Liga a luz.', espaco: { funcoes: [luz, leitura], candidatas: [] }, cortes: { acao: 0.8, escrita: 0.5 }, cliente: clienteQue(luz.nome, 0.55, { [luz.nome]: 0.55, [leitura.nome]: 0.4 }), executar: async fn => { chamadas.push(fn.nome); return '{}'; } });
  assert.deepEqual(chamadas, []);
  assert.equal(r.estado, 'pronto');
});

test('com ação autorizada, nenhum texto manda escolher `pronto` para toda escrita; sem ela, o texto é o de sempre', () => {
  const com = perguntasDoPasso({ ...base, funcoes: [luz] }).acao;
  const sem = perguntasDoPasso({ ...base, funcoes: [leitura] }).acao;
  assert.match(com.criteria.pronto, /escrita que nenhuma opção AUTORIZADA faz/);
  assert.match(com.instructions, /escrita \(criar, editar, apagar\) que nenhuma opção AUTORIZADA faz/);
  assert.match(JSON.stringify(sem), /é uma ação de escrita \(criar, editar, apagar\), ou/);
  assert.match(sem.criteria.pronto, /é pedido de escrita, ou/);
});

test('ação autorizada não gasta vaga das funções que recebem perguntas de argumento', async () => {
  const opcao = { nome: 'p', obrigatoria: false, opcoes: [{ valor: 'x' }] };
  const leituras = ['l1', 'l2', 'l3'].map((nome) => ({ nome, descricao: nome, capacidade: 'c', params: async () => [opcao] }));
  const autorizadas = ['a1', 'a2', 'a3'].map((id) => ({ ...luz, nome: `autorizada_${id}`, autorizada: { id, args: {} } }));
  const cliente = clienteQue('pronto', 0.95);
  await rodarLoop({ pergunta: 'minhas tarefas', espaco: { funcoes: [...autorizadas, ...leituras], candidatas: [] }, cliente, executar: async () => '{}' });
  assert.deepEqual(Object.keys(cliente.chamadas[0].questions).filter((k) => k.startsWith('arg_')), ['arg_l1_p', 'arg_l2_p', 'arg_l3_p']);
});

test('a conferência do pedido só é perguntada quando há ação autorizada', () => {
  const q = perguntasDoPasso({ ...base, funcoes: [luz, leitura] });
  assert.match(JSON.stringify(q.manda_agora), /ligar luz do escritório/);
  assert.doesNotMatch(JSON.stringify(q.manda_agora), /task_listar|"lista"/);
  assert.match(JSON.stringify(q.pede_a_mais), /ligar luz do escritório/);
  assert.equal('pede_a_mais' in perguntasDoPasso({ ...base, funcoes: [leitura] }), false);
  assert.equal('manda_agora' in perguntasDoPasso({ ...base, funcoes: [leitura] }), false);
});

test('ação escolhida com certeza, mas o pedido sozinho não a manda fazer: não executa e vai para o modelo', async () => {
  assert.equal(PISO_MANDA_AGORA, 0.5);
  for (const resposta of [{ noul: 0.32 }, { noul: Number.NaN }, { noul: 1.7 }, { noul: '0.9' }, null]) {
    const chamadas = [];
    const r = await rodarLoop({ pergunta: 'ok', espaco: { funcoes: [luz], candidatas: [] }, cliente: clienteQue(luz.nome, 0.95, undefined, resposta), executar: async (fn) => { chamadas.push(fn.nome); return '{}'; } });
    assert.deepEqual(chamadas, [], JSON.stringify(resposta));
    assert.equal(r.estado, 'pronto');
    assert.deepEqual(r.paraOModelo, [{ nome: luz.nome, capacidade: luz.capacidade }]);
    assert.equal(r.passos[0].semOrdemNoPedido, true);
  }
});

test('o pedido traz detalhe que a ação pronta perderia: não executa e vai para o modelo', async () => {
  assert.equal(TETO_PEDE_A_MAIS, 0.45);
  for (const resposta of [{ noul: 0.9 }, { noul: Number.NaN }, null]) {
    const chamadas = [];
    const r = await rodarLoop({ pergunta: 'cria a nota com arroz', espaco: { funcoes: [luz], candidatas: [] }, cliente: clienteQue(luz.nome, 0.95, undefined, { noul: 0.95 }, resposta), executar: async (fn) => { chamadas.push(fn.nome); return '{}'; } });
    assert.deepEqual(chamadas, [], JSON.stringify(resposta));
    assert.deepEqual(r.paraOModelo, [{ nome: luz.nome, capacidade: luz.capacidade }]);
    assert.equal(r.passos[0].pedidoTrazMais, true);
  }
});

test('três notas só um pouco acima do limite, juntas, não bastam; com uma delas firme, basta', async () => {
  const roda = async (conf, manda, mais) => {
    const chamadas = [];
    const r = await rodarLoop({ pergunta: 'liga a luz do escritório', espaco: { funcoes: [luz], candidatas: [] }, cliente: clienteQue(luz.nome, conf, undefined, { noul: manda }, { noul: mais }), executar: async (fn) => { chamadas.push(fn.nome); return '{}'; } });
    return { chamadas, r };
  };
  assert.equal(PISO_CONJUNTO_ESCRITA, 0.46);
  // Medido em 24/12: "Cria uma nota de receitas" com a ação "criar nota do dia" autorizada.
  const fraco = await roda(0.76, 0.7, 0.32);
  assert.deepEqual(fraco.chamadas, []);
  assert.deepEqual(fraco.r.paraOModelo, [{ nome: luz.nome, capacidade: luz.capacidade }]);
  assert.equal(fraco.r.passos[0].notaConjuntaBaixa, true);
  // Medido no app: "Cria a nota do ponto", logo depois de pré-carregá-la.
  assert.deepEqual((await roda(0.78, 0.93, 0.16)).chamadas, [luz.nome]);
});

test('pedido que não diz qual é a ação do rótulo não a executa, por mais altas que sejam as notas', async () => {
  const roda = async (pergunta, rotulo) => {
    const chamadas = [];
    const r = await rodarLoop({ pergunta, espaco: { funcoes: [{ ...luz, descricao: rotulo }], candidatas: [] }, cliente: clienteQue(luz.nome, 0.95, undefined, { noul: 0.95 }, { noul: 0.05 }), executar: async (fn) => { chamadas.push(fn.nome); return '{}'; } });
    return { chamadas, r };
  };
  for (const [pedido, rotulo] of [['Cria uma nota nova', 'criar nota do dia'], ['Cria uma nota', 'criar nota do dia'], ['Liga a tomada da bancada', 'ligar a luz da bancada'], ['Abre outra nota', 'criar nota do dia'], ['Cria nota nova aí', 'criar nota do dia'], ['Bom dia, cria uma nota', 'criar nota do dia'], ['Vou entrar em reunião, cria uma nota', 'criar nota de reunião'], ['Bom dia, cria nota', 'criar nota do dia'], ['Cria nota', 'criar nota do dia']]) {
    const { chamadas, r } = await roda(pedido, rotulo);
    assert.deepEqual(chamadas, [], pedido);
    assert.deepEqual(r.paraOModelo, [{ nome: luz.nome, capacidade: luz.capacidade }]);
    assert.equal(r.passos[0].naoDizORotulo, true);
  }
  for (const [pedido, rotulo] of [['Liga a luz.', 'ligar luz do escritório'], ['Liga a luz da sala', 'ligar as luzes da sala'], ['Liga as luzes do escritório', 'ligar luz do escritório'], ['Bom dia, cria a nota do dia', 'criar nota do dia'], ['Avisa João que eu cheguei', 'avisar o João que cheguei'], ['Cria nota', 'criar nota'], ['Cria uma nota do dia', 'criar nota do dia'], ['Cria a nota do café', 'criação da nota do café'], ['Cria a nota do DIA de novo', 'criar nota do dia'], ['acende a luz da bancada', 'ligar a luz da bancada'], ['Acende de novo a da bancada', 'ligar a luz da bancada'], ['Faz a nota de reuniao', 'criar nota de reunião'], ['Cria a nota', 'criar nota'], ['Manda o relatório semanal', 'enviar o relatório semanal por e-mail'], ['Liga o ar do escritório', 'ligar o ar do escritório']]) {
    assert.deepEqual((await roda(pedido, rotulo)).chamadas, [luz.nome], pedido);
  }
});

test('leitura não depende da conferência do pedido', async () => {
  const chamadas = [];
  await rodarLoop({ pergunta: 'minhas tarefas', espaco: { funcoes: [luz, leitura], candidatas: [] }, cliente: clienteQue(leitura.nome, 0.9, undefined, { noul: 0.05 }), executar: async (fn) => { chamadas.push(fn.nome); return '[]'; } });
  assert.deepEqual(chamadas, [leitura.nome]);
});
