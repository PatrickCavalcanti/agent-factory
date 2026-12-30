# Guia do Igris: de `0.1.x` para `0.3.0`

Este guia diz ao Igris o que apagar da cola dele, o que configurar no lugar e o que muda no comportamento ao
subir de `@okds/agent-factory` `0.1.1` para `0.3.0`. O Igris é dono da execução (plano próprio lá); este
documento é o insumo. O que não foi possível confirmar está marcado **(conferir)**.

A **§9** continua o guia da `0.3.0` para a `0.4.0` (capacidade de conhecimento): o que é opt-in, o que o Igris pode mover
para conhecimento e o que ele precisa decidir antes de adotar.

O guia anterior (`0.1.0`, a primeira troca da fábrica própria pela biblioteca: subpaths, parâmetros
`prefixoDoEnvelope`, `criarProvedorDeCliente`, trava M-1 etc.) já foi executado: o Igris está na `0.1.1`
(`pnpm-workspace.yaml:67` e `:87` do Igris). Ele continua no histórico: `git show 4bfbc9e:MIGRACAO-IGRIS.md`.

Legenda de caminhos: `packages/…` é do Igris, relativo à raiz do repositório do Igris; os da fábrica (`orquestrador/`,
`decisoes/`, `apoio/`) são relativos a este repositório. A cola do Igris fica em
`packages/executor/src/orchestration/fabrica/`, abreviada aqui como `fabrica/` quando o contexto é do Igris.

## 0. O que mudou em uma frase

- **Nada muda sem os campos novos.** Host que só sobe a versão roda o mesmo turno da `0.2.5` (a `0.2.x` é opt-in
  por campo, com as exceções da §4).
- A `0.3.0` traz para a fábrica cinco peças que o Igris tinha coladas, mais três que o Ariadne pediu. O Igris
  **apaga** as cinco dele e **configura** os campos da fábrica no lugar.

| Peça | Estava em | Passa a ser |
|---|---|---|
| Índice de capacidades | `fabrica/indice-de-capacidades.js` | campo `indiceDeCapacidades` |
| Corte de função | `fabrica/corte-de-funcao.js` | campo `corteDeFuncao` |
| Refinadores do turno (Jev por anel) | `fabrica/refinadores.js` | subpath `@okds/agent-factory/decisoes/refinadores-do-turno` |
| Seleção local (decisor local por anel) | `fabrica/selecao.js` | subpath `@okds/agent-factory/decisoes/selecao` |
| Formato do cartão sugerido | `fabrica/cartao-sugerido.js` | campo `cartaoSugerido` (a fábrica tem a cópia dela; ver §1.5) |
| Carga por chave, teto do system, registro de casos | não existiam no Igris | campos novos, opt-in (§3) |

## 1. O que o Igris apaga, e o que entra no lugar

### 1.1 Índice de capacidades

**Apagar:** `fabrica/indice-de-capacidades.js` (77 linhas) e o teste `packages/executor/test/fabrica-indice-de-capacidades.test.js`.
**Usos:** `fabrica/turno.js:28` (import) e `fabrica/turno.js:2105` (`contribuicaoDoIndiceDeCapacidades(capacidades)`
dentro de `contribuicoes`).

**No lugar:** tirar a linha de `turno.js:2105` e passar o campo na config do orquestrador (hoje montada em
`fabrica/perfil.js`, por volta de `:336`):

```js
indiceDeCapacidades: { prioridade: PRIORIDADE_DAS_CAPACIDADES - 10 }, // 490, como o Igris tinha (fabrica/indice-de-capacidades.js:13)
```

- **Passe `prioridade`.** O padrão da fábrica é `prioridadeDasCapacidades - 0.5` (`orquestrador/src/index.js`,
  `contribuicaoDoIndice`); com `prioridadeDasCapacidades: 500` (`fabrica/perfil.js:350`) ficaria em 499,5, colado
  nas capacidades, e não em 490. O índice entra na mesma validação de empate de prioridade dos pisos.
- O cabeçalho do índice segue `cartaoSugerido` (§1.5), com os mesmos três textos do Igris
  (`completo`, `funcoesSugeridas`, `nenhum`; a fábrica copiou os bytes).
- A recusa **R9** vale: com `indiceDeCapacidades` ligado e nenhuma capacidade `piso: false` com função, a
  montagem falha. No Igris isso não ocorre (há capacidades semânticas), mas um teste do Igris que monte um catálogo
  só de piso e ligue o campo vai falhar: é a recusa funcionando.

**O que muda no texto (ver §4):** a linha usa só a **1ª frase** da `descricao`; `ref`/`kind`/`volatil` mudam.

### 1.2 Corte de função

**Apagar:** `fabrica/corte-de-funcao.js` (336 linhas) e os testes `fabrica-corte-carregada.test.js` e
`fabrica-corte-memoria.test.js`.
**Usos:** `fabrica/turno.js:90` (import), `:1900` (`carregadasNoInicioDoTurno`, guarda a base por sessão) e
`:2151` (o embrulho manual do refinador do anel `tool`, dentro de `refinadores`).

**No lugar:** a fábrica embrulha sozinha o refinador do anel `tool` (`config.refinadores.tool`) e calcula a base
"já carregada" (`loadedProviders` do fim do turno anterior + piso). Então:

1. Em `turno.js:2146-2151`, o ramo `anel === 'tool'` deixa de embrulhar: devolve o refinador cru como os outros anéis.
2. `turno.js:1900` e o `sessao.turnoAtual.carregadasNoInicio` saem.
3. Na config do orquestrador entra o campo, lido do ambiente **pelo Igris** (§2) e entregue em objeto:

```js
corteDeFuncao: {
  ativo: !desligado(env.IGRIS_CORTE_MEMORIA),            // top-level = regra das semânticas do piso
  semanticasDoPiso: {
    memoria: {
      funcoes: FUNCOES_SEMANTICAS_DO_PISO.memoria,       // fabrica/capacidades-do-piso.js (fica no Igris); cada nome
                                                         // tem de existir em capacidades.memoria.tools (a R11 recusa
                                                         // função inexistente) — as 11 de hoje existem (conferido 2026-11-27)
      campo, corte, corteKairos,                         // IGRIS_CORTE_MEMORIA_CAMPO / _NOTA / _KAIROS; omitir = padrão
    },
  },
  carregada: {
    ativo: !desligado(env.IGRIS_CORTE_CARREGADA),        // `carregada.ativo` = regra da capacidade já carregada
    cabeca, z,                                           // IGRIS_CORTE_CARREGADA_CABECA / _Z; omitir = padrão
    excluir: ['memoria'],                                // EXPLÍCITO, ver abaixo
  },
},
```

