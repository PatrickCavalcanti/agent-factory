// Tetos por TIPO: a função se limita por contagem, o item trazido pela semântica por tamanho.
//
// O QUE É. Depois do `discover` do Kairos, a fábrica separa o que hidratou em funções e itens de conhecimento e aplica um
// teto a cada tipo:
//   - funções não fixas: no máximo `limiteDeTools`, pela maior nota (a conta de sempre);
//   - itens não fixos e não determinados: pela maior nota, enquanto a soma dos tamanhos couber em `tetoSemantico`
//     (em caracteres).
// Fixos e determinados (o que a chave, o fato ou um pedido anterior do modelo trouxe) nunca são cortados e não contam.
//
// POR QUE EXISTE. O Kairos tem um orçamento só (`limits.tools`) e conta função e item juntos, cortando pela nota
// (sonda `test/conhecimento-sonda-kairos.test.js`). Com item no mesmo orçamento, uma função de nota baixa perderia a vaga
// para um item. Os dois tipos têm custos diferentes — a função custa um manual curto e quase sempre vale a vaga; o item
// custa um texto de milhares de caracteres e é palpite — e por isso têm tetos próprios. A fábrica pede ao Kairos a SOMA
// dos dois (para ele cortar por nota o menos possível) e reaplica cada teto depois.
//
// O QUE ACONTECE COM O QUE FOI CORTADO. Sai do que o turno carrega (o contrato some do prompt e do estado de sessão), mas
// continua no índice de conhecimento e, na capacidade ainda candidata, no cartão como sugestão pelo nome.
//
// POR QUE MORA NA FÁBRICA. O orçamento do Kairos, o estado de sessão e o cartão são desta fábrica; o host só escolhe os
// dois números.
//
// Puro: não importa nada, não lê estado, rede nem ambiente.

/**
 * @param {{ hidratadas: Iterable<string>, notaPorRef: ReadonlyMap<string, number>,
 *           ehItem: (ref: string) => boolean, ehFixa: (ref: string) => boolean,
 *           determinadas: ReadonlySet<string>, tamanhos: ReadonlyMap<string, number | null | undefined>,
 *           limiteDeTools: number, tetoSemantico: number }} entrada
 *   `hidratadas`: as refs (`<cap>/tool/<chave>`) que o discover hidratou. `notaPorRef`: a nota do anel `tool` (sem nota
 *   vale `-Infinity`: vai para o fim). `tamanhos`: caracteres do texto do item (`null`/ausente vale 0: o chamador já
 *   completou com o tamanho do contrato do turno quando o texto é função). `determinadas`: o que não conta.
 * @returns {{ manter: Set<string>, itensCortados: string[], funcoesCortadas: string[] }}
 */
export function aplicarTetosPorTipo({ hidratadas, notaPorRef, ehItem, ehFixa, determinadas, tamanhos, limiteDeTools, tetoSemantico }) {
  const todas = [...new Set(hidratadas)];
  const nota = (ref) => (Number.isFinite(notaPorRef.get(ref)) ? notaPorRef.get(ref) : -Infinity);
  // Ordem por nota, da maior para a menor; empate mantém a ordem em que o discover entregou (sort estável).
  const porNota = (lista) => [...lista].sort((a, b) => nota(b) - nota(a));
  const contam = todas.filter((ref) => !ehFixa(ref) && !determinadas.has(ref));
  const funcoes = porNota(contam.filter((ref) => !ehItem(ref)));
  const itens = porNota(contam.filter((ref) => ehItem(ref)));

  const funcoesCortadas = funcoes.slice(Math.max(0, limiteDeTools));

  // Os itens entram pela maior nota enquanto a soma couber no teto. O primeiro que estoura corta ele e todos os de nota
  // menor: um item grande de nota alta não abre vaga para um pequeno de nota baixa (a ordem é a da relevância).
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
