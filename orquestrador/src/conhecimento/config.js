// Configuração da capacidade de conhecimento (`config.conhecimento`) e recusas R15 e R16.
//
// O LUGAR de cada bloco no prompt é do HOST, não regra fixa da fábrica (K20): a fábrica traz um padrão e o host o
// troca com um número. Regra de cache que orienta o padrão: o mais estável vem antes. Padrões, em relação à
// posição do bloco de capacidades de ação (`P`, padrão 50):
//
//   índice de conhecimento       P - 0.4   estável, antes das capacidades (a lista que aponta para elas)
//   capacidades de ação          P
//   guias de piso                P + 0.25  estável, logo depois das capacidades
//   guias carregados             P + 0.5   VOLÁTIL: com `separarSystemVolatil` o corte estável cai antes dele
//
// Posição NÃO é classe: o índice e os guias de piso são sempre estáveis, e os guias carregados são sempre
// voláteis — isso decorre do que cada um é. O host escolhe a ordem, e paga o custo de cache dela (quem pôs um bloco
// estável depois de um volátil, ou o contrário, lê a mudança de prefixo no `corte` do system).
//
// Puro: não importa nada de fora do módulo.

export const TETO_SEMANTICO_PADRAO = 8000;

/** Posição padrão do bloco de capacidades de ação (a do prompt-builder). */
const PRIORIDADE_DAS_CAPACIDADES_PADRAO = 50;

/**
 * Aplica os padrões. Valor fornecido NÃO é corrigido: o que estiver fora do domínio segue até
 * `validarConfigDeConhecimento`, que o recusa (corrigir em silêncio esconderia o erro do host).
 * @param {object | undefined} bruto `config.conhecimento`
 * @param {{ prioridadeDasCapacidades?: number }} [base]
 * @returns {{ prioridade: number, prioridadeDoPiso: number, prioridadeDoIndice: number,
 *             tetoSemantico: number, cabecalhoDoIndice: string | undefined }}
 */
export function normalizarConhecimento(bruto, { prioridadeDasCapacidades = PRIORIDADE_DAS_CAPACIDADES_PADRAO } = {}) {
  const c = bruto !== null && typeof bruto === 'object' ? bruto : {};
  return {
    prioridade: c.prioridade === undefined ? prioridadeDasCapacidades + 0.5 : c.prioridade,
    prioridadeDoPiso: c.prioridadeDoPiso === undefined ? prioridadeDasCapacidades + 0.25 : c.prioridadeDoPiso,
    prioridadeDoIndice: c.prioridadeDoIndice === undefined ? prioridadeDasCapacidades - 0.4 : c.prioridadeDoIndice,
    tetoSemantico: c.tetoSemantico === undefined ? TETO_SEMANTICO_PADRAO : c.tetoSemantico,
    cabecalhoDoIndice: c.cabecalhoDoIndice,
  };
}

const ehNumero = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Recusas R15 e R16. Devolve as mensagens (vazio = ok). Sem `conhecimento`, sem `cargaPorFato` e sem capacidade de
 * conhecimento, nada é conferido.
 *
 * R15 — valor fora do domínio: `cargaPorFato` que não é função; `conhecimento` que não é objeto; `tetoSemantico`
 *   que não é inteiro ≥ 0 (0 = nenhum item pela semântica); prioridade que não é número; prioridade igual à de
 *   outro bloco do mesmo nível (capacidades de ação, índice de conhecimento, guias de piso, guias carregados) ou
 *   à de uma contribuição de piso estável do host. O empate estoura no `acumular`, no meio da sessão, quando o
 *   segundo bloco ganha conteúdo; aqui ele vira erro de montagem.
 * R16 — `conhecimento` ou `cargaPorFato` sem nenhuma capacidade de conhecimento: campo ligado sem efeito esconde
 *   esquecimento (a mesma lógica da R9).
 *
 * @param {{ bruto: any, cargaPorFato: any, normalizado: ReturnType<typeof normalizarConhecimento>,
 *           temCapacidadeDeConhecimento: boolean, prioridadeDasCapacidades?: number,
 *           prioridadesEstaveisDoHost?: Array<{ ref: string, priority: number }> }} entrada
 * @returns {string[]}
 */
export function validarConfigDeConhecimento({
  bruto, cargaPorFato, normalizado, temCapacidadeDeConhecimento,
  prioridadeDasCapacidades = PRIORIDADE_DAS_CAPACIDADES_PADRAO, prioridadesEstaveisDoHost = [],
}) {
  const declarou = bruto !== undefined || cargaPorFato !== undefined;
  // Com capacidade de conhecimento e sem o campo, valem os padrões — e os padrões também podem empatar com uma
  // contribuição do host. Sem nenhuma das duas coisas não há o que conferir.
  if (!declarou && !temCapacidadeDeConhecimento) return [];
  const erros = [];
  if (declarou && !temCapacidadeDeConhecimento) {
    erros.push(
      'R16: `conhecimento`/`cargaPorFato` declarado sem nenhuma capacidade de conhecimento (`tipo: \'conhecimento\'`) — '
      + 'o campo ficaria ligado sem efeito. Declare a capacidade ou tire o campo.',
    );
  }
  if (cargaPorFato !== undefined && typeof cargaPorFato !== 'function') {
    erros.push('R15: `cargaPorFato` deve ser uma função (ctx) => lista de referências.');
  }
  if (bruto !== undefined && (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto))) {
    erros.push('R15: `conhecimento` deve ser um objeto.');
    return erros;
  }
  if (!Number.isInteger(normalizado.tetoSemantico) || normalizado.tetoSemantico < 0) {
    erros.push(`R15: conhecimento.tetoSemantico deve ser um inteiro ≥ 0 (recebido ${JSON.stringify(normalizado.tetoSemantico)}).`);
  }
  if (normalizado.cabecalhoDoIndice !== undefined && typeof normalizado.cabecalhoDoIndice !== 'string') {
    erros.push('R15: conhecimento.cabecalhoDoIndice deve ser um texto.');
  }
  const posicoes = [
    ['prioridade', normalizado.prioridade],
    ['prioridadeDoPiso', normalizado.prioridadeDoPiso],
    ['prioridadeDoIndice', normalizado.prioridadeDoIndice],
  ];
  let posicoesValidas = true;
  for (const [nome, valor] of posicoes) {
    if (!ehNumero(valor)) {
      erros.push(`R15: conhecimento.${nome} deve ser um número (recebido ${JSON.stringify(valor)}).`);
      posicoesValidas = false;
    }
  }
  if (posicoesValidas) {
    /** @type {Map<number, string[]>} */
    const porPosicao = new Map();
    const ocupar = (posicao, quem) => porPosicao.set(posicao, [...(porPosicao.get(posicao) ?? []), quem]);
    ocupar(prioridadeDasCapacidades, 'o bloco de capacidades de ação');
    ocupar(normalizado.prioridadeDoIndice, 'conhecimento.prioridadeDoIndice (índice de conhecimento)');
    ocupar(normalizado.prioridadeDoPiso, 'conhecimento.prioridadeDoPiso (guias de piso)');
    ocupar(normalizado.prioridade, 'conhecimento.prioridade (guias carregados)');
    for (const { ref, priority } of prioridadesEstaveisDoHost) if (ehNumero(priority)) ocupar(priority, `a contribuição ${ref}`);
    for (const [posicao, quem] of porPosicao) {
      if (quem.length > 1) erros.push(`R15: mesma prioridade (${posicao}) em ${quem.join(' e ')} — o empate estouraria no meio da sessão.`);
    }
  }
  return erros;
}