- **`excluir: ['memoria']` é obrigatório no Igris.** O Igris tinha `excluir: ['memoria']` gravado
  (`fabrica/corte-de-funcao.js:58`); a fábrica **não exclui nada por padrão** (`CORTE_CARREGADA_PADRAO.excluir = []`,
  `orquestrador/src/corte-de-funcao.js`): ela não conhece nome de capacidade. Sem isto, as duas regras decidiriam a
  mesma função da `memoria`.
- **`semanticasDoPiso.memoria` também é explícito.** A lista de funções vinha de `FUNCOES_SEMANTICAS_DO_PISO` e
  fica no Igris. Os padrões `notaBase`, 0,45 e 0,6 são os mesmos do Igris (calibrados com o embedder dele).
- **A regra `carregada` precisa ser declarada.** No Igris ela estava sempre ligada; na fábrica, `carregada` ausente
  é regra desligada. Passe o objeto acima (ou `true`).
- **`ativo` tem dois níveis, como no Igris:** o de cima só afeta `semanticasDoPiso` (era `IGRIS_CORTE_MEMORIA`); o de
  `carregada` afeta só a regra da capacidade carregada (era `IGRIS_CORTE_CARREGADA`). `ativo: false` só registra.
- **Valor inválido recusa a montagem (R11).** O Igris avisava e ficava no padrão porque lia env. Para manter a
  tolerância, o Igris valida o env ao ler (§2) e **omite** o campo inválido; o que chegar errado na fábrica derruba a
  montagem. A R11 também recusa o campo **vazio** e capacidade/função que não existem em `capacidades`.
- **Corte `0` explícito é aceito** (o Igris aceitava, `fabrica/corte-de-funcao.js:76`: `v >= 0 && v <= 1`).
- **O rastro muda de lugar.** O Igris gravava as decisões em `sessao.turnoAtual.selecaoLocal.corteDeFuncao`
  (`turno.js:2150`) e elas iam ao `fabrica.json`. Agora saem no retorno de `executarTurno` e no `aoMontar`
  (campo `corteDeFuncao`): o Igris copia para o mesmo lugar do artefato, senão o `fabrica.json` perde o campo.

### 1.3 Refinadores do turno (Jev por anel)

**Apagar:** `fabrica/refinadores.js` (459 linhas) e `packages/executor/test/fabrica-refino.test.js`.
**Usos:** `fabrica/turno.js:94` (import), `:1642` (`refinadoresDoTurno({...})`), `:2125` (`refino: configDeRefino()`),
`:2988` (`comTardias`), `fabrica/selecao.js:23` e `:571` (`configDeRefino()` como padrão de parâmetro).

**No lugar:** import de `@okds/agent-factory/decisoes/refinadores-do-turno` (`refinadoresDoTurno`,
`normalizarRefino`, `REFINO_PADRAO`, `comTardias`). A assinatura é a mesma, **mas o objeto de refino deixa de vir do
ambiente por baixo do pano:**

```js
const refino = normalizarRefino(lerJson(env.IGRIS_CHAT_FABRICA_REFINO)); // era configDeRefino(env)
refinadoresDoTurno({ cliente, config: refino, aoChegarTarde, funcoesDe, capacidadesDePiso, conversaDoHost, consultasAnterioresDoHost, aoChamarJev });
criarOrquestrador({ ..., refino });                                      // era refino: configDeRefino()
```

- **Armadilha: passe o MESMO objeto em três lugares.** No Igris, `refinadoresDoTurno` e `selecaoLocal.refinadores`
  tinham `config = configDeRefino()` / `refino = configDeRefino()` como valor padrão de parâmetro, e por isso liam o
  env sozinhos (`fabrica/refinadores.js:389`, `fabrica/selecao.js:571`). Na fábrica o padrão é
  `normalizarRefino()` (sem env, `decisoes/src/refinadores/turno.js:372`, `decisoes/src/local/selecao.js:589`):
  quem não passar o objeto roda com os orçamentos padrão e o override do dono some **sem erro**. Os três pontos:
  `refinadoresDoTurno({ config })`, `sessao.selecaoLocal.refinadores({ refino })` (`turno.js:1650`) e `refino` na
  config do orquestrador (`turno.js:2125`).
- `normalizarRefino` recebe o **objeto** (o `JSON.parse` é do Igris) e nunca lança: valor inválido avisa e fica no padrão.

### 1.4 Seleção local (decisor local)

**Apagar:** `fabrica/selecao.js` (643 linhas) e `packages/executor/test/fabrica-selecao.test.js`.
**Usos:** `fabrica/turno.js:96`, `:1648` (`criarSelecaoLocal`), `:2637` e `:2997` (`serializarSelecao`);
`fabrica/perfil.js:66`, `:87` e `:268` (`configDaSelecao`, `registrarCatalogoSemantico`);
`fabrica/treino-continuo.js:18` (`indiceEmUso`, `invalidarSelecaoLocal`); `packages/executor/src/index.js:19`
(reexporta `invalidarSelecaoLocal`); `packages/executor/test/fabrica-aquecimento.test.js:127`.

**No lugar:** import de `@okds/agent-factory/decisoes/selecao`. Três mudanças de assinatura (sem env, sem Igris):

```js
// turno.js:1648
sessao.selecaoLocal = criarSelecaoLocal({
  dataDir: configIgris.dataDir,
  config: configDaSelecao(lerJson(env.IGRIS_CHAT_FABRICA_SELECAO), { slug, limiaresDoModelo }),
  limiaresDoModelo,   // (slug) => ({ decisorBase: { full, candidate } }); no Igris, `limiaresDoModelo` de '@igris/embeddings/limiares'
  embedder,           // { modelSlug } ou () => embedder; no Igris, getEmbedderDoKairos
});
// perfil.js:87
configDaSelecao(lerJson(env.IGRIS_CHAT_FABRICA_SELECAO)).tetos.kairosTools ?? Number.MAX_SAFE_INTEGER
```

- `configDaSelecao(obj, { slug, limiaresDoModelo })` recebe objeto (era `configDaSelecao(env)`). `undefined` = padrão
  sem aviso; o que não é objeto simples avisa uma vez. `slug` é função (`() => getEmbedderDoKairos()?.modelSlug ?? null`,
  o `slugAtivo` de `fabrica/selecao.js:178`).
