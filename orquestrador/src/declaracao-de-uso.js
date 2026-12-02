/**
 * Declaração de uso pelo modelo no protocolo `nativo` (0.4.4).
 *
 * O item de conhecimento que a semântica traz vai para a cauda e só sobe ao system se for "usado". No protocolo de envelope o
 * modelo declara o uso no campo `_contribuicoes_usadas`; no `nativo` não há envelope, e o único gesto que contava como uso era
 * pedir o item pelo nome. Com `config.declaracaoDeUso` a fábrica registra uma função de controle: o modelo diz quais itens do
 * contexto deste turno ele seguiu, e eles entram no registro de uso pelo mesmo caminho da declaração do envelope.
 *
 * É opcional para o modelo: se ele não marcar, nada quebra — o item sai pelo despejo e volta quando a chave, o fato, a semântica
 * ou o pedido pelo nome o trouxerem de novo.
 */

export const NOME_PADRAO_DA_DECLARACAO = 'marcar_uso';

export const DESCRICAO_PADRAO_DA_DECLARACAO = [
  'Diz quais itens de conhecimento (regras e documentação de peças) que estão no seu contexto neste turno você seguiu no que',
  'respondeu ou fez. O item marcado continua disponível nos próximos turnos; o que não for marcado pode sair quando deixar de',
  'ser usado, e volta quando for preciso. Marque só o que você de fato seguiu, uma vez por turno, perto do fim.',
  '`itens`: os nomes dos itens, como aparecem no atributo `name` de cada um.',
].join(' ');

/**
 * Normaliza `config.declaracaoDeUso`. `undefined`/`false` = desligado (`null`). `true` = padrões. Objeto = `{ nome?, descricao? }`.
 * Lança R20 quando o valor é inválido ou a combinação não serve; o porquê de cada recusa está na mensagem.
 *
 * @param {unknown} valor
 * @param {{ protocolo: string, temConhecimento: boolean, despejoLigado: boolean, nomesOcupados: Set<string> }} contexto
 * @returns {{ nome: string, descricao: string } | null}
 */
export function normalizarDeclaracaoDeUso(valor, { protocolo, temConhecimento, despejoLigado, nomesOcupados }) {
  if (valor === undefined || valor === false) return null;
  const objeto = valor === true ? {} : valor;
  if (!objeto || typeof objeto !== 'object' || Array.isArray(objeto)) {
    throw new Error('R20: `declaracaoDeUso` deve ser `true` ou `{ nome?, descricao? }`.');
  }
  const chavesDesconhecidas = Object.keys(objeto).filter((k) => k !== 'nome' && k !== 'descricao');
  if (chavesDesconhecidas.length > 0) {
    throw new Error(`R20: \`declaracaoDeUso\` não conhece ${chavesDesconhecidas.map((k) => `\`${k}\``).join(', ')} (só \`nome\` e \`descricao\`).`);
  }
  const nome = objeto.nome ?? NOME_PADRAO_DA_DECLARACAO;
  const descricao = objeto.descricao ?? DESCRICAO_PADRAO_DA_DECLARACAO;
  if (typeof nome !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(nome)) {
    throw new Error('R20: `declaracaoDeUso.nome` deve ser um nome de função (letras, números e `_`, começando por letra).');
  }
  if (typeof descricao !== 'string' || descricao.trim() === '') {
    throw new Error('R20: `declaracaoDeUso.descricao` deve ser um texto não vazio.');
  }
  if (protocolo !== 'nativo') {
    throw new Error(
      `R20: \`declaracaoDeUso\` só existe no protocolo \`nativo\` (este é \`${protocolo}\`). No envelope o modelo já declara o uso em `
      + '`_contribuicoes_usadas` (com `despejo.comportamento`); no `fence` a função não é anunciada.',
    );
  }
  if (!temConhecimento) {
    throw new Error('R20: `declaracaoDeUso` exige ao menos uma capacidade de conhecimento: é item de conhecimento que o modelo marca.');
  }
  if (!despejoLigado) {
    throw new Error('R20: `declaracaoDeUso` exige o despejo ligado (`despejo.cauda` ou `despejo.despejo`): sem ele, marcar uso não muda nada, e a função só custaria texto.');
  }
  if (nomesOcupados.has(nome)) {
    throw new Error(`R20: \`declaracaoDeUso.nome\` "${nome}" já é o nome de outra função.`);
  }
  return { nome, descricao };
}

/**
 * Confere os nomes que o modelo marcou. Puro: quem diz o que é item, o que está ao alcance e o que o host nega é o chamador.
 *
 * @param {unknown} itens o argumento `itens` da chamada
 * @param {{ resolver: (nome: string) => { nomeExposto: string, ref: string } | { ambiguo: true } | null, aoAlcance: (nomeExposto: string) => boolean, negado: (ref: string) => boolean }} f
 * @returns {{ marcados: Array<{ nome: string, ref: string }>, ignorados: Array<{ item: string, motivo: string }> }}
 */
export function conferirDeclaracao(itens, { resolver, aoAlcance, negado }) {
  const marcados = [];
  const ignorados = [];
  const lista = Array.isArray(itens) ? itens : [];
  if (!Array.isArray(itens)) ignorados.push({ item: String(itens), motivo: '`itens` deve ser uma lista de nomes' });
  for (const bruto of lista) {
    if (typeof bruto !== 'string' || bruto.trim() === '') { ignorados.push({ item: String(bruto), motivo: 'nome vazio' }); continue; }
    const achado = resolver(bruto.trim());
    if (!achado) { ignorados.push({ item: bruto, motivo: 'não é um item de conhecimento' }); continue; }
    if ('ambiguo' in achado) { ignorados.push({ item: bruto, motivo: 'nome ambíguo: use o nome completo, como aparece no atributo `name`' }); continue; }
    if (negado(achado.ref)) { ignorados.push({ item: bruto, motivo: 'não está disponível' }); continue; }
    if (!aoAlcance(achado.nomeExposto)) { ignorados.push({ item: bruto, motivo: 'não está no seu contexto neste turno' }); continue; }
    if (!marcados.some((m) => m.ref === achado.ref)) marcados.push({ nome: achado.nomeExposto, ref: achado.ref });
  }
  return { marcados, ignorados };
}
