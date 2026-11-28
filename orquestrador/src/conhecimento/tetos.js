// Tetos por TIPO: a função se limita por contagem, o item trazido pela semântica por tamanho.
//
// O QUE É. Depois do `discover` do Kairos, a fábrica separa o que hidratou em funções e itens de conhecimento e aplica um
// teto a cada tipo:
//   - funções não fixas: no máximo `limiteDeTools`, na ordem em que o Kairos as entregou;
//   - itens não fixos e não determinados: na ordem em que o Kairos os entregou, enquanto a soma dos tamanhos couber em
//     `tetoSemantico` (em caracteres).
// Fixos e determinados (o que a chave, o fato ou um pedido anterior do modelo trouxe) nunca são cortados e não contam.
//
// POR QUE EXISTE. O Kairos tem um orçamento só (`limits.tools`) e conta função e item juntos, cortando pela nota
// (sonda `test/conhecimento-sonda-kairos.test.js`). Com item no mesmo orçamento, uma função de nota baixa perderia a vaga
// para um item. Os dois tipos têm custos diferentes — a função custa um manual curto e quase sempre vale a vaga; o item
// custa um texto de milhares de caracteres e é palpite — e por isso têm tetos próprios. A fábrica pede ao Kairos a SOMA
// dos dois (para ele cortar por nota o menos possível) e reaplica cada teto depois.
//
// A ORDEM É A DO KAIROS, NUNCA A DA NOTA CRUA. A fábrica não reordena por `scores.final`: sem refinador de `tool` o Kairos
// nem estampa nota no `explain` (contrato dele), e com refinador a ordem que vale é a que o refinador deu (`tools.hydrate`).
// Reordenar pela nota desfaria a escolha do refinador do host. Para a ordem ser a da relevância mesmo sem refinador do host,
// a fábrica registra no Kairos um refinador de `tool` NEUTRO (`refinadorNeutroDeTool`) quando há item não fixo: ele devolve
// a proposta do próprio Kairos, que passa a entregar `tools.hydrate` na ordem da nota (e a pôr a nota no `explain`).
//
// O QUE ACONTECE COM O QUE FOI CORTADO. Sai do que o turno carrega (o contrato some do prompt e do estado de sessão), mas
// continua no índice de conhecimento (o cartão não o sugere: item hidratado é de capacidade já carregada, e o cartão é só
// de capacidade candidata). O `explain` do turno ganha `reason: 'orçamento'` na função cortada (o mesmo motivo que o Kairos estampa) e `reason: 'teto semântico'` no
// item cortado por tamanho.
//
// POR QUE MORA NA FÁBRICA. O orçamento do Kairos, o estado de sessão e o cartão são desta fábrica; o host só escolhe os
// dois números.
//
// Puro: não importa nada, não lê estado, rede nem ambiente.

/**
 * Refinador de `tool` NEUTRO: devolve a proposta do Kairos sem mudar nada. Existe só para o Kairos seguir o ramo "com
 * refinador" do anel `tool`, onde `tools.hydrate` sai na ordem da nota e o `explain` traz `scores` (no ramo sem refinador o
 * Kairos entrega na ordem do provider e sem nota). A fábrica o registra só quando há item de conhecimento não fixo e o host
 * não declarou refinador de `tool` (nem `corteDeFuncao`, que já embrulha um).
 * @param {{ proposal?: { full?: string[], candidates?: string[] } }} input
 * @returns {{ full: string[], candidates: string[] }}
 */
export function refinadorNeutroDeTool(input) {
  return { full: [...(input?.proposal?.full ?? [])], candidates: [...(input?.proposal?.candidates ?? [])] };
}

/**
 * Devolve `tools.hydrate` na ordem que o Kairos daria SEM refinador (a do host que não tem conhecimento), a partir da que
 * ele dá COM o refinador neutro (nota decrescente, fixos antes). Só a ordem muda, nunca o conjunto. Sem refinador o
 * Kairos entrega por provider, na ordem em que a capacidade foi carregada (`providers.load`); dentro do provider, os
 * fixos primeiro (na ordem em que foram declarados) e depois o resto por nota (a que o neutro já entregou).
 *
 * @param {{ hidratadas: Iterable<string>, providersLoad: readonly string[], ehFixa: (ref: string) => boolean,
 *           posicaoDeclarada: (ref: string) => number }} e
 * @returns {string[]}
 */
export function ordemDoKairosSemRefinador({ hidratadas, providersLoad, ehFixa, posicaoDeclarada }) {
  const indiceDoProvider = new Map((providersLoad ?? []).map((id, i) => [id, i]));
  const fim = indiceDoProvider.size;
  const chaves = [...new Set(hidratadas)].map((ref, ordem) => {
    const fixa = ehFixa(ref);
    return { ref, ordem, provider: indiceDoProvider.get(ref.split('/')[0]) ?? fim, fixa, decl: fixa ? posicaoDeclarada(ref) : 0 };
  });
  chaves.sort((a, b) => (a.provider - b.provider) || (Number(!a.fixa) - Number(!b.fixa)) || (a.decl - b.decl) || (a.ordem - b.ordem));
  return chaves.map((c) => c.ref);
}

/**
 * @param {{ hidratadas: Iterable<string>,
 *           ehItem: (ref: string) => boolean, ehFixa: (ref: string) => boolean,
 *           determinadas: ReadonlySet<string>, tamanhos: ReadonlyMap<string, number | null | undefined>,
 *           limiteDeTools: number, tetoSemantico: number }} entrada
 *   `hidratadas`: as refs (`<cap>/tool/<chave>`) que o discover hidratou, NA ORDEM em que ele as entregou (é a ordem em que
 *   se corta: a fábrica não reordena por nota). `tamanhos`: caracteres do texto do item (`null`/ausente vale 0: o chamador
 *   já completou com o tamanho do contrato do turno quando o texto é função). `determinadas`: o que não conta.
 * @returns {{ manter: Set<string>, itensCortados: string[], funcoesCortadas: string[] }}
 */
export function aplicarTetosPorTipo({ hidratadas, ehItem, ehFixa, determinadas, tamanhos, limiteDeTools, tetoSemantico }) {
  const todas = [...new Set(hidratadas)];
  const contam = todas.filter((ref) => !ehFixa(ref) && !determinadas.has(ref));
  const funcoes = contam.filter((ref) => !ehItem(ref));
  const itens = contam.filter((ref) => ehItem(ref));

  const funcoesCortadas = funcoes.slice(Math.max(0, limiteDeTools));

  // Os itens entram na ordem do Kairos enquanto a soma couber no teto. O primeiro que estoura corta ele e todos os que vêm
  // depois: um item grande bem colocado não abre vaga para um pequeno que vem atrás (a ordem é a da relevância).
  const itensCortados = [];
  let soma = 0;
  let estourou = tetoSemantico <= 0;
  for (const ref of itens) {
    const tamanho = tamanhos.get(ref) ?? 0;
    if (!estourou && soma + tamanho > tetoSemantico) estourou = true;
    if (estourou) itensCortados.push(ref);
    else soma += tamanho;
  }

  const fora = new Set([...funcoesCortadas, ...itensCortados]);
  return { manter: new Set(todas.filter((ref) => !fora.has(ref))), itensCortados, funcoesCortadas };
}