- **Armadilha: sem `limiaresDoModelo` os cortes da base voltam ao valor fixo do e5** e a origem do corte vira `fixo`
  (`decisoes/src/local/selecao.js`, `comBaseDoModelo`). No Igris a base vinha da linha do modelo ativo
  (`fabrica/selecao.js:172`); se o Igris esquecer de passar `limiaresDoModelo`, o decisor local passa a cortar com o número
  do e5 em qualquer embedder, sem erro. Confira `cortesOrigem.base` no `fabrica.json`: tem de ser `modelo` (ou `override`).
- O Igris importava `limiaresDoModelo` de `@igris/embeddings/limiares` e `getEmbedderDoKairos` de
  `@igris/semantic-context` dentro de `fabrica/selecao.js:21-22`. Esses dois imports **somem com o arquivo**: o Igris
  os entrega por parâmetro. O slug padrão (`fabrica/selecao.js:178`, `getEmbedderDoKairos()?.modelSlug`) passa a ser o
  `embedder` que o Igris dá.
- As funções de estado por `dataDir` mantêm os nomes (`registrarCatalogoSemantico`, `indiceEmUso`,
  `invalidarSelecaoLocal`, `serializarSelecao`, `registrarDecisao`, `registrarPromovidasNoTurno`); só troca o import.
- `_limparSelecaoParaTestes` e `_memoDeDerivacoesParaTestes` seguem exportadas, só para teste.

### 1.5 Cartão sugerido

**O arquivo `fabrica/cartao-sugerido.js` não pode ser apagado inteiro.** Ele faz duas coisas: (a) a lista de formatos
e o texto do índice, que a fábrica já tem; (b) ler `IGRIS_CHAT_FABRICA_CARTAO` e **decidir o padrão do Igris**,
`funcoesSugeridas` (`fabrica/cartao-sugerido.js:7`). A fábrica tem padrão **`completo`** (`formatoDoCartao`,
`orquestrador/src/cartao-sugerido.js:11`) e **lança** com valor inválido. Sem (b), o Igris voltaria ao cartão
completo em silêncio.

**Reduzir** o arquivo ao leitor de ambiente (as ~10 linhas de `cartaoSugeridoDoAmbiente`, com o padrão
`funcoesSugeridas` e o aviso por valor inválido) e **apagar** o resto. `fabrica/perfil.js:301` e `:336` continuam
passando `cartaoSugerido`. A fábrica não exporta o módulo de cartão em subpath: o Igris mantém a própria lista de
três valores. Com o índice indo para a fábrica (§1.1), o import de `cartao-sugerido.js` em `indice-de-capacidades.js`
some junto com aquele arquivo.

## 2. O que o Igris passa a ler e entregar em objeto

A fábrica não lê `process.env` (`test/pureza.test.js` trava isso). Tudo que o Igris controlava por env continua sendo
**lido pelo Igris**, uma vez, e **entregue em objeto**:

| Env var do Igris | Hoje lida em | Vira | Entregue a |
|---|---|---|---|
| `IGRIS_CORTE_MEMORIA` | `fabrica/corte-de-funcao.js:69` | `corteDeFuncao.ativo` | `criarOrquestrador` |
| `IGRIS_CORTE_MEMORIA_NOTA` / `_CAMPO` / `_KAIROS` | `corte-de-funcao.js:94-96` | `corteDeFuncao.semanticasDoPiso.memoria.{corte,campo,corteKairos}` | idem |
| `IGRIS_CORTE_CARREGADA` | `corte-de-funcao.js:101` | `corteDeFuncao.carregada.ativo` | idem |
| `IGRIS_CORTE_CARREGADA_CABECA` / `_Z` | `corte-de-funcao.js:102-103` | `corteDeFuncao.carregada.{cabeca,z}` | idem |
| `IGRIS_CHAT_FABRICA_REFINO` (JSON) | `fabrica/refinadores.js:199` | `normalizarRefino(obj)` | `refinadoresDoTurno`, `selecaoLocal.refinadores`, `refino` |
| `IGRIS_CHAT_FABRICA_SELECAO` (JSON) | `fabrica/selecao.js` (`configDaSelecao(env)`) | `configDaSelecao(obj, {...})` | `criarSelecaoLocal`, `perfil.js:87` |
| `IGRIS_CHAT_FABRICA_CARTAO` | `fabrica/cartao-sugerido.js` | `cartaoSugerido` | `criarOrquestrador` |

- O Igris faz o `JSON.parse` e a leitura de vírgula decimal (`0,45`) que o `cortesDoAmbiente` fazia. A fábrica só
  recebe número.
- **Tolerância a valor inválido é do Igris.** `normalizarCorte` lança; o Igris, ao montar o objeto, avisa e deixa o
  campo de fora (o mesmo contrato de antes). `normalizarRefino` e `configDaSelecao` já avisam e voltam ao padrão.
- `IGRIS_CHAT_FABRICA_DECISOR` (liga/desliga o decisor) continua do Igris: é o `ativo` que ele passa a
  `selecaoLocal.refinadores({ ativo })` e a condição para montar `refinadores` na config (`turno.js:2054`).
- As outras envs `IGRIS_CHAT_FABRICA_*` (`DESPEJO`, `LOOP`, `TREINO`, `POWERS`, `LIMIARES`, `FILLER`, `CALIBRACAO*`) não
  mudam: nenhuma das cinco peças acima as lia.

## 3. Campos novos que o Igris pode ligar (opt-in, não substituem cola)

Estes não têm cópia no Igris; ligar é decisão do Igris (nenhum é necessário para a troca da §1):

- `tetoDoSystem: { chars }`: aviso quando o system passa do teto (`renderErrors` + `aoEvento({ tipo: 'fabrica:teto-do-system' })`).
  O Igris mediu 386 mil caracteres numa sessão. `chars` precisa ser inteiro maior que 0 (recusa de montagem).
- `aoRegistrarCaso` / `dadosDoCaso`: monta o caso de treino no fecho do turno. O Igris grava hoje em
  `fabrica/treino-continuo.js`; dá para trocar a montagem pela da fábrica e manter a gravação dele.
- `cargaPorChave` + `chaves` + `catalogoDeChaves` (0.3.0 e 0.2.5): o Igris não usa chaves de trabalho hoje.

