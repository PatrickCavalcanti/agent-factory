// Carga de conhecimento por CHAVE do trabalho e por FATO do turno.
//
// O QUE É. O host diz, por chave (`config.cargaPorChave`) e por fato (`config.cargaPorFato(ctx)`), o que deve estar no
// prompt neste turno: uma capacidade inteira (`<capId>`) ou um item de conhecimento (`<capId>/<itemId>`). Carregar um
// item carrega a capacidade dele (o texto-base e os itens fixos entram junto). Este módulo só decide O QUE carregar:
// valida as referências e junta o que a chave e o fato trouxeram. Quem promove no estado do Kairos e põe o texto no
// system é `executarTurno` (`index.js`).
//
// POR QUE EXISTE. A carga por chave da 0.3.0 só promovia capacidade inteira. O conhecimento tem a unidade menor — o
// item — e o host precisa poder apontá-la: a chave `grafico` traz o item de formato de gráfico, não o guia de cadastro
// inteiro. O fato cobre o que a chave não diz (o componente que o código do trabalho importa).
//
// POR QUE MORA NA FÁBRICA. O que a chave e o fato carregam passa a contar como "no system" no MESMO turno (e não na
// cauda, que é do palpite da semântica): isso depende do estado de sessão do Kairos e da separação em cauda do
// despejo, que são desta fábrica.
//
// Puro: não importa nada, não lê estado, rede nem ambiente.

/**
 * A referência como texto de mensagem de erro. O fato é do host e pode trazer qualquer coisa (`BigInt` e objeto circular
 * lançam em `JSON.stringify`): a mensagem nunca pode derrubar o turno, então cai em `String(ref)` e, por fim, num marcador.
 * @param {unknown} ref
 * @returns {string}
 */
function mostrarRef(ref) {
  try {
    const json = JSON.stringify(ref);
    if (typeof json === 'string') return json;
  } catch {
    // cai no texto simples
  }
  try {
    return String(ref);
  } catch {
    return '[valor ilegível]';
  }
}

/**
 * Referência de carga: `<capId>` (capacidade inteira) ou `<capId>/<itemId>` (um item). Qualquer outra forma é `null`.
 * @param {unknown} ref
 * @returns {{ capId: string, itemId: string | null } | null}
 */
export function normalizarRefDeCarga(ref) {
  if (typeof ref !== 'string' || ref.length === 0) return null;
  const partes = ref.split('/');
  if (partes.length > 2 || partes.some((p) => p.length === 0)) return null;
  return { capId: partes[0], itemId: partes[1] ?? null };
}

/**
 * Recusa R14. Cada referência precisa apontar para o que existe: capacidade declarada, ou item declarado numa
 * capacidade de CONHECIMENTO. Devolve as mensagens (vazio = ok). `origem` abre cada mensagem (ex.:
 * `cargaPorChave: chave "grafico"`).
 *
 * @param {unknown[]} refs
 * @param {{ idsDeAcao: ReadonlySet<string>, conhecimento: ReadonlyMap<string, ReadonlySet<string>> }} catalogo
 * @param {string} origem
 * @returns {string[]}
 */
export function validarRefsDeCarga(refs, catalogo, origem) {
  const erros = [];
  for (const ref of refs) {
    const f = normalizarRefDeCarga(ref);
    if (!f) {
      erros.push(`R14: ${origem} tem a referência ${mostrarRef(ref)}, que não é "<capacidade>" nem "<capacidade>/<item>"`);
      continue;
    }
    const itens = catalogo.conhecimento.get(f.capId);
    if (f.itemId === null) {
      if (!itens && !catalogo.idsDeAcao.has(f.capId)) erros.push(`${origem} aponta capacidade desconhecida "${f.capId}"`);
      continue;
    }
    if (itens) {
      if (!itens.has(f.itemId)) {
        erros.push(`R14: ${origem} aponta o item "${f.itemId}", que não existe na capacidade de conhecimento "${f.capId}"`);
      }
    } else if (catalogo.idsDeAcao.has(f.capId)) {
      erros.push(`R14: ${origem} aponta o item "${ref}" em "${f.capId}", que é capacidade de ação (só capacidade de conhecimento tem itens)`);
    } else {
      erros.push(`${origem} aponta capacidade desconhecida "${f.capId}"`);
    }
  }
  return erros;
}

/**
 * O que a chave e o fato do turno carregam: união sem repetição, na ordem do mapa (chaves) e depois na ordem do fato.
 * Item implica a capacidade dele. Chave do turno fora do mapa não carrega nada.
 *
 * - `capacidades`: ids de capacidade a promover (as pedidas inteiras e as dos itens).
 * - `refsDeItem`: os itens, no formato do Kairos (`<cap>/tool/<item>`).
 * - `porChave`: o que cada chave do turno carregou (as referências como o mapa as escreveu).
 * - `porFato`: as referências válidas do fato.
 * - `erros`: referência do fato que não existe ou está mal escrita (`cargaPorFato` não é conferida na montagem: o fato
 *   nasce a cada turno). O mapa já foi conferido na montagem (R14), então erro dele não é esperado aqui.
 *
 * `pode(capId, itemId | null)` (opcional) é a permissão do host: o que ele nega NÃO é carregado e não aparece em
 * `capacidades`, `refsDeItem`, `porChave` nem `porFato` (o texto negado não pode chegar ao system, e o rastro conta só o
 * que de fato carregou).
 *
 * @param {{ mapa?: Record<string, string[]>, chavesDoTurno?: readonly string[], fatos?: readonly unknown[],
 *           catalogo: { idsDeAcao: ReadonlySet<string>, conhecimento: ReadonlyMap<string, ReadonlySet<string>> },
 *           pode?: (capId: string, itemId: string | null) => boolean }} entrada
 * @returns {{ capacidades: string[], refsDeItem: string[], porChave: Record<string, string[]>, porFato: string[],
 *             erros: Array<{ ref: unknown, error: string }> }}
 */
export function resolverCarga({ mapa, chavesDoTurno = [], fatos = [], catalogo, pode = () => true }) {
  const capacidades = [];
  const refsDeItem = [];
  const porChave = {};
  const porFato = [];
  const erros = [];
  const somar = (ref) => {
    const f = normalizarRefDeCarga(ref);
    if (!f || !pode(f.capId, f.itemId)) return false;
    if (!capacidades.includes(f.capId)) capacidades.push(f.capId);
    if (f.itemId !== null) {
      const viaKairos = `${f.capId}/tool/${f.itemId}`;
      if (!refsDeItem.includes(viaKairos)) refsDeItem.push(viaKairos);
    }
    return true;
  };
  const doTurno = new Set(chavesDoTurno);
  for (const [chave, lista] of Object.entries(mapa ?? {})) {
    if (!doTurno.has(chave)) continue;
    const carregadas = [];
    for (const ref of lista) if (somar(ref)) carregadas.push(ref);
    porChave[chave] = carregadas;
  }
  for (const ref of fatos) {
    const f = normalizarRefDeCarga(ref);
    const existe = f !== null && (f.itemId === null
      ? catalogo.conhecimento.has(f.capId) || catalogo.idsDeAcao.has(f.capId)
      : catalogo.conhecimento.get(f.capId)?.has(f.itemId) === true);
    if (!existe) {
      erros.push({ ref, error: `referência desconhecida: ${mostrarRef(ref)}` });
      continue;
    }
    if (somar(ref) && !porFato.includes(ref)) porFato.push(ref);
  }
  return { capacidades, refsDeItem, porChave, porFato, erros };
}
