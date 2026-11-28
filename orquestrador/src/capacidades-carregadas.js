// Configuração das capacidades de AÇÃO carregadas (`config.capacidadesCarregadas`, 0.4.1) e recusa R18.
//
// Capacidade de ação carregada = a que entrou no prompt sem ser de piso: por chave (`cargaPorChave`), por fato
// (`cargaPorFato`), por ranking semântico ou por pedido do modelo (`load_capability`). Até a 0.4.0 ela era desenhada
// dentro do bloco `<capabilities>`, que fica na parte ESTÁVEL do system. Dois jobs com chaves diferentes carregam
// capacidades diferentes, então a mensagem estável deles divergia a partir da primeira capacidade carregada e o cache de
// prompt entre jobs perdia esse trecho. A capacidade de conhecimento já resolvia isso com uma seção volátil
// (`conhecimento.classe`); esta opção dá o mesmo à capacidade de ação.
//
// O host escolhe a CLASSE do bloco e a POSIÇÃO dele. Só a posição e a classe mudam: o que entra no prompt, as funções
// disponíveis, o `can`, o despejo, o acumulado entre turnos e o índice de capacidades são os mesmos.
//
//   bloco de capacidades de piso     P          estável (o `<capabilities>` de sempre, só com as de piso)
//   capacidades carregadas           P + 0.75   VOLÁTIL com `classe: 'volatil'`: depois do corte do system
//
// Padrão: `classe: 'estavel'`, que é o comportamento de hoje, byte a byte (as carregadas ficam em `<capabilities>`).
// A `prioridade` só tem efeito com `classe: 'volatil'` (com 'estavel' não existe seção própria para posicionar).
// O padrão P + 0.75 cai depois dos três blocos do conhecimento (P − 0.4, P + 0.25, P + 0.5), para não empatar com eles.
//
// Puro: não importa nada de fora do módulo.

/** Classe padrão: o comportamento de antes (as carregadas dentro do `<capabilities>` estável). */
export const CLASSE_PADRAO_DAS_CARREGADAS = 'estavel';
const CLASSES_VALIDAS = ['estavel', 'volatil'];

/** Posição padrão do bloco de capacidades de ação (a do prompt-builder). */
const PRIORIDADE_DAS_CAPACIDADES_PADRAO = 50;

const ehNumero = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Aplica os padrões. Valor fornecido NÃO é corrigido: o que estiver fora do domínio segue até
 * `validarConfigDeCapacidadesCarregadas`, que o recusa (corrigir em silêncio esconderia o erro do host).
 * @param {object | undefined} bruto `config.capacidadesCarregadas`
 * @param {{ prioridadeDasCapacidades?: number }} [base]
 * @returns {{ classe: 'estavel' | 'volatil', prioridade: number }}
 */
export function normalizarCapacidadesCarregadas(bruto, { prioridadeDasCapacidades = PRIORIDADE_DAS_CAPACIDADES_PADRAO } = {}) {
  const c = bruto !== null && typeof bruto === 'object' ? bruto : {};
  return {
    classe: c.classe === undefined ? CLASSE_PADRAO_DAS_CARREGADAS : c.classe,
    prioridade: c.prioridade === undefined ? prioridadeDasCapacidades + 0.75 : c.prioridade,
  };
}

/**
 * Recusa R18. Devolve as mensagens (vazio = ok). Sem `capacidadesCarregadas` não há nada a conferir.
 *
 * R18 — `capacidadesCarregadas` que não é objeto; `classe` que não é 'estavel' nem 'volatil'; `prioridade` que não é
 *   número; e, com `classe: 'volatil'`, prioridade igual à de outro bloco do system (o bloco de capacidades de piso, os
 *   três blocos do conhecimento quando há capacidade de conhecimento, ou uma contribuição de piso estável do host). O empate
 *   estoura no `acumular`, no meio da sessão, quando o segundo bloco ganha conteúdo; aqui ele vira erro de montagem.
 *
 * @param {{ bruto: any, normalizado: ReturnType<typeof normalizarCapacidadesCarregadas>, prioridadeDasCapacidades?: number,
 *           prioridadesDoConhecimento?: Array<[string, number]>,
 *           prioridadesEstaveisDoHost?: Array<{ ref: string, priority: number }> }} entrada
 * @returns {string[]}
 */