**Capacidade de conhecimento (0.4.0) ainda não vale para o Igris.** A `0.4.0` traz `tipo: 'conhecimento'` e `itens`
(`orquestrador/CAPACIDADES.md` §13). Esse tipo só funciona no layout `agrupado`: com `layoutDasCapacidades` `diario` ou
`lista-fixa`, a fábrica **recusa** a montagem (`conhecimento só é suportado no layout 'agrupado'`). O Igris usa
`lista-fixa` (`fabrica/perfil.js:349`), então **não pode declarar capacidade de conhecimento** enquanto isso não mudar.
Quem não declara o tipo não é afetado: o turno é byte a byte o de antes (`test/compat-sem-conhecimento.test.js`). O que
decidir, e como adotar, está na §9.

## 4. O que muda no comportamento

1. **Linha do índice: só a 1ª frase da `descricao`.** O Igris punha a descrição inteira
   (`fabrica/indice-de-capacidades.js:58-59`); a fábrica corta na primeira frase (`orquestrador/src/indice-de-capacidades.js`,
   `renderizarIndiceDeCapacidades`). O bloco do system muda de bytes **uma vez** e o prefixo de cache esfria na
   virada. O índice fica menor (o Igris mediu ~8 mil caracteres para 33 capacidades, spec `2026-10-19`).
2. **A contribuição do índice muda de identidade.** Igris: `ref: 'executor/stable/capability-index'`, `kind: 'context'`,
   `volatil: true` (`fabrica/indice-de-capacidades.js:68-73`). Fábrica: `ref: 'orquestrador/stable/capability-index'`,
   `kind: 'knowledge'`, `volatil: false`. Procure no Igris quem cita `capability-index` (rastro, `refsVolateis`,
   despejo): **(conferir)**. O texto do índice é constante, então reler ou não em turno trivial não muda o que o
   modelo vê; a diferença só aparece com `separarSystemVolatil` ligado (o Igris não liga na `0.1.x`): o índice
   passa a ficar no bloco estável, dentro do prefixo do cache.
3. **Evento do teto usa `.tipo`**, não `.type`: `aoEvento({ tipo: 'fabrica:teto-do-system', turno, tamanho, teto })`
   (a convenção dos diagnósticos da fábrica, ao lado de `fabrica:catalogo-mudo`). `.type` é dos eventos do genos.
4. **`normalizarCorte` lança** em vez de avisar (§1.2). Quem chama é a montagem: erro de config derruba o turno 1,
   não passa em silêncio.
5. **Recusas novas** (só para quem liga o campo): R9 (índice sem capacidade fora do piso), R10 (carga por chave
   inválida, inclusive sem `chaves`), R11 (corte inválido, vazio, capacidade/função inexistente) e `tetoDoSystem`
   inválido. Texto em `orquestrador/REGRAS.md`.
6. **`aoChamada` (`fase: 'fim'`): `ok: false` agora também vale para recusa devolvida sem lançar** (0.2.1). O Igris lê
   `c.ok === false` como "falhou" em `fabrica/turno.js:2235`; recusa devolvida passa a contar como falha lá. O campo
   aditivo `desfecho` (`'concluiu'` | `'recusa'` | `'lancou'`) distingue. **(conferir)** se o card e o registro do
   Igris devem tratar `recusa` como `lancou`.
7. **Função recusada deixa de contar como "usada"** no registro de uso do despejo (0.2.1: `usosDoTurno` ignora
   `!op.ok`) e `consultasDoTurnoDe` (apoio) devolve `ok: false` para consulta recusada. O contexto fixo do despejo
   pode mudar levemente em sessões com recusas.
8. **`mensagemDeToolDesconhecida(toolName, nomesDoCatalogo?)`** (0.2.3) tem texto novo: função do catálogo que ficou sem
   manual manda carregar com `load_capability`; nome com `__` fora do catálogo diz que não existe. O Igris usa
   `isUnknownToolError`/`unknownToolNeutralMessage` próprios (`fabrica/turno.js:2242`): conferir se algum teste
   compara o texto da fábrica **(conferir)**.
9. **`falhaDoResultado` lê mais formas de motivo** (0.2.1: `erro`, `mensagem`, `message`, `motivo`, `code`, retorno
   MCP `isError`); o motivo vai cortado em 300 caracteres para o bloco `<turn_operations>` e o histórico.

O que **não** muda para o Igris: `mecanicaNoCatalogo` (0.2.0), `separarSystemVolatil` (0.2.2), o atalho do catálogo no
protocolo nativo (0.2.3) e a contribuição por chave (0.2.5) são opt-in ou do protocolo `nativo`; o Igris usa
`envelope`. O `cartaoSugerido` e o uso declarado já estão no Igris pela `0.1.1`.

## 5. Versões que o Igris nunca rodou

O Igris está na `0.1.1` (`pnpm-workspace.yaml:67`). A `v0.1.1` é um ramo à parte (`release/0.1.x`) e **não é ancestral
de `main`**, então `git log v0.1.1..HEAD` lista também os 4 commits que a `0.1.1` e a `0.2.4` têm em duplicata
(cherry-picks, com hashes diferentes): `3b7eedf`≡`1365060` (formatos do cartão), `e509601`≡`fa1a2db` (opção
`cartaoSugerido`), `71d9541`≡`83c5dc9` (consulta do Jev declarada), `49fb331`≡`50d6044` (turno cancelado não promove).
Esses o Igris já roda. O resto (`git log v0.1.1..HEAD --oneline`):

