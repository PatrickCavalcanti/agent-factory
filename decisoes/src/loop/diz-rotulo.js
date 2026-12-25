// O pedido fala da coisa que o rótulo da ação autorizada nomeia? Conferência de texto, sem modelo: "Cria uma nota" com a
// ação "criar nota do dia" e "Liga a tomada da bancada" com "ligar a luz da bancada" passavam nas três notas do decisor
// (medido em 24/12). Só tira execução, nunca dá: na dúvida a ação vai para o modelo.
const VAZIAS = new Set('a o as os um uma uns umas ao aos e em de do da dos das no na nos nas que com por pelo pela para pra pro meu minha meus minhas the an of to in on my'.split(' '));
const INDEFINIDO = new Set('um uma uns umas outro outra algum alguma'.split(' '));
const DEFINIDO = new Set('a o as os da do das dos na no nas nos ao aos essa esse esta este aquela aquele minha meu minhas meus the my'.split(' '));
const ehNova = (p) => /^nov[ao]$/.test(p ?? '');

const semPlural = (p) => (p.length > 3 ? p.replace(/([rz])es$/, '$1').replace(/s$/, '') : p);
const palavras = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Palavras que dizem QUAL é a ação: sem o verbo do começo (o pedido usa outro: "acende" por "ligar") e sem as vazias. */
function especificas(rotulo) {
  const todas = palavras(rotulo);
  const semVerbo = todas.length > 1 && /[aeio]r$/.test(todas[0]) ? todas.slice(1) : todas;
  return [...new Set(semVerbo.filter((p) => !VAZIAS.has(p)).map(semPlural))];
}

/** A coisa citada como qualquer uma: "uma nota", "nota nova", ou "cria nota" sem nada depois que diga qual. */
function ehQualquerUma(ditas, i, alvo) {
  const depois = ditas.slice(i + 1).filter((p) => !VAZIAS.has(p) && !ehNova(p));
  // "uma nota do dia" diz qual, logo em seguida; o "dia" de "bom dia, cria uma nota" não diz.
  if (INDEFINIDO.has(ditas[i - 1]) || ehNova(ditas[i - 1]) || ehNova(ditas[i + 1])) return !alvo.includes(depois[0]);
  return !DEFINIDO.has(ditas[i - 1]) && !depois.some((p) => alvo.includes(p));
}

/**
 * `false` em dois casos:
 * - o pedido cita a coisa (a primeira palavra específica do rótulo) como qualquer uma: "cria uma nota", "cria nota";
 * - não cita a coisa, nem mais da metade do resto: "liga a tomada da bancada". "Acende a da bancada" vale, "a da" é a coisa.
 * "Liga a luz" com "ligar luz do escritório" vale: qual luz pode vir da memória, e quem julga isso é o decisor.
 */
export function dizORotulo(pedido, rotulo) {
  const alvo = especificas(rotulo);
  if (!alvo.length) return true;
  const ditas = palavras(pedido).map((p) => (VAZIAS.has(p) || INDEFINIDO.has(p) ? p : semPlural(p)));
  if (ditas.includes(alvo[0])) return alvo.length < 2 || !ditas.some((p, i) => p === alvo[0] && ehQualquerUma(ditas, i, alvo));
  const citadas = alvo.filter((p) => ditas.includes(p)).length;
  return citadas > alvo.length / 2 || (citadas > 0 && /\b[ao]s? d[aeo]s?\b/.test(ditas.join(' ')));
}