export function validarConfigDeCapacidadesCarregadas({
  bruto, normalizado, prioridadeDasCapacidades = PRIORIDADE_DAS_CAPACIDADES_PADRAO,
  prioridadesDoConhecimento = [], prioridadesEstaveisDoHost = [],
}) {
  if (bruto === undefined) return [];
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) {
    return ['R18: `capacidadesCarregadas` deve ser um objeto.'];
  }
  const erros = [];
  if (!CLASSES_VALIDAS.includes(normalizado.classe)) {
    erros.push(`R18: capacidadesCarregadas.classe deve ser 'estavel' ou 'volatil' (recebido ${JSON.stringify(normalizado.classe)}).`);
  }
  if (!ehNumero(normalizado.prioridade)) {
    erros.push(`R18: capacidadesCarregadas.prioridade deve ser um número (recebido ${JSON.stringify(normalizado.prioridade)}).`);
    return erros;
  }
  // Com 'estavel' a seção própria não existe: a prioridade não posiciona nada e não pode empatar com ninguém.
  if (normalizado.classe !== 'volatil') return erros;
  /** @type {Array<[number, string]>} */
  const ocupadas = [
    [prioridadeDasCapacidades, 'o bloco de capacidades de ação'],
    ...prioridadesDoConhecimento.filter(([, p]) => ehNumero(p)).map(([nome, p]) => /** @type {[number, string]} */ ([p, nome])),
    ...prioridadesEstaveisDoHost.filter(({ priority }) => ehNumero(priority)).map(({ ref, priority }) => /** @type {[number, string]} */ ([priority, `a contribuição ${ref}`])),
  ];
  const empatados = ocupadas.filter(([p]) => p === normalizado.prioridade).map(([, quem]) => quem);
  if (empatados.length > 0) {
    erros.push(
      `R18: mesma prioridade (${normalizado.prioridade}) em capacidadesCarregadas.prioridade (capacidades carregadas) e em `
      + `${empatados.join(' e ')} — o empate estouraria no meio da sessão.`,
    );
  }
  return erros;
}

/**
 * Avisos (não recusas) sobre a classe e a posição das capacidades carregadas, no mesmo molde de
 * `avisosDeClasseDoConhecimento` (S-1): um bloco `estavel` que, pela prioridade, cai DEPOIS de um bloco `volatil` fica depois
 * do corte do system e por isso é volátil de fato — o host pediu cache e não o tem. Só olha os blocos que a fábrica
 * conhece (o de capacidades de piso e os do conhecimento); contribuição do host não entra, porque a volatilidade dela pode
 * depender do turno. Só avisa quando o host declarou `capacidadesCarregadas`.
 *
 * @param {{ declarou: boolean, normalizado: ReturnType<typeof normalizarCapacidadesCarregadas>, prioridadeDasCapacidades?: number,
 *           conhecimento?: { classeDoIndice: string, prioridadeDoIndice: number, classeDoPiso: string, prioridadeDoPiso: number,
 *                            classe: string, prioridade: number } | null }} entrada
 * @returns {string[]}
 */
export function avisosDeClasseDasCapacidadesCarregadas({
  declarou, normalizado, prioridadeDasCapacidades = PRIORIDADE_DAS_CAPACIDADES_PADRAO, conhecimento = null,
}) {
  if (!declarou || !CLASSES_VALIDAS.includes(normalizado.classe) || !ehNumero(normalizado.prioridade)) return [];
  /** @type {Array<[string, string, number]>} */
  const blocos = [
    ['capacidades de piso (prioridadeDasCapacidades)', 'estavel', prioridadeDasCapacidades],
  ];
  // Com 'estavel' as carregadas ficam no bloco de capacidades (posição P): não existe seção própria a posicionar.
  if (normalizado.classe === 'volatil') {
    blocos.unshift(['capacidades carregadas (capacidadesCarregadas.classe/prioridade)', 'volatil', normalizado.prioridade]);
  }
  if (conhecimento) {
    blocos.push(
      ['índice de conhecimento (conhecimento.classeDoIndice/prioridadeDoIndice)', conhecimento.classeDoIndice, conhecimento.prioridadeDoIndice],
      ['guias de piso (conhecimento.classeDoPiso/prioridadeDoPiso)', conhecimento.classeDoPiso, conhecimento.prioridadeDoPiso],
      ['guias carregados (conhecimento.classe/prioridade)', conhecimento.classe, conhecimento.prioridade],
    );
  }
  if (blocos.some(([, classe, posicao]) => !CLASSES_VALIDAS.includes(classe) || !ehNumero(posicao))) return [];
  const volateis = blocos.filter(([, classe]) => classe === 'volatil');
  const avisos = [];
  for (const [nome, classe, posicao] of blocos) {
    if (classe !== 'estavel') continue;
    const antes = volateis.find(([, , posicaoVolatil]) => posicaoVolatil < posicao);
    if (antes) {
      avisos.push(
        `capacidadesCarregadas: o bloco ${nome}, declarado 'estavel', fica depois de ${antes[0]} (volátil, posição ${antes[2]} < ${posicao}) `
        + 'e por isso é volátil de fato — fica depois do corte do system e perde o cache. Mude a posição ou a classe.',
      );
    }
  }
  return avisos;
}