| Versão | Data | O que muda | Afeta o Igris? |
|---|---|---|---|
| `0.2.0` | 2026-11-01 | `mecanicaNoCatalogo` (opt-in): mecânica de chamada no bloco de capacidades, só no layout `agrupado`. Porte do Ariadne `fc2457a8`. | Não (desligado) |
| `0.2.1` | 2026-11-03 | Registro de operações marca falha a recusa devolvida sem lançar; `falhaDoResultado` lê mais formas; `aoChamada` ganha `desfecho`; ajuste da linha do kairos no `load_capability` por protocolo. | **Sim**: §4 itens 6, 7 e 9 |
| `0.2.2` | 2026-11-04 | `separarSystemVolatil` (opt-in): system em duas mensagens (`sys` / `sys-volatil`) para o cache entre jobs. | Não (desligado) |
| `0.2.3` | 2026-11-16 | Atalho do catálogo no protocolo nativo; `mensagemDeToolDesconhecida` com 2º argumento e texto novo. | Só o texto (§4 item 8) |
| `0.2.4` | 2026-11-25 | Leva a `0.1.1` (cartão sugerido, uso declarado) à linha `0.2.x`. | Não: já roda pela `0.1.1` |
| `0.2.5` | 2026-11-27 | Contribuição por chave (`chaves`, `catalogoDeChaves`, `semanticaSemChave`, `limiaresDeConversa`). | Não (opt-in) |
| `0.3.0` | 2026-11-27 | Índice, carga por chave, corte de função, fiação do decisor e da seleção local, teto do system, registro de casos. | **Sim**: este guia |
| `0.4.0` | 2026-11-28 | Capacidade de conhecimento (itens, carga por chave e por fato, tetos, despejo por item). | Não (opt-in): §9 |
| `0.4.5` | — | Escrita do loop que pode ter executado sai como efeito desconhecido; o sinal do loop chega ao handler. | **Sim**: §14 |
| `0.4.6` | — | Só exemplos, comentários e documentos. Nenhum código mudou. | Não |
| `0.4.7` | — | Ação autorizada do loop que passa da espera pode terminar em segundo plano. | Só ao ligar: §15 |
| `0.4.8` | — | Cancelar na preparação vale; a ação autorizada passa por uma conferência do pedido. | **Sim**: §16 |
| `0.4.9` | — | Host pede a dona de um cartão e escreve a legenda das sugeridas; entrega `sugestao` no loop. | Só ao ligar: §17 |

Detalhe de cada versão em `CHANGELOG.md`. Os commits de documentação (`e599c8b`, `042d8ad`, `a505950`) não mudam código.

## 6. Como subir a versão no Igris

1. No `pnpm-workspace.yaml` do Igris há **duas linhas** do `@okds/agent-factory`: a do `catalog:` (`#semver:^0.1.1`,
   `:67`) e a de `overrides:` (commit fixado, `:87`). **O `overrides` vence o catálogo**: subir só o catálogo não tem
   efeito. Troque as duas: catálogo para `#semver:^0.3.0` e o `overrides` pelo commit da tag `v0.3.0`
   (`git rev-parse v0.3.0` neste repositório, depois que a tag existir), com o comentário `# 0.3.0`.
2. Em `0.x` o `^` não atravessa minor: `^0.1.1` não alcança `0.3.0`, daí a troca explícita.
3. `peerDependencies` não mudaram (`@okds/kairos` `>=0.840.261021 <0.842.0`, `genos-orchestrator` `^0.3.12`): o Igris
   (kairos `^0.840.261021`, genos `0.3.14`) já atende.
4. `pnpm install` e conferir uma cópia só de `genos-orchestrator` e de `@okds/kairos`.
5. Aplicar a §1 peça por peça (índice, corte, refinadores, seleção, cartão), **um commit por peça**, com a bancada
   verde entre elas (§7).

## 7. Como conferir na bancada do Igris

**Testes do Igris que deixam de existir** (a cola foi apagada; o teste do mecanismo mudou para cá):

| Teste do Igris (`packages/executor/test/`) | Passa a ser, nesta fábrica |
|---|---|
| `fabrica-indice-de-capacidades.test.js` | `orquestrador/test/indice-de-capacidades.test.js` |
| `fabrica-corte-carregada.test.js` | `orquestrador/test/corte-de-funcao.test.js` |
| `fabrica-corte-memoria.test.js` | `orquestrador/test/corte-de-funcao.test.js` |
| `fabrica-refino.test.js` | `decisoes/test/refinadores-do-turno.test.js` |
| `fabrica-selecao.test.js` | `decisoes/test/selecao.test.js` |

`cortesDoAmbiente(env)` virou `normalizarCorte(obj)`, `configDeRefino(env)` virou `normalizarRefino(obj)` e
`configDaSelecao(env)` virou `configDaSelecao(obj, {...})`: os testes foram portados com objeto no lugar de env, com
`dataDir` temporário.

**Testes que ficam no Igris** e passam a provar a **configuração**, não o mecanismo:

- `fabrica-perfil.test.js`: o objeto entregue à fábrica (campo `indiceDeCapacidades` com `prioridade` 490,
  `corteDeFuncao` com `excluir: ['memoria']` e `semanticasDoPiso.memoria`, `cartaoSugerido` do env). É onde cabe a
  prova de que o env continua mandando.
- `fabrica-turno-selecao-padrao.test.js`: prova o turno completo (`executarTurnoPelaFabrica`) com a seleção local.
  Fica, e não deve mudar de resultado.
- `fabrica-aquecimento*.test.js`: só troca o import de `indiceEmUso`/`_limparSelecaoParaTestes` (`:127`).
- `fabrica-corte-do-envelope.test.js` e os demais `fabrica-*` não tocam as cinco peças.

**Provas de equivalência a rodar, nesta ordem:**

1. **Índice:** gerar o `<capability_index>` antes e depois na mesma sessão e comparar. A diferença esperada é só a
   descrição cortada na 1ª frase (§4 item 1). Posição no system: o índice continua logo antes de `<capabilities>`
   (prioridade 490).
2. **Corte:** num turno com a `memoria` carregada e função semântica de nota baixa, `corteDeFuncao` no retorno traz a
   decisão `regra: 'semanticas-do-piso'`, e a capacidade da `memoria` **não** aparece na regra `carregada`.
   `IGRIS_CORTE_MEMORIA=off` e `IGRIS_CORTE_CARREGADA=off` só registram (`passa` sem rebaixar).
3. **Refino e seleção:** um turno com `IGRIS_CHAT_FABRICA_REFINO` alterando um `prazoMs` mostra o prazo novo no
   `refino` do artefato (prova de que o objeto chegou aos três lugares da §1.3).
4. **Cartão:** sem `IGRIS_CHAT_FABRICA_CARTAO`, o cartão sai `funcoesSugeridas`, não `completo`.
5. Suíte do Igris inteira, contra a mesma baseline de antes da subida.

## 8. Ordem sugerida

Índice → cartão → corte → refinadores → seleção, um commit cada. O corte depende do refinador do anel `tool` estar
estável; refinadores e seleção são a troca mais ampla (`turno.js`, `perfil.js`, `treino-continuo.js` e
`packages/executor/src/index.js`) e vão por último, com a prova 3 da §7.

## 9. De `0.3.0` para `0.4.0`: capacidade de conhecimento

