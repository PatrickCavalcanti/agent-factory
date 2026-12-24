// O pedido fala da coisa que o rótulo da ação autorizada nomeia? Conferência de texto, sem modelo: "Cria uma nota" com a
// ação "criar nota do dia" e "Liga a tomada da bancada" com "ligar a luz da bancada" passavam nas três notas do decisor
// (medido em 24/12). Só tira execução, nunca dá: na dúvida a ação vai para o modelo.
const VAZIAS = new Set('a o as os um uma uns umas ao aos e em de do da dos das no na nos nas que com por pelo pela para pra pro meu minha meus minhas the an of to in on my'.split(' '));
const INDEFINIDO = new Set(['um', 'uma', 'uns', 'umas', 'outro', 'outra', 'algum', 'alguma']);

const semPlural = (p) => (p.length > 3 ? p.replace(/s$/, '') : p);
const palavras = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Palavras que dizem QUAL é a ação: sem o verbo do começo (o pedido usa outro: "acende" por "ligar") e sem as vazias. */
function especificas(rotulo) {
  const todas = palavras(rotulo);
  const semVerbo = todas.length > 1 && /[aeio]r$/.test(todas[0]) ? todas.slice(1) : todas;
  return [...new Set(semVerbo.filter((p) => !VAZIAS.has(p)).map(semPlural))];
}

/**
 * `false` em dois casos, quando o pedido cita metade ou menos das palavras específicas do rótulo:
 * - não cita a coisa (a primeira palavra): "liga a tomada da bancada". "Acende a da bancada" vale, "a da" é a coisa;
 * - cita a coisa como qualquer uma: "cria uma nota", "nota nova".
 * "Liga a luz" com "ligar luz do escritório" vale: qual luz pode vir da memória, e quem julga isso é o decisor.
 */
export function dizORotulo(pedido, rotulo) {
  const alvo = especificas(rotulo);
  const ditas = palavras(pedido).map((p) => (VAZIAS.has(p) || INDEFINIDO.has(p) ? p : semPlural(p)));
  const citadas = alvo.filter((p) => ditas.includes(p));
  if (citadas.length > alvo.length / 2 || !alvo.length) return true;
  const coisa = alvo[0];
  if (!ditas.includes(coisa)) return citadas.length > 0 && /\b[ao]s? d[aeo]s?\b/.test(ditas.join(' '));
  return !ditas.some((p, i) => p === coisa && (INDEFINIDO.has(ditas[i - 1]) || /^nov[ao]$/.test(ditas[i + 1] ?? '') || /^nov[ao]$/.test(ditas[i - 1] ?? '')));
}