A `0.4.0` acrescenta à fábrica um **tipo de capacidade**: a de **conhecimento**, que carrega texto que o modelo lê (não
função que ele executa). O que é, por que existe e como funciona está em `orquestrador/CAPACIDADES.md` §13 e em
`orquestrador/ARCHITECTURE.md` §3 e §4; aqui está só o que o Igris precisa decidir e fazer. O que depende de código do
Igris que este guia não leu está marcado **(conferir)**.

### 9.1 O que é opt-in, e o que muda sem pedir

- **Tudo é opt-in.** Sem `tipo: 'conhecimento'` na declaração de nenhuma capacidade, e sem `cargaPorFato`/`conhecimento`
  na config, o turno é o da `0.3.0`, byte a byte (`test/compat-sem-conhecimento.test.js`, três protocolos, cinco
  variantes de configuração, valores gravados na `0.3.0`), **com as duas exceções abaixo**: a DA2 e a correção do `can`.
- **Duas mudanças sem pedir.** A primeira é a DA2: o que `cargaPorChave` carrega conta como "no system" **no mesmo turno**, também
  para capacidade de ação. Antes, com `despejo.cauda`, a capacidade carregada pela chave ia para a cauda da mensagem e só
  entrava no system no turno seguinte. **O Igris não é afetado hoje:** ele não declara `cargaPorChave` nem `chaves`
  (§3). Se um dia ligar a carga por chave junto com a cauda, o texto da capacidade carregada passa a estar no system do
  próprio turno. Como conferir na bancada: rodar o mesmo turno antes e depois e comparar onde o texto da capacidade
  aparece (`payload.system` × `payload.mensagemDoTurno`).
- **A segunda é a correção do `can` (segurança).** O `can` do host passa a valer onde a `0.3.0` o ignorava: (1) na carga por
  chave e no "sobe junto" da cauda, também para capacidade de ação; (2) no **nome pedido pelo modelo**: `load_capability` não
  devolve o manual nem as instruções, `call_capability` responde `permissão negada para <ref>` sem executar e a chamada
  direta pelo nome (envelope e fence) também; vale para o `requires` da **capacidade** e para o da função (o Kairos só
  conferia o da função, e a chamada direta não conferia nenhum); (3) no **system acumulado**: a capacidade ou a função
  que o `can` nega num turno **sai** do system no turno seguinte (cartão, instruções, índice e manual), em vez de ficar
  até o fim da sessão. (4) no **loop do Jev** e no **acompanhante**: o espaço do loop só tem o que o `can` permite (o Jev não executa a função negada, nem pela `intencaoAnterior`, e o modelo não lê o manual dela), e a função negada que acompanha uma função liberada (`acompanha` ou `view.exibir: 'auto'`) não leva o manual ao system. **O Igris usa o loop**, então esta é a que ele mais sente: quem tem `requires` em capacidade ou função e o `can` nega passa a ter o Jev sem essa função e sem o manual dela; existia na `0.3.0`. **Só muda o turno de quem tem `can` negando algo**; o host que não nega nada roda o mesmo turno, byte a byte (o Igris
  só é afetado se declara `requires` em capacidade ou função e o `can` o nega **(conferir)**). Como conferir na bancada: rodar um turno
  em que o `can` nega uma capacidade já carregada e olhar `payload.system` (não deve ter o texto dela).
- **Quatro exports novos no contrato público** (`LEGENDA_CAUDA_COM_ITENS`, `perguntaDeItem`, `exemplosDosItens` e o
  subpath `@okds/agent-factory/conhecimento`): quem tem teste que lista os exports da fábrica vê a diferença **(conferir)**.
- Peers: `@okds/kairos` `>=0.840.261021 <0.842.0` e `genos-orchestrator` `^0.3.12`. Não mudaram; o Igris já atende.

### 9.2 O que o Igris precisa decidir antes de adotar: o layout

A capacidade de conhecimento só é tratada no layout `agrupado`. O Igris usa `lista-fixa` (`fabrica/perfil.js:349`: lista fixa
de funções, manual junto da capacidade, decisão do dono na spec de estabilização do cache, `2026-10-15`, §7). Com
`lista-fixa`, **a fábrica recusa a montagem** se houver capacidade de conhecimento, em vez de deixar o texto sumir do
prompt. Há dois caminhos, e **nenhum é desta versão**:

1. **A fábrica passa a tratar o conhecimento no layout `lista-fixa`** (versão futura). Mantém o prompt do Igris como é.
   Custa trabalho na fábrica (o bloco de conhecimento no lugar certo da lista fixa) e uma nova medida de cache.
2. **O Igris muda para `agrupado`.** Já funciona, mas muda o prompt inteiro dele (e a decisão do dono da lista fixa).

A escolha é do Igris e do dono. Até lá, **não declare capacidade de conhecimento**.

### 9.3 O que o Igris pode mover para conhecimento

O candidato natural é o `prompt.md` longo de um poder: `whatsapp` (24 mil caracteres), `visual_board` (29 mil),
`gestao_pessoal` (32 mil), `async-shadows` (34 mil), `skill-system` (16 mil). Hoje o adaptador
`packages/powers/src/fabrica/capacidade.js` compila `power.json` + `prompt.md` numa `CapacidadeDeclarada` **de ação**; o
`prompt.md` vira o texto da capacidade **(conferir** em que campo: `instrucoes`, `awareness` ou `descricao`**)**. O desenho
possível, por poder:

- a capacidade de **ação** continua com as funções e com um `instrucoes` curto;
- uma capacidade de **conhecimento** do poder (id com hífen, como `idDeCapacidade` já faz; o `id` do **item** é o
  contrário: `[a-z0-9_]`, sem hífen) leva o texto-base curto e um item por seção do `prompt.md`, cada um com `resumo`
  de uma linha (é a linha do índice), `semanticText` e `exemplos`.

Duas regras de partida:

- **Item `fixo` só quando é usado quase sempre.** O padrão é `false` (também em capacidade de piso). Fixo custa o texto em
  todo turno; não fixo custa um turno a mais de pedir. A conta está em `CAPACIDADES.md` §13 e, para o Ariadne, na spec
  da frente (item usado em 90% dos trabalhos é fixo; abaixo disso só se for pequeno).
- **O Igris não usa chave de trabalho**, então o item chega **pelo pedido do modelo** (o índice de conhecimento lista o
  nome) ou **pela semântica** (por isso o item precisa de `semanticText` e `exemplos` bons). `cargaPorChave` e
  `cargaPorFato` ficam para quando o Igris tiver um fato para declarar.

**O que NÃO muda para conhecimento: habilidades e memória.** Continuam **fontes** (`fonte`, `aoSemear`,
`aoPrepararHabilidade`, o ciclo de aceite de contribuição). Elas têm vida na memória de trabalho do Igris, não só no
prompt, e a capacidade de conhecimento não substitui isso.

### 9.4 Passo a passo (quando o Igris decidir)

1. **Resolver o layout** (§9.2). Sem isso o passo 3 recusa na montagem.
2. **Subir a versão.** No `pnpm-workspace.yaml` do Igris, as duas linhas: o catálogo para `#semver:^0.4.0` e o
   `overrides` pelo commit da tag `v0.4.0` (`git rev-parse v0.4.0` neste repositório, depois que a tag existir), com o
   comentário `# 0.4.0`. Em `0.x` o `^` não atravessa minor. `pnpm install` e uma cópia só de `genos-orchestrator` e de
   `@okds/kairos`. **Suba a versão e prove o turno igual (§9.1) antes de declarar qualquer conhecimento.**
3. **Declarar a capacidade de conhecimento** no adaptador: `tipo: 'conhecimento'`, `instrucoes`, `itens`. As recusas R12,
   R13 e R17 dizem o que está errado, nomeando a capacidade e o item (`orquestrador/REGRAS.md`).
4. **Exemplos e calibração.** Os `exemplos` dos itens entram no calibrador à parte: `resumo.exemplosDeItens` e
   `resumo.itensSemExemplos`. Item sem exemplo não é erro nem trava os limiares.
5. **O decisor.** O refinador do anel `tool` de `decisoes/` já pergunta "o texto vai ser necessário?" para item: nada a
   fazer. Ele conta só **funções** em `maxFull` e em `enviar` (o item vai depois delas e tem o teto por tamanho), então a
   escolha das funções é a mesma com e sem conhecimento. Se o Igris tem um refinador de `tool` próprio **(conferir)**, ele
   lê `meta.conhecimento` para fazer a pergunta certa e recebe a lista com as funções primeiro (posições contadas como se o
   item não existisse), o item depois, e `caps` sem a parte do item: a escolha das funções também é a mesma para ele,
   inclusive se ele decide pela posição.
6. **O teto.** `conhecimento.tetoSemantico` limita, em caracteres, o que a semântica traz por turno (padrão 8000). Comece
   no padrão e meça.
7. **As legendas.** As legendas do Igris (`LEGENDAS` em `fabrica/perfil.js`, inclusive `candidatosFuncoesSugeridas` e
   `capacidadesListaFixa`) falam de funções, não de itens. Com `cartaoSugerido: 'funcoesSugeridas'` e conhecimento no
   catálogo a fábrica usa a legenda própria dos candidatos, mas **só se o Igris não passar a dele**: o Igris passa
   `legendas.candidatos` (`fabrica/perfil.js:337-339`), que vence **(conferir)** e precisaria falar de itens.

### 9.5 Lista de conferência

- **Antes de declarar nada:** o turno da `0.4.0` é igual ao da `0.3.0` na mesma sessão (system, mensagens, retornos,
  eventos, estado), **exceto onde o `can` nega algo** (§9.1: permissão negada ou revogada no meio da sessão), e onde a DA2
  vale (só com `cargaPorChave` e cauda).
- **Com uma capacidade de conhecimento:** `<knowledge_index>` aparece uma vez e é idêntico em todos os turnos da sessão;
  `<knowledge>` (guias carregados) fica **depois** do corte do system se o Igris usar `separarSystemVolatil` **(conferir)**;
  o item que o modelo pede chega no retorno da ferramenta e, no turno seguinte, no system.
- **O item chamado como função:** se o modelo tentar executar um item, o retorno é `{ erro: 'item_de_conhecimento' }`. Esse
  retorno passa por `decorarTool` e `aoChamada` do Igris como qualquer chamada, e a fábrica o registra como recusa
  (`aoChamada` com `ok: false` e `desfecho: 'recusa'`, como já faz com a recusa devolvida sem lançar, §4 item 6): o card e o
  registro de uso do Igris devem tratar isso **(conferir)**.
- **`search_capabilities`** mostra o item como se fosse função (nome e resumo). A orientação "isto é texto para ler" fica no
  índice de conhecimento, no cabeçalho dele e na recusa acima; se a mistura confundir o modelo, a saída é uma marca do
  Kairos no resultado, não uma regra da fábrica.
- **Despejo:** com `despejo.despejo`, o item sem uso sai sozinho e o `<descartadas>` cita o que já foi usado e saiu
  (`CAPACIDADES.md` §13.6). Confira que o aviso do Igris ainda fala certo de item.
- **Cache:** medir o system por papel e a razão de cache antes e depois; o prefixo estável não deve mudar quando um item
  é carregado ou sai (teste de integração `orquestrador/test/conhecimento-integracao.test.js`).
- Suíte do Igris inteira contra a mesma baseline de antes da subida.

## 10. De `0.4.0` para `0.4.1`: capacidade de ação carregada na parte volátil

A `0.4.1` acrescenta uma opção, `capacidadesCarregadas`, e **mais nada**. **O Igris não muda:** sem o campo, o turno é o da
`0.4.0`, byte a byte (`test/compat-sem-conhecimento.test.js`). O que é, por que existe e o desenho estão em
`orquestrador/CAPACIDADES.md` §14.

- **O que faz.** Com `capacidadesCarregadas: { classe: 'volatil' }`, a capacidade de ação carregada (por chave, por fato,
  pelo ranking ou pelo `load_capability` do modelo) deixa o `<capabilities>` estável e vai para uma seção volátil, depois do
  corte do system. Serve ao host que corta o system (`separarSystemVolatil`) e quer a mensagem estável igual entre jobs com
  chaves diferentes. Só a posição e a classe mudam.
- **O Igris não pode ligar hoje.** `'volatil'` só funciona no layout `agrupado`, e o Igris usa `lista-fixa`
  (`packages/executor/src/orchestration/fabrica/perfil.js`); com esse layout `criarOrquestrador` lança na criação. Além disso o
  Igris não usa `cargaPorChave`, `cargaPorFato` nem `separarSystemVolatil` **(conferir)**, então não há mensagem estável a
  proteger. Se um dia passar a usar as três coisas e o layout `agrupado`, a opção é a saída; a decisão é do Igris.
- **Como conferir na bancada (quando adotar):** montar dois turnos com chaves diferentes e comparar a mensagem `developer` de
  `id: 'sys'` (deve ser igual) e a de `id: 'sys-volatil'` (leva as capacidades carregadas); o `console.warn` do aviso S-1
  não deve aparecer com as prioridades padrão.
- Peers: `@okds/kairos` `>=0.840.261021 <0.842.0` e `genos-orchestrator` `^0.3.12`. Não mudaram.

## 11. De `0.4.1` para `0.4.2`: a capacidade de ação carregada pela chave conta como uso

A `0.4.2` muda uma regra do despejo e **mais nada**. **O Igris não muda:** o Igris não usa `cargaPorChave` nem `cargaPorFato`
(conferido em 2026-12-02: `grep` no repositório do Igris, fora de `node_modules`, não acha nenhum dos dois), e sem elas, ou sem o despejo, o turno é o da `0.4.1`, byte a byte (`test/compat-sem-conhecimento.test.js`).
O porquê está em `orquestrador/CAPACIDADES.md` §13.6.

- **O que muda.** Com o despejo ligado, a capacidade de ação que a chave ou o fato carrega deixa de sair por falta de uso do
  modelo enquanto o host a carregar. Antes ela saía depois de `x` mensagens e a chave a recarregava no turno seguinte.
- **O que o Igris confere, se um dia usar carga por chave com despejo:** que a capacidade carregada pela chave permanece no
  system entre turnos sem uso; o `estado` do despejo guarda `ultimoUso` dela.
- Peers: não mudaram.

## 12. De `0.4.2` para `0.4.3`: o host informa o uso do turno

A `0.4.3` traz um campo novo e opcional e **mais nada**. **O Igris não muda:** sem o campo o turno é o da `0.4.2`, byte a byte
(`test/compat-sem-conhecimento.test.js`). O porquê está em `orquestrador/CAPACIDADES.md` §13.6.

- **`usoInformadoPeloHost` (opcional).** `(ctx, turno) => string[]`, lido ao fim do turno: o host diz quais capacidades ou itens
  (`<capacidade>` ou `<capacidade>/<item>`) o turno usou, sem depender de `_contribuicoes_usadas`. **O Igris não precisa dele:**
  o uso do Igris vem das funções que o modelo executa e do que ele declara. Só interessa a host de protocolo `nativo` com
  conhecimento na cauda (o Ariadne).
- Peers: não mudaram.

## 13. De `0.4.3` para `0.4.4`: o modelo marca o uso no protocolo `nativo`

A `0.4.4` traz um campo novo e opcional e **mais nada**. **O Igris não muda:** sem o campo o turno é o da `0.4.3`, byte a byte
(`test/compat-sem-conhecimento.test.js`). O porquê está em `orquestrador/CAPACIDADES.md` §13.6.

- **`declaracaoDeUso` (opcional).** Só no protocolo `nativo` (R20). **O Igris não precisa dele:** no envelope o modelo já declara
  em `_contribuicoes_usadas`.
- Peers: não mudaram.

## 14. De `0.4.4` para `0.4.5`: escrita com efeito desconhecido

A `0.4.5` não tem campo novo para ligar. Sem loop, nada muda. A marca de efeito desconhecido vale só para escrita autorizada.
Leitura do loop muda em dois pontos: o handler recebe o sinal do loop, abortado no prazo, e a rejeição sem texto, que saía como
sucesso, sai como falha. O porquê e a lista completa estão no `CHANGELOG.md`.

O que muda para o Igris:

- **Mais chamadas saem como "sem confirmação".** Handler de escrita que lança ou devolve texto `Erro:` (menos o de argumento
  inválido) e código `timeout`, `cancelled` ou `internal` passam a levar a marca, mesmo sem `error.details`. O Igris retira
  essas funções das autorizações do loop até o modelo chamá-las com sucesso.
- **`c.erro` de `aoChamada` ganha o começo `efeito desconhecido — `** nessas chamadas. Onde o registro usa esse texto como
  mensagem (handler que lançou), ele aparece no registro e no cartão, junto da linha própria do host no turno seguinte.
- **A marca posta pelo host no item do rastro continua valendo**: marcar de novo não muda nada.
- **O handler recebe o sinal do loop** e é abortado no prazo dele.
- Peers: não mudaram.

## 15. De `0.4.6` para `0.4.7`: ação autorizada termina em segundo plano

Sem `config.loop.aoTerminarAdiada`, nada muda. O contrato está no `README.md` e a lista completa no `CHANGELOG.md`.

O que o Igris precisa fazer para ligar:

- **Declarar `config.loop.aoTerminarAdiada`** e **repassar `aoAdiar`** do `rodar` ao `rodarLoop`.
- **Separar a fase `adiada` em `aoChamada`.** Ela vem no lugar do `fim`; quem trata tudo que não é `inicio` como `fim` a leria
  como sucesso ou falha.
- **Guardar o que o desfecho precisa na hora do `adiada`** (conversa, turno, sessão). O desfecho pode chegar depois do turno.
- **Não repetir a ação em andamento.** A biblioteca não trava a segunda chamada.
- **Pôr teto próprio.** Handler que nunca responde não gera desfecho.
- **`autorizacoes[].esperaMs`** é opcional; o host valida a faixa.
- Peers: não mudaram.

## 16. De `0.4.7` para `0.4.8`: cancelar na preparação e conferência da ação autorizada

- **Subir o `genos-orchestrator` para `0.3.15`** junto (peer `^0.3.15`).
- **Decisor falso em teste** precisa responder `manda_agora: { noul: 0.95 }` e `pede_a_mais: { noul: 0.1 }`, e o texto do
  pedido precisa citar a coisa do rótulo. Senão a ação autorizada não roda.
- Nenhuma mudança de código no host.

## 17. De `0.4.8` para `0.4.9`: cartão e entrega de sugestão

Sem `promoverDonoDe`, `legendas.habilidades` e função com `entrega` ou `preExecucao: false`, nada muda, com uma exceção: a skill
cujo texto entrou no turno não aparece mais em `<suggested_skills>`. O que cada um faz está no `CHANGELOG.md`.

- Peers: não mudaram.
- **Marcar `preExecucao: false`** na função que lê o texto inteiro de uma habilidade. O gancho sozinho não impede o decisor
  de chegar a ela por ranking, intenção anterior ou consulta anterior.
