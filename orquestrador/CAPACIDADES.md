# Como declarar uma capacidade

> **Copiado de `igris@430d2c9`; o texto ainda descreve o Igris como host de referência.** Links para `docs/`, `packages/executor` e `packages/powers` apontam para o GitHub do Igris no sha de origem; ver [`ORIGEM.md`](../ORIGEM.md).

> Companheiro de [`REGRAS.md`](./REGRAS.md) (as 8 regras de quem monta um
> orquestrador) e de [`ARCHITECTURE.md`](./ARCHITECTURE.md) (as quatro peças).
> Este documento é sobre **uma capacidade**: o que cada campo faz, qual decisão
> ele expressa, e o que já deu errado em cada um.
>
> Pedido do usuário (2026-09-15): *"essa parte da criação, ou no caso da
> adaptação de capacidades, merece toda uma documentação específica para ela."*

---

## 1. O que é uma capacidade

Um agrupamento de funções de um mesmo assunto, e a unidade que o **ranking**
escolhe. Não é uma categoria de organização: é o que entra ou não entra no
prompt de um turno.

```js
{
  id: 'agenda',
  descricao: 'Consulta e marca compromissos na agenda do usuário.',
  piso: true,
  tools: [ /* ToolDeclarada[] */ ],
}
```

`instrucoes` — manual da capacidade, entra só quando ela carrega; `descricao`
continua sendo a linha de índice.

Duas saídas, dois consumidores (`capacidades.js`):

- `montarProviders` → registry do **kairos** (índice, contratos, ranking)
- `toolsExpostas` → registry do **genos** (execução: nome exposto + zod)

**Registro ≠ anúncio.** Toda tool é registrada no genos, sempre. O que o modelo
CONHECE é o que o acumulador pôs no prompt — e é essa diferença que o guarda de
contrato cobra (§6).

---

## 2. `piso` — a decisão que mais importa

| | `piso: true` (default) | `piso: false` |
|---|---|---|
| Provider | `loading.always` — sempre carregado, **fora do ranking** | disputa ranking |
| Quando usar | o papel precisa dela para fazer o mínimo | só importa em contexto específico |
| Exige `semanticText` | não | **sim — recusa de montagem sem ele** |
| Exige embedder | não | **sim — recusa de montagem sem ele** |

**A regra prática:** *função necessária ao papel é fixa.* Se o agente precisa
dela para dar o primeiro passo, deixá-la sob ranking cria um **túnel de
carregamento** — ele gasta uma volta descobrindo que pode agir. Um job que nasce
com propósito único (avaliar um artefato, por exemplo) é o caso extremo: sem as
funções carregadas no turno 1, a volta inteira é desperdício.

⚠️ **Com UMA capacidade semântica só, "semântico" vira "sempre carrega".**
Medido duas vezes nesta base. `rank-providers.js` pula provider `always`, então
um catálogo com uma semântica tem N=1 em `scored`; `zScores` devolve 0 para
todos; `semDispersao` fica verdadeiro; e a saída D6 ("catálogo sem dispersão")
carrega o líder desde que passe do `rawFloor`. Não há comparação relativa para
recusar.

Consequência: **o corte piso × semântico só significa alguma coisa com duas ou
mais semânticas.** Enquanto houver uma, o honesto é declará-la piso.

⚠️ **Com POUCAS capacidades semânticas (N pequeno, tipicamente N=2), o z-score
satura.** `zScores` normaliza pela dispersão do catálogo — com só dois valores
distintos, o desvio padrão populacional é exatamente metade da diferença entre
eles, então o z de cada um é sempre ±1, **não importa a distância real entre os
cossenos**. Medido na bancada (`bancada/cenarios/chat-igris.mjs`, embedder e5,
turno "o que eu tenho na agenda amanhã e quais tarefas estão abertas?"):
`google-calendar` (cosseno 0.8721) virou `full`, `tarefas` (cosseno 0.8675 — a
menos de um ponto percentual de distância) virou `discard` com
`candidates: []`, porque o `zCandidate` default (0.3) barra qualquer z
negativo. O modelo nunca viu o card de `tarefas`, e sem o card não há nome de
função para carregar.

A saída é `ConfigDoOrquestrador.limiares` (`src/index.js`), repassado a
`thresholds.provider` do `createManager` do kairos — abaixar `zCandidate` deixa
o perdedor entrar como card em vez de sumir, sem tocar `rawFloor` (o piso
absoluto continua sendo o único veto de "fora de domínio"). O perfil do chat
(`packages/executor/.../fabrica/perfil.js`, `LIMIARES_CHAT`) usa
`zCandidate: -1.01`, não `-1` exato — a bancada mediu o MESMO par de
capacidades produzindo `z = -1` num turno e `z = -1.0000000000000007` no
seguinte (ruído de ponto flutuante do cálculo do z-score em si), e a
comparação `>=` do kairos é sensível a essa diferença de ~1e-15. A margem de
-0.01 absorve o ruído sem alcançar o território de N>2, onde um competidor que
"quase perdeu" tem z tipicamente bem menos extremo que -1.

**`maxCandidates` (default 8, `DEFAULT_THRESHOLDS.provider` do kairos) segura
o catálogo grande** — `limiares` não o sobrescreve (só `zFull`/`zCandidate`/
`rawFloor` chegam ao override). Com N=27 capacidades semânticas e
`zCandidate: -1.01`, o pior caso por turno é até 5 `full` + 8 `candidate` = 13
cards, nunca o catálogo inteiro — o corte por quantidade é independente do
corte por z-score.

---

## 3. `semanticText` e `awareness` — o documento que o ranking pontua

`semanticText` é **vetorizado e nunca exibido**. Por isso ele fala a língua do
USUÁRIO — como a pessoa pede a coisa —, não a do sistema. A `descricao`, que o
modelo LÊ, continua sendo prosa para humano.

```js
semanticText: 'relatório consolidado fechamento do mês exportar PDF planilha '
  + 'resumo do período quanto foi no total balanço mensal',
awareness: {
  useWhen: [
    'o usuário pede um fechamento ou consolidado de um período',
    'o usuário quer exportar um resumo em arquivo',
  ],
},
```

⚠️ **`skipWhen` ATRAI o que pretende excluir.** Bag-of-words não entende
negação: a palavra escrita ali para tirar um assunto passa a pontuar por ele.
Medido no Ariadne (`capacidades/codigo.ts:37-42`): um `skipWhen` dizendo "os
REGISTROS mostrados na tela" fez `codigo` ganhar de `dados` no léxico
(0.400 × 0.200) numa pergunta sobre registros.

**Para excluir, descreva o caminho CERTO** ("isso vai por pipeline"), nunca
repetindo o vocabulário do vizinho.

### O piso absoluto, que barra antes de qualquer ranking

A estratégia default do kairos usa `rawFloor: 0.8` — piso no cosseno **cru**,
calibrado na escala do e5 (faixa 0.7–0.9). Ele é aplicado em
`rank-providers.js` **antes** do z-score e **não consulta o léxico**: uma
capacidade com `lexical: 0.75` e `vector: 0.46` é descartada por
inelegibilidade.

Consequência prática para quem escreve teste: **o `FakeEmbedder` não carrega
capacidade semântica nenhuma, nunca** — bag-of-words hasheada produz cosseno
estruturalmente abaixo de 0.8. Layout e legenda se iteram com ele; **roteamento
só em e5**.

---

## 4. `fixa` — o mínimo de uma capacidade semântica

Regra do usuário: *"tools mínimas dentro de uma capacidade devem ser fixas,
porque se eles semanticamente aderiram a outra parte daquela capacidade,
possivelmente as básicas ele vai precisar também."*

`fixa` governa **só** `pinned` na tool; `loading.always` do provider continua
saindo de `piso`. Default: herda o `piso` da capacidade.

```js
{
  id: 'relatorios', piso: false, semanticText: '…',
  tools: [
    { name: 'listar', fixa: true,  /* … */ },  // chega com contrato quando a capacidade vem
    { name: 'emitir', /* herda: não-fixa */ }, // hidrata por score próprio
  ],
}
```

⚠️ **Assimetria deliberada.** `fixa: true` em capacidade **semântica** é o caso
de uso. `fixa: false` em capacidade **piso** é permitido pelo tipo e
**perigoso**: o provider é `always`, então o índice anuncia o nome sempre, mas o
contrato só hidrata se o score individual trouxer — o modelo vê o nome e chama
sem o manual. É a anatomia exata do defeito medido no pipeline V2 do Ariadne
(`projeto/tool/ler` chamada com `args: {}`, recusada por campo obrigatório
ausente).

**A seletividade correta é no nível da CAPACIDADE.**

---

## 5. A tool: o que o host escreve e o que a fábrica escreve

```js
{
  name: 'ler',
  description: 'Lê o conteúdo de um arquivo autoral elegível.', // vira linha de ÍNDICE
  inputSchema: { /* JSON Schema */ },                            // vira os ARGUMENTOS
  contract: 'Path tem de vir de `projeto_listar` ou de uma referência já conhecida.',
  schema: z.object({ path: z.string() }),                        // validação na EXECUÇÃO
  effect: 'read',
  handler: async (args, ctx) => { /* … */ },
}
```

**A divisão de responsabilidade:** o host escreve a **prosa**; a fábrica escreve
a **forma**. `contract` é o parágrafo de cima — o que não cabe no schema:
pré-condição, o que o host recusa, para onde ir em vez disto. Os argumentos
entram **sempre**, renderizados de `inputSchema` (`contrato.js`), e o host não
tem como omiti-los:

```
Path tem de vir de `projeto_listar` ou de uma referência já conhecida.
  Args:
    - `path*`: string — Caminho relativo à raiz do projeto.
    - `offset?`: number — Deslocamento em caracteres; omitido lê do início.
```

`*` obrigatório, `?` opcional, o tipo, a descrição do campo. Objeto aninhado e
array de objeto expõem os próprios campos, indentados.

Isso existe porque as duas alternativas foram medidas e as duas são ruins:
despejar o JSON Schema cru (completo e ilegível) ou listar só os nomes
(`Campos obrigatórios: path.` — legível e vazio).

### Nome exposto: uma convenção só

O modelo chama pelo **nome exposto** (`nomeExposto`): `<capacidade>__<tool>`, ou
a key crua se `prefixarTools: false`.

⚠️ **Ao citar uma tool irmã dentro de um `contract`, use o nome exposto.** O
pipeline V2 do Ariadne citava `spec/tool/ler` na prosa enquanto o índice
anunciava `spec__ler` — duas convenções para a mesma função no mesmo prompt. Foi
um modelo reconciliando duas convenções que produziu o `spec.spec_propor`
inventado (pipeline `23bc30a2`).

`load_capability` aceita as três formas (ref completa, nome exposto, key
sozinha — `resolveToolIdent`), então o nome exposto funciona **e** é consistente.

⚠️ **`prefixarTools: false` só é seguro sem colisão de key.** Com `ler` em duas
capacidades, o nome cru é ambíguo e o resolvedor recusa.

---

## 6. As três peças que fazem o candidato funcionar

Uma capacidade semântica não carregada vira **card**. Três peças precisam
concordar, e mudar uma sem as outras quebra o ciclo:

| Peça | Papel | Onde |
|---|---|---|
| **Card com nomes** | dá o NOME da função | `cardsComFuncoes`, `index.js` |
| **Legenda `candidatos`** | diz o que fazer com ele | `LEGENDAS_PADRAO`, `prompt-builder.js` |
| **Guarda de contrato** | recusa se ele pular o passo | `recusaSemManual`, `index.js` |

Já quebrou uma vez: o card ganhou os nomes e a legenda continuou dizendo *"diga
o que quer fazer em vez de inventar um nome de função"* — mandando declarar
intenção com os nomes impressos logo abaixo.

O guarda lê do **acumulado** (`acumulacao.system.capacidades[].funcoes[]` com
`manual` preenchido), não do discover: uma tool cujo manual entrou três turnos
atrás continua no prompt e tem de ser permitida. Ele **não lança** — devolve
texto que o modelo pode agir em cima. E as **meta-tools nunca são guardadas**: a
saída de emergência não pode ser bloqueada por ela mesma.

### 6.1 Decisor externo (`aoDescobrir`)

> **Histórico:** substituído pelos refinadores em 2026-09-20; passar `aoDescobrir` hoje lança `TypeError` (`src/index.js`, recusa no início de `criarOrquestrador`). O texto abaixo descreve o gancho como era e fica por registro; o mecanismo vigente é `config.refinadores` ([`ARCHITECTURE.md`](./ARCHITECTURE.md) §3 e §5).

`config.aoDescobrir` é um gancho OPCIONAL entre o discover do kairos e a
montagem do prompt (chamado uma vez por turno, nunca em `unchanged`). Ele só
**amplia** o que o kairos já decidiu — nunca chama tool, nunca tira nada:
devolve `{ carregar: string[] }` com refs, nomes expostos, keys ou ids de
capacidade, e a fábrica aplica com o MESMO mecanismo do `load_capability` no
meio do turno (`comCarregadasNoTurno` + a política de sessão do kairos + um
SEGUNDO `prepareTurn`). Um id de capacidade expande só para as funções `fixa`
dela (§4) — nunca para o catálogo inteiro; é por isso que `fixa` importa aqui
tanto quanto no piso: só uma tool `pinned` tem o manual GARANTIDO só por o
provider carregar. Para uma função pedida por ref que não é `fixa` e cujo score
não bastava, a fábrica usa o mesmo fallback que já cobre "capacidade carregada
num turno anterior que este discover não rehidratou" — sem ele a função ficaria
carregada mas MUDA, com o nome no índice e sem contrato para chamar. Sem
`config.aoDescobrir`, nada disto roda e o turno é byte a byte o de sempre.

---

## 7. Adaptar, em vez de reescrever

Quando o host já tem vocabulário próprio de capacidade, o caminho é um
**adapter** — função pura que traduz para a forma da fábrica —, não reescrever
as declarações.

Referência real: `src/pipeline-v2/contributions/paraFabrica.ts` (Ariadne),
que traduz `V2Contribution` em contribuição da fábrica. O que ele mostra:

- **Reusar os filtros que já existem** em vez de reimplementar (ele chama
  `rolesFor`/`appliesTo`, os mesmos do renderizador legado) — fidelidade é o
  requisito: o adapter não pode entregar o que o caminho antigo não entregaria,
  nem esconder o que ele entregaria.
- **Honrar a declaração que o host já faz.** O Ariadne já dizia
  `delivery: 'piso' | 'condicional' | 'semantica'`; o adapter não inventou
  vocabulário, só fez a declaração existente finalmente significar algo.
- **Derivar o que a fábrica exige do que o host já tem** — o `ref` de três
  partes saiu de `<origem>/<type>/<id>`, com o `type` que o host já declarava.

---

## 8. A lista de conferência

Antes de dar uma capacidade por pronta:

- [ ] `piso` é uma **decisão**, não o default por inércia? Se é necessária ao
      papel, é piso.
- [ ] Se `piso: false`: tem `semanticText` na língua do usuário? Tem embedder?
      Existe uma **segunda** capacidade semântica para o ranking comparar?
- [ ] `skipWhen` não repete o vocabulário do vizinho?
- [ ] O mínimo dela está `fixa: true` se ela é semântica?
- [ ] O `contract` de cada tool cita tool irmã pelo **nome exposto**?
- [ ] O `inputSchema` tem `description` em cada campo? (é o que vira o manual)
- [ ] Nenhum nome de tool foi para o **prompt base** (regra 5 do `REGRAS.md`) —
      exceto catálogo fechado, onde tudo é piso.
- [ ] Rodou na bancada (`src/fabrica/bancada/`) e olhou o prompt montado?

---

## 9. Fonte: carga determinística

Uma **fonte** é um campo opcional da capacidade (`fonte: FonteDeclarada`, [`ARCHITECTURE.md`](./ARCHITECTURE.md) §3).
O que interessa aqui é `fonte.selecionar`: uma função da própria capacidade que olha o turno e diz,
**por regra e sem ranking**, que outras capacidades têm de estar carregadas.

**Como funciona.**

1. A fábrica chama `fonte.selecionar(ctx, { vetor1, embedar, capacidadesCarregadas })` de cada capacidade
   com fonte, em paralelo, com prazo próprio (`prazoDaFonteMs`, 800 ms; fonte lenta ou que lança entra sem
   seleção e nunca derruba o turno) (`src/index.js:3393-3403`; JSDoc de `prazoDaFonteMs`, `src/index.js:525-530`).
2. A função devolve uma `Selecao`. O campo `carregar` é uma lista de **ids de capacidade**.
3. A fábrica junta os ids conhecidos (id desconhecido não promove e sai em `renderErrors`:
   `src/index.js:3464-3473`) e os põe em `loadedProviders` do **estado do kairos**, antes do primeiro
   `prepareTurn` do turno (`src/index.js:3699-3703`; a chamada está em `src/index.js:3737-3741`). Não há
   segundo `prepareTurn` por causa disso: o id em `loadedProviders` é hidratado (índice e instruções) no mesmo
   `discover()`, como um provider carregado num turno anterior (`src/index.js:3684-3691`).

**O que chega com a capacidade.** Carregar a capacidade traz as funções `fixa` dela — o mínimo, que chega
com manual (§4; `ARCHITECTURE.md` §4: `pinned` hidrata sempre que o provider carrega). O resto das funções
o anel `tool` decide pela nota de cada uma (insight do Ariadne
`docs/insights/2026-11-27-fabrica-desenho-e-o-ariadne.md`, §1, linha "Carga determinística"). Por isso
`fixa` importa tanto aqui quanto no piso.

**Exemplo real (Igris): a capacidade de pesquisa web carrega quando a mensagem tem URL.** A fonte do poder
`pesquisa-web` (`packages/powers/src/powers/pesquisa-web/fonte.js`, função `pedeConsultaWeb`) devolve
`carregar: ['pesquisa-web']` quando a mensagem tem URL, domínio, ou menção a consulta na internet;
"link" sozinho, sem URL, não dispara. **Por que existe:** na sessão `c753f79b` o pedido trazia duas URLs
e `pesquisa-web` ficou fora até de candidata (nota local 0,110, corte 0,15); numa varredura de outubro,
"abre https://… e me fala…" teve a capacidade descartada a 0,086 — o ranking não lê URL como pedido de web.
A decisão do dono foi tornar isso determinístico, sem depender da nota (spec do Igris
`docs/superpowers/specs/2026-10-19-indice-de-capacidades-e-gatilho-web-design.md`, §1 e decisão 2).

**Por que mora na fábrica, e não no host.** O ponto de entrada é o estado do kairos antes do primeiro
`prepareTurn`, e esse estado é da fábrica. Promover depois custaria um segundo `discover()`: era o que o
antigo passo das fontes e o gancho `aoDescobrir` faziam, e a spec de refinadores (R10) removeu
(`src/index.js:3682-3691`; §6.1).

**Quando usar.** Quando o host conhece uma regra que não depende do que o ranking acha. O Igris usa para
URL na mensagem; o chat do Dev Mode do Ariadne usa para `anexos` e `relatorio` (`carregarQuando` traduzido
para `fonte`; insight do Ariadne, §2). Isto decide a **carga** da capacidade. Para o que o modelo vê
**dentro** dela, use `fixa` (§4); para o conteúdo de prompt por característica do trabalho, use as chaves
de contribuição ([`ARCHITECTURE.md`](./ARCHITECTURE.md) §3, `contribuicoes[].chaves`).

### 9.1 Carga por chave (0.3.0)

Isto vale para quem declara `catalogoDeChaves` (as chaves do trabalho, §3 de `ARCHITECTURE.md`) e quer que uma
chave carregue capacidades. Sem `cargaPorChave`, nada muda.

**O que é.** Um mapa `chave → [ids de capacidade]` na config do orquestrador. A cada turno, as capacidades das
chaves do turno entram **carregadas**. O mapa usa a identidade das capacidades (o `id`) e **não** cria campo novo
na capacidade: uma capacidade pode ser carregada por mais de uma chave, e uma chave por mais de uma capacidade, e
a lista fica num lugar só, legível de uma vez.

**Como carrega.** Pelo mesmo mecanismo do `carregar` da fonte (§9): os ids entram na união de
`loadedProviders` do estado do kairos, **antes** do primeiro `prepareTurn` (`src/index.js`, junto de
`promocoesDasFontes`). Não custa um segundo `discover()`. Fica pegajosa como o `carregar`: o que já está no
prompt acumulado continua. No turno trivial a chave é calculada e publicada do mesmo jeito (as chaves não
dependem do texto), mas, como o `carregar` das fontes, a capacidade só ganha manual no primeiro turno com
`discover` de verdade — turno trivial não hidrata nada.

**Despejo (0.4.2).** Com o despejo ligado, a capacidade que a chave carrega conta como em uso enquanto a chave a carregar (§13.6):
o despejo não a tira só porque o modelo não chamou nenhuma função dela, e o relógio de `x` começa da última vez em que a chave a
segurou. Sem isso a capacidade saía e a própria chave a recarregava no turno seguinte, reescrevendo o cache.

**Por que existe.** O host sabe pelo trabalho o que é útil: numa tela com relatório o olho e o relatório
importam; num pedido com anexos, os anexos. Nada disso deve depender de a frase do usuário casar com o texto
semântico da capacidade. A chave é determinística; o ranking não é.

**Rastro.** `aoMontar` e o retorno de `executarTurno` trazem `cargaPorChave: { [chave]: [ids] }`, o que cada
chave do turno carregou (só com o campo configurado). É o "carregou pela chave X". O que a chave carregou
**não** entra em `promocoes.fontes` (o rastro do `carregar` das fontes): os dois caminhos usam o mesmo
mecanismo, mas o rastro diz qual deles foi.

**Chaves do turno.** Vêm de `chaves(ctx)`, que é **obrigatória** com `cargaPorChave`. Sem `chaves`, o turno
teria **todas** as chaves do `catalogoDeChaves` (a regra das contribuições por chave) e o mapa inteiro
carregaria em todo turno: a carga por chave viraria piso disfarçado. Por isso a montagem recusa.

**O que a fábrica recusa na montagem (R10, `REGRAS.md`).** Chave fora de `catalogoDeChaves`; id que não é de uma
capacidade declarada; lista vazia ou que não é lista; mapa sem `catalogoDeChaves`; mapa sem `chaves`. Todas as
mensagens vêm juntas num só erro. O porquê: nome errado nunca bateria com o turno, e a capacidade ficaria sem
carregar, sem erro nenhum.

**Exemplo (Ariadne).** `cargaPorChave: { 'tela-mudada': ['olho'], migracao: ['migracao'] }`: um trabalho que
muda tela já tem o olho carregado; um que mexe em cadastro com dados já tem a capacidade de migração.

**Item de conhecimento e o que a chave carrega (0.4.0).** O valor do mapa também aceita `<capacidade>/<item>`
(`cadastro: ['guia-cadastro/form_date_input']`), para apontar a unidade menor de uma capacidade de conhecimento
(§13.4). E o que a chave carrega passa a contar como "no system" **no mesmo turno**, também para capacidade de ação:
antes, com a cauda ligada, a capacidade carregada pela chave ia para `<manuais_do_turno>` (fora do prefixo de
cache) e só entrava no system a partir do turno seguinte. Agora as instruções, o índice e as funções `fixa` dela
sobem direto; função que só a semântica hidratou continua indo para a cauda (palpite). É a **única** mudança de
comportamento da 0.4.0 para quem não usa conhecimento (CHANGELOG, "Mudado"), e só vale com carga por chave **e**
cauda ligadas; sem a cauda não havia diferença.

**Por que mora na fábrica.** O estado do kairos antes do primeiro `prepareTurn` é da fábrica (§9); promover de
fora custaria o segundo `discover()`.

---

## 10. Cauda efêmera, uso e despejo

Isto vale para quem **declara capacidades semânticas** (`piso: false`) e liga `despejo.cauda` e/ou
`despejo.despejo` (os dois desligados por padrão; defaults em `src/despejo/config.js`, tabela em
[`ARCHITECTURE.md`](./ARCHITECTURE.md) §3). Desligado, o turno é byte a byte o de antes (`src/index.js:18-19`).

**O problema.** O system é append-only: capacidade ou manual que entra não sai mais, usado ou não. O Igris
mediu o efeito numa sessão: 9 capacidades viraram 20, o system foi de 169 mil para 386 mil caracteres e
cerca de 161 mil entraram sem nunca ser usadas (spec do Igris
`docs/superpowers/specs/2026-10-29-cauda-efemera-e-despejo-de-capacidades-design.md`, §1).

**O que a fábrica faz.**

- **Cauda efêmera (`despejo.cauda`).** O que a seleção trouxe e o modelo ainda não usou vai para a
  **mensagem do turno** (a cauda), não para o system. O system só recebe o que já estava nele, o piso e o
  promovido (`src/despejo/cauda.js:1-2`, `separarCauda`). A legenda diz ao modelo que as funções da cauda
  podem ser chamadas agora; as que ele usar passam a ficar no contexto fixo e as que não usar saem em breve
  (`LEGENDA_CAUDA_PADRAO`, `src/despejo/cauda.js:6`).
- **Só o que o modelo usou sobe ao system.** Uso = função que o **modelo executou** com sucesso, mais o que
  ele carregou por `load_capability` (`usadasDoTurno`, `src/despejo/costura.js:114-125`). Função recusada não
  conta (`usosDoTurno`, `src/despejo/registro-de-uso.js:8-20`; `CHANGELOG.md` 0.2.1). A execução do Jev não
  conta como uso do modelo; só vira uso se o modelo a **declarar** em `_contribuicoes_usadas` (linha
  `idsDeclaradosNoTurno` em [`ARCHITECTURE.md`](./ARCHITECTURE.md) §3; `src/despejo/comportamento.js:65-88`, `97-101`, `109-114`;
  `CHANGELOG.md` 0.2.4). Habilidade e memória sugeridas valem só no turno e sobem se o modelo as declarar
  (`despejo.comportamento`; `src/despejo/comportamento.js:1-60`). Desde a 0.4.3 o **host** também pode informar o uso, ao fim do
  turno, por `usoInformadoPeloHost` (para o protocolo que não tem `_contribuicoes_usadas`): §13.6.
- **`fixa` e `acompanha` sobem junto.** Com a capacidade no system, as funções `fixa` dela sobem para o
  system, e as `acompanha` de uma função promovida (usada ou carregada) ou fixa sobem com ela. Não é
  transitivo: a acompanhante da acompanhante não sobe. Nunca traz capacidade para o system: a fixa de uma
  capacidade que só está na cauda continua na cauda (`src/despejo/sobe-junto.js:1-11`).
- **Capacidade ociosa sai inteira (`despejo.despejo`).** Capacidade do system sem uso há mais de `x`
  mensagens (padrão 8) vira descartável e sai **em lote**, quando a conta do cache compensa
  (`r × D × H ≥ (w − r) × S`: o ganho de não pagar o texto parado contra o custo de reescrever o prefixo do
  cache) **ou, sem fazer a conta, quando a pausa desde a última chamada ao modelo chega a `pausaMin` minutos (motivo `pausa`; `src/index.js:4658`;
  o cache provavelmente já esfriou) ou não há system anterior (motivo `sem-cache`)** (`src/despejo/conta.js:30-33`;
  `src/despejo/conta.js:1-38`; `src/despejo/registro-de-uso.js:73-92`). **Função não sai sozinha**:
  enquanto a capacidade **de ação** fica, nenhum manual dela é marcado, só a capacidade inteira ociosa
  (`src/despejo/registro-de-uso.js`, `descartaveis`). **O item de conhecimento sai sozinho**, item a item, em capacidade de
  conhecimento que fica (§13.6). `sticky: true` e `sessionBehavior.evictAfterIdleTurns: null`
  impedem o despejo; um número em `evictAfterIdleTurns` troca o `x` daquela capacidade
  (`src/index.js:4619-4626`).
- **Piso nunca sai** (`src/despejo/registro-de-uso.js:77`; `src/index.js:1528-1529`).
- **O que saiu é avisado, e a volta exige convicção.** O aviso `<descartadas>` lista só o que já foi usado e
  manda carregar de volta com `load_capability` (`src/despejo/aviso.js`). Capacidade descartada, ou que
  passou `m` mensagens (padrão 2) na cauda sem uso, só volta à cauda com **sinal forte** da seleção:
  confiança do refinador ≥ 0,4 ou z ≥ 2,5 (`src/despejo/registro-de-uso.js:113-120`;
  `src/despejo/costura.js:24-35`; `src/despejo/config.js:16`). O que o loop do Jev trouxe neste turno nunca é
  despejado nele (`protecaoDoDespejo`, `src/despejo/costura.js:53-73`).
- **Continuação curta.** A cauda do turno anterior vale por mais um turno quando este é continuação dele
  ("posso enviar?" → "sim"): turno trivial, veto de trivial por continuidade do host, ou pista de contexto
  aplicada (`ehContinuacaoCurta`, `src/despejo/costura.js:84-93`).

**Por que mora na fábrica.** O acumulador do prompt, o estado do kairos e a medição do cache são daqui; a
decisão de "o que sai do system" e "o que o cache perde" usa os três ao mesmo tempo
(`src/index.js:4619-4675`). O host entrega só as medidas do cache (`entrada.medidasDoCache`: modelo, chamadas
por mensagem, razão tokens/caractere, última chamada; `src/index.js:4648-4660`).

**O que isto não faz.** Não tira piso, não tira função isolada e não age com os interruptores desligados. Os
números (`x`, `m`…) foram calibrados numa simulação do Igris em 29/10; a spec original dizia 5 e 3
(`src/despejo/config.js:6-7`). Recalibrar para outro host é trabalho do host.

## 11. Índice de capacidades (0.3.0)

Isto vale para quem **declara capacidades semânticas** (`piso: false`) e liga `indiceDeCapacidades`
(desligado por padrão: sem o campo, o prompt é byte a byte o de antes).

**O problema.** Capacidade semântica só entra no turno se o ranking a escolher. Quando o ranking erra, o
modelo não vê a capacidade, não sabe que ela existe e improvisa com outra função parecida. O erro é
silencioso: nada falha, só sai uma resposta pior.

**O que a fábrica faz.** Gera um bloco `<capability_index>` com uma linha por capacidade fora do piso:
`- <id> — <primeira frase da descricao>. Funções: <nome exposto>, <nome exposto>`
(`src/indice-de-capacidades.js`, `renderizarIndiceDeCapacidades`). Os nomes saem de `nomeExposto`, a mesma
regra que o resto da fábrica usa (§5, "Nome exposto"), e respeitam `prefixarTools: false`. As capacidades saem
ordenadas por id, para o texto não mudar de ordem. O cabeçalho do bloco ensina o modelo a carregar o manual
da função pelo nome antes de chamá-la. Ele muda com `cartaoSugerido` (§ opções em `ARCHITECTURE.md` §3):
com `funcoesSugeridas` diz que os cards trazem as funções sugeridas; com `nenhum` não fala de cards.

**Estabilidade na sessão.** O texto é calculado uma vez, na montagem do catálogo, e vai num bloco
`system:stable`, dentro do prefixo do cache. O cabeçalho `completo` **não muda um byte** — qualquer
alteração quebra o cache de quem já o usa. Capacidade que vira piso no meio da sessão (por exemplo,
depois de semear uma habilidade que a exige) continua listada até a próxima montagem: aceitamos a
duplicação, nunca a perda. Custo medido no Igris: cerca de 8 mil caracteres para 33 capacidades. Com poucas
capacidades o custo é pequeno; com muitas, o índice é o preço de a descoberta não depender do ranking.

**Como o host liga.** `indiceDeCapacidades: true`, ou `{ cabecalho, prioridade }`:

- `cabecalho` substitui o texto do formato (o host que quer escrever o dele).
- `prioridade` é a posição no system. O padrão é `prioridadeDasCapacidades - 0.5` (49.5): logo antes do
  bloco de capacidades, para o índice vir antes dos manuais que ele aponta. A prioridade entra na mesma
  validação de empate dos pisos `system:*` que as contribuições do host: se um host tem outra contribuição em
  49.5 e usa `chaves`, a montagem recusa o empate, em vez de estourar no meio da sessão.

**O que isto não faz.** Não carrega capacidade nem manual — só anuncia. Não lista capacidade de piso
(ela já aparece completa em `<capabilities>`). Não decide o que entra no turno: isso continua sendo do
ranking, da carga por chave (§9.1) e do decisor.

**Por que mora na fábrica.** Era do Igris (spec `2026-10-19`) e ficou fora da extração por depender de
coisas do Igris (`ORIGEM.md` D8). Dois hosts querem o mesmo bloco; o texto precisa casar com `nomeExposto`
e com o formato do cartão, que são desta fábrica.


## 12. Corte de função em capacidade já carregada (0.3.0)

Isto vale para quem declara capacidades semânticas (`piso: false`) e liga `corteDeFuncao`. Desligado, o anel
`tool` é o de antes, byte a byte.

**O problema, medido no Igris.** No anel `tool` o Kairos propõe `full` (manual completo no prompt) para toda
função com nota ≥ 0,15, até 3 por capacidade, e o refinador do host nunca rebaixa essa proposta. Numa
sessão real entraram **197 manuais, e 10 foram chamados**. O system é append-only: manual que entra não
sai, então o custo se acumula (spec do Igris `2026-10-24-corte-de-funcao-em-capacidade-carregada-design.md`).
Os dois números de calibração saíram de 4 sessões reais: com cabeça ≥ 0,4 ou destaque z ≥ 2,5 os 10 manuais
úteis ficaram e 157 dos 187 desnecessários saíram.

**O que a fábrica faz.** Embrulha o refinador do anel `tool` (`config.refinadores.tool`, ou a própria
proposta do Kairos quando o host não tem refinador) e aplica o corte DEPOIS dele. O que não passa vira
`candidate`: continua listado no cartão e carregável sob demanda. O embrulho também responde **antes** do prazo
do Kairos: refinador lento, que lança ou que devolve formato inválido não deixa a proposta passar sem corte
(o corte vale então sobre a proposta, só pelo z, sem promoção), e o marcador `fallback:<motivo>` fica no
registro (`src/corte-de-funcao.js`, `embrulharRefinadorDeTool`).

**Regra 1: capacidade já carregada (`corteDeFuncao.carregada`).** Capacidade que já estava no prompt no
início do turno só ganha manual **novo** de função com sinal forte:

| Sinal | Padrão | O que é |
|---|---|---|
| `cabeca` | 0,4 | nota da cabeça local (`explain[ref].notaCabeca`) do refinador do host |
| `z` | 2,5 | destaque da nota `final` do Kairos dentro da capacidade, em desvios-padrão |
| `minFuncoes` | 4 | abaixo disso o z não conta (poucas funções não dão média) |
| `maxPromovidas` | 3 | teto de `candidate → full` por capacidade e por turno, pela nota da cabeça |
| `excluir` | `[]` | ids de capacidade fora da regra |

Passa intacto: a **1ª carga** da capacidade, função `pinned`, função que já tem manual (`hasManual`) e as
capacidades de `excluir`. Promoção (`candidate → full`) só quando o refinador deu nota da cabeça a alguém; sem
nenhuma nota (fallback, ou nenhum refinador) vale só o z e **não promove**.

**A base é o FIM do turno anterior.** "Já carregada" é o `loadedProviders` do estado que o host devolveu
no fim do turno anterior (`estadoAnterior.kairos.loadedProviders`), mais as capacidades `piso: true`
(`carregadasNoInicioDoTurno`). Nunca o estado que o Kairos recebe no turno, porque este já traz as
capacidades promovidas neste turno pelas fontes (§9), pela carga por chave (§9.1) e pelo I3a: uma capacidade
que só está carregada por causa delas é 1ª carga, e cortá-la deixaria o `carregar` sem efeito
(Igris, revisão do conjunto; `src/index.js`, `corteDoTurno`). O piso entra na base porque o turno trivial
não roda o discover e deixa o `loadedProviders` vazio: sem o piso, a mensagem seguinte tratava a capacidade
fixa como 1ª carga e os manuais dela entravam com nota da cabeça perto de zero (sessão `5a5eda4e` do Igris).

**Regra 2: funções semânticas de capacidade do piso (`corteDeFuncao.semanticasDoPiso`).** Para a capacidade
que tem uma parte no piso e outra por relevância (no Igris, a `memoria`: 5 funções fixas e 11 semânticas). O
host diz quais funções são as semânticas: `{ memoria: ['mem_listar', …] }`. Elas só ficam `full` com
`notaBase` ≥ 0,45 (sem nota do refinador, `final` do Kairos ≥ 0,6), e a promoção `candidate → full` acontece
com nota do refinador acima do corte, até 3 por capacidade. A forma de objeto `{ funcoes, campo, corte,
corteKairos }` troca os números: **0,45 e 0,6 foram calibrados com o embedder do Igris** (nas intenções
positivas a nota ficou em 0,329–0,823, nas negativas até 0,438; as zonas se sobrepõem e 0,45 prefere não
carregar à toa). Outro embedder exige medir de novo. A fábrica não conhece nome de capacidade (o Igris
guardava a lista no código dele). Quem usa as duas regras costuma pôr a capacidade das semânticas do piso em
`carregada.excluir`, para as duas não decidirem a mesma função.

**Configuração.** Objeto, não variável de ambiente (a fábrica não lê `process.env`). `ativo: false`, no topo
ou em `carregada`, só REGISTRA as decisões, sem rebaixar nem promover: é como o host mede antes de ligar.
Valor inválido (cabeça fora de 0..1, z ≤ 0, lista que não é lista) **recusa a montagem** com o caminho do
campo — o Igris avisava e ficava no padrão porque lia variável de ambiente. Também recusa (R11, `REGRAS.md`): o
campo vazio (sem `carregada` nem `semanticasDoPiso`), e capacidade (em `semanticasDoPiso` ou `carregada.excluir`)
ou função (em `semanticasDoPiso.<id>.funcoes`) que não existem em `config.capacidades`. Nome errado nunca
casaria com ref nenhum e o corte ficaria desligado sem erro. **Corte `0` explícito é aceito**, como no Igris:
é uma escolha de calibração (deixa tudo passar), e o que a recusa evita é o valor inválido (`''`, `null`,
texto) virar `0` por coerção.

**O que sai no rastro.** O retorno de `executarTurno` e o `aoMontar` trazem `corteDeFuncao`, a lista das decisões
do turno. Cada uma: `regra` (`carregada` ou `semanticas-do-piso`), `chamada` (o anel `tool` pode ser
refinado mais de uma vez no turno: discover e loop), `ref`, `eraFull`, `passa`, as notas, `ativo` e `promovida`.
Quando o refinador do host falhou, uma linha `{ chamada, refinador: 'fallback:timeout|erro|invalido' }`. O motivo
também fica no `explain` da função: `(corte-carregada)`, `(corte-carregada:promovida)`,
`(corte-semanticas-do-piso)`.

**O que isto não faz.** Não tira manual que já está no prompt (quem garante "carregou, fica" é o acumulado
do prompt-builder, que só tira manual de função que perdeu a permissão). Não mexe em piso. Não substitui o
refinador do host: o corte vale depois dele. Não entra nos anéis `provider`, `skill`, `source` e `conversation`.

**Por que mora na fábrica.** Era do Igris, acoplado a nomes dele (`memoria`, variáveis `IGRIS_CORTE_*`). A
parte que decide, o refinador embrulhado, a base do fim do turno anterior e o registro por chamada dependem
do estado do kairos e do `prepareTurn`, que são da fábrica; o que muda de host para host (as listas e os
números) é parâmetro.


## 13. Capacidade de conhecimento (0.4.0)

Isto vale para quem tem **texto de regra ou de manual que o modelo precisa ler, mas não executar**: padrões de
tela, formato de relatório, documentação de componente. Sem `tipo: 'conhecimento'` e sem `itens`, nada muda: o
prompt e os retornos são os de antes, byte a byte (`test/compat-sem-conhecimento.test.js` compara, com valores gravados
na 0.3.0, o system, as mensagens, as requisições, os retornos, os erros, os eventos e o estado, nos três protocolos). As únicas exceções são a carga por chave com a cauda ligada, onde o que a chave carrega passa a ir direto ao system (§9.1, §13.4), e, desde a 0.4.2, a carga por chave ou por fato com o despejo ligado, onde a capacidade de ação carregada passa a contar como em uso (§13.6).

**O problema.** Uma regra que não serve a TODO trabalho já entra por chave, pela semântica ou a pedido. Mas
só a *capacidade inteira* sabia entrar assim, e só se tivesse função. O host que queria "carregar a regra do
gráfico só quando o trabalho tem gráfico" montava o seu mecanismo ao lado da fábrica: o texto escapava da
conta de cache, do despejo e da cauda (no chat do Ariadne, o que a chave carregou foi para a cauda da
mensagem, fora do prefixo cacheável, e o prompt cresceu em vez de encolher). E a chave trazia o *grupo
inteiro*: 40 mil caracteres de documentação de 26 componentes para um pedido que usa 5.

**O que é.** Um terceiro tipo de capacidade, ao lado da de ação:

| | Capacidade de ação | Capacidade de conhecimento |
|---|---|---|
| Unidade menor | função (tem execução) | **item** (só texto) |
| O que carrega junto | `instrucoes` | **texto-base** (o mesmo campo: `instrucoes`) |
| "Sempre com a capacidade" | `fixa` (herda o piso) | `fixo` (**padrão `false`**, também em capacidade de piso) |
| O modelo executa | sim | **nunca**: tentar devolve `item_de_conhecimento` |

```js
{
  id: 'guia-cadastro',
  tipo: 'conhecimento',
  descricao: 'Padrões de tela de cadastro.',
  semanticText: '…',                       // como em qualquer capacidade semântica
  instrucoes: 'os padrões do grupo…',      // texto-base: entra sempre que a capacidade carrega
  itens: [
    { id: 'form_date_input', titulo: 'FormDateInput',
      resumo: 'campo de data, civil ou instante',     // UMA linha: é a linha do índice
      texto: '…documentação completa…',                // ou () => string | Promise<string>
      semanticText: '…', exemplos: ['…'], fixo: false, requires: [] },
  ],
}
```

Campos do item (`ItemDeConhecimento`, JSDoc em `capacidades.js`): `id`, `titulo` (padrão: o `id`), `resumo`,
`texto`, `semanticText`, `exemplos`, `fixo`, `requires`. Forma e recusas R12, R13 e R17 em `REGRAS.md` (R17: o id de
uma capacidade de conhecimento não pode ser igual ao nome exposto de uma função, que é o que `prefixarTools: false`
produz; o id é tratado antes do Kairos e sequestraria o pedido).

**Como funciona por baixo.** O item é registrado no Kairos **como uma função sem execução** (`itemParaTool` em
`src/conhecimento/declaracao.js`): o `contract` é o texto do item (sem a seção de argumentos — item não tem
parâmetros), `effect: 'read'`, `pinned` só com `fixo: true`, e o `handler` só recusa. Assim o item ganha, sem
mecanismo novo, nota própria no anel de funções, hidratação, `load_capability`, `search_capabilities` e o
estado de sessão. O Kairos não muda. A fábrica só trata o que difere: validação, o que `toolsExpostas` pula
(item nunca é executável em protocolo nenhum), bloco próprio no system, índice, carga por chave e por fato,
teto por tamanho e despejo por item (as partes seguintes desta seção).

**Capacidade de conhecimento sem item** (só texto-base) registra um provedor com `tools: []`. O Kairos aceita
e emite as instruções quando ela carrega (medido em `test/conhecimento-sonda-kairos.test.js`). Quem recusava
era a fábrica; a recusa de "sem tools" vale só para a capacidade de ação.

**Por que `fixo` não herda o piso.** A função herda o piso porque o mínimo de uma capacidade quase
sempre é necessário junto. Item não: se herdasse, "piso" voltaria a significar "tudo sempre" e a capacidade de
conhecimento de piso carregaria todos os itens em todo turno, que é exatamente o problema. Quem quer um item
sempre presente marca `fixo: true`, uma decisão por item (e, no Ariadne, uma conta medida: o item é fixo quando
deixá-lo parado custa menos do que o turno a mais de pedi-lo).

**Por que mora na fábrica.** A mecânica de carregar, pedir, indexar e despejar um trecho de texto é a mesma
que a fábrica já faz para função, e depende do estado do Kairos, do acumulador do prompt e da conta de cache,
que são daqui. O host só entrega o conteúdo (o que é cada item e quando vale).

### 13.1 Como o modelo pede conhecimento

O modelo usa o `load_capability` de sempre, de dois jeitos:

- **Um item, pelo nome** (`guia-cadastro__form_date_input`, a key, ou a ref interna): o retorno é o texto do
  item, com o cabeçalho no nome exposto. Carregar um item carrega a capacidade dele: o texto-base vem junto
  **uma vez** (é o mesmo mecanismo das instruções das capacidades de ação) e também os **itens fixos** da
  capacidade que ainda não estão ao alcance do modelo, antes do item pedido (ordem: texto-base, fixos, item). Um
  fixo já está ao alcance quando o system o tem (capacidade de piso, ou carregada em turno anterior), quando o
  `load_capability` já o trouxe neste turno ou quando o pedido foi pelo id; nesses casos não se repete. A linha
  "Para executar: call_capability…" do Kairos sai, porque item não se executa; se na mesma chamada vier uma
  função, a linha fica (vale para a função).
- **Um item que não existe** (`guia-cadastro__nao_existe`, a forma interna `guia-cadastro/tool/nao_existe`): se o
  prefixo é o de uma capacidade de conhecimento, o retorno diz que o item não existe e lista os itens dela
  (`- <nome exposto> — <título>: <resumo>`, só os que o host permite), para o modelo corrigir o nome. Ref que não tem
  prefixo de capacidade de conhecimento segue como antes (o Kairos a rejeita sem texto).
- **A capacidade, pelo id** (`guia-cadastro`): o Kairos não conhece id de capacidade (`load_capability` recebe
  ref de função), então a fábrica monta o retorno: `## Conhecimento <id>`, o texto-base, os itens fixos com o
  texto completo e a lista dos outros (`- <nome exposto> — <título>: <resumo>`). É o jeito de "abrir" o guia sem
  saber os nomes dos itens.

**O que o pedido faz no turno seguinte.** Pedir o item carrega o item e a capacidade dele (o texto-base e os itens fixos vêm junto) e o estado de
sessão os guarda, como uma função pedida. Pedir o id carrega a capacidade e **os itens fixos**; a capacidade sem
item fixo não tem nenhuma função para a política de sessão guardar, então a fábrica a promove no fecho do turno
(`comProvidersNoTurno`), o mesmo caminho da capacidade pedida pelo id sem função fixa.

**Executar um item** devolve `{ erro: 'item_de_conhecimento', mensagem }` e a mensagem depende de o texto já estar
ao alcance do modelo (a mesma conta do guarda de manual das funções): com o texto no system, pedido neste turno ou
entregue no retorno de um carregamento, "é texto para ler, não uma função; o texto já está no retorno do
carregamento ou no bloco de conhecimento"; **sem** ele (o item nunca foi carregado, só estava no índice), a
mensagem manda carregar com `load_capability`, e a tentativa não conta como uso (entra em `recusadas`, como a função
sem manual). Os três protocolos dizem o mesmo: por `call_capability` (nativo, o handler do item no Kairos recebe a
recusa pelo contexto da chamada) e pelo nome direto (envelope e fence, onde a fábrica registra uma recusa por item).
Item não é anunciado em protocolo nenhum.

**O item chamado passa pelo gancho do host.** Como o item é registrado no registry do turno sob o nome exposto, a
tentativa de executá-lo passa por `decorarTool` e por `aoChamada` do host como qualquer chamada de ferramenta (o
rastro, o orçamento e os comportamentos do host a veem, e o retorno é a recusa). O host que contabiliza chamadas
de função por esses ganchos vai ver essas tentativas como chamadas que devolveram `item_de_conhecimento`; o que as
distingue é o campo `erro` do retorno.

**`search_capabilities` e o item.** O Kairos devolve o hit do item como o de qualquer função (nome, descrição = título
e resumo), e a fábrica não tem como marcá-lo como "texto, não função" sem mudar o Kairos, que não muda nesta frente.
A orientação fica no que o modelo já lê: o índice de conhecimento, o cabeçalho dele e a recusa acima. Se a mistura
se mostrar um problema real, a saída é uma marca do Kairos no hit do item, não uma regra da fábrica.

**Permissão (`requires` e `can`).** O `requires` vale na capacidade e no item, e os dois são conferidos por
`config.can(requires, ctx)` com o contexto do turno (o mesmo gate das funções). Pedir o **id** de uma capacidade que
o host nega devolve só "não está disponível" (sem texto-base, sem item, sem a lista); numa capacidade liberada, o
item que o host nega sai do texto dos fixos e da lista dos pedíveis. Pedir o **item** de capacidade ou de item
negado devolve a mesma frase. O fecho do turno também não promove o que o host nega: nada negado vai para o
`<knowledge>` do system, nem na volta do mesmo turno nem no turno seguinte. **O turno seguinte também vale quando o
`can` muda entre os turnos** (ou quando o estado chega semeado): a retomada das refs guardadas em
`estado.kairos.hydratedTools` descarta a ref de conhecimento que o `can` nega **agora** antes de ler o contrato do
registro (R-1, revisão 2), nos três protocolos, com e sem despejo. Só conhecimento é filtrado: a ref de função de ação
segue como antes, e uma capacidade de conhecimento negada que venha em `loadedProviders` do estado não leva texto
nenhum ao bloco de piso. A frase é a mesma para "negado" e para
"não existe para você"; o índice de conhecimento (§13.3) lista o nome e o resumo do item de qualquer forma, como o
índice de capacidades lista a capacidade que o host nega, e `search_capabilities` mostra o nome e o resumo de item
de capacidade negada; o **texto** do item nunca sai.

**O id de conhecimento vence o alias cru de função.** No `load_capability`, o pedido que é o id de uma capacidade de
conhecimento é tratado pela fábrica antes do Kairos. Se uma função de ação tem um alias cru (o nome sem prefixo, ver
`sinonimosCrus`) igual a esse id, o pedido vai para a capacidade de conhecimento, não para a função: a R17 só confere
o id contra o nome **exposto** das funções e dos itens, não contra o alias cru. Quem quer a função pede pelo nome exposto.

**A posição e a classe de cada bloco no prompt são do host.** `config.conhecimento` aceita `prioridadeDoIndice`,
`prioridadeDoPiso` e `prioridade` (guias carregados), em relação à posição do bloco de capacidades de ação
(`prioridadeDasCapacidades`, padrão 50): índice 49,6, guias de piso 50,25, guias carregados 50,5. E aceita a **classe**
de cada um, `classeDoIndice`, `classeDoPiso` e `classe` (guias carregados), cada uma `'estavel'` ou `'volatil'`.
Estável é o que fica dentro do prefixo cacheável; volátil é o que o corte do system (`separarSystemVolatil`) deixa
depois dele. Os padrões seguem a regra "o mais estável vem antes": índice e guias de piso estáveis, guias carregados
voláteis. Posição e classe são escolhas separadas, e o host paga o custo de cache da combinação que escolher (quem
marca o guia carregado como estável reescreve o prefixo a cada item novo; quem põe um bloco volátil antes das
capacidades de ação move o corte para cima delas). A fábrica só confere que o valor é um dos dois. **Aviso de montagem
(S-1):** bloco declarado `'estavel'` cuja prioridade o põe **depois** de um bloco `'volatil'` do conhecimento fica depois
do corte e vira volátil de fato; a fábrica não recusa (a combinação é escolha do host), mas avisa uma vez na criação do
orquestrador, por `console.warn` (`[orquestrador] conhecimento: o bloco … declarado 'estavel', fica depois de … e por
isso é volátil de fato`), nomeando os dois blocos. Só olha os três blocos do conhecimento (índice, guias de piso, guias
carregados), na função pura `avisosDeClasseDoConhecimento` (`src/conhecimento/config.js`). `cargaPorFato` carrega
o que o host chamar de fato (§13.4). `tetoSemantico` (padrão 8000 caracteres) limita o que a semântica traz (§13.5).
Valor inválido ou empate de prioridade: R15 (`REGRAS.md`).

### 13.2 Onde o conhecimento aparece no prompt

A capacidade de conhecimento **não** entra em `<capabilities>`: tem bloco próprio, em `<knowledge>`
(`nomes.conhecimento`), e cada item com texto carregado é um `<item name="<capacidade>__<item>">`
(`nomes.itemDeConhecimento`). O bloco só mostra o que tem texto: o texto-base e os itens carregados. A linha dos
itens que **não** estão carregados mora no índice de conhecimento (estável, uma linha por item), nunca aqui.

```
<capabilities> …capacidades de ação… </capabilities>            prioridade P        (50)
<knowledge> …texto-base e fixos dos guias de PISO… </knowledge> prioridade P + 0.25  estável (classeDoPiso)
<knowledge> …guias carregados… </knowledge>                     prioridade P + 0.5   VOLÁTIL (classe)
```

- **Por que o guia carregado é volátil.** O conhecimento carregado varia com o trabalho. Se ficasse antes do
  corte estável, cada combinação de itens reescreveria o prefixo inteiro. Com `separarSystemVolatil`, o corte
  estável cai antes dele: o prefixo comum aos jobs do mesmo papel (base, pisos, capacidades de ação) continua
  igual seja qual for a combinação de guias.
- **Por que o guia de piso é estável.** Capacidade de piso carrega sempre; o texto-base e os itens fixos dela não
  variam dentro da sessão. **Só isso fica na seção estável:** o item **não fixo** de uma capacidade de piso, quando o
  modelo o pede ou a chave o traz, vai para a seção dos carregados (volátil), num `<capability name="…">` que só tem
  itens (o texto-base não se repete). Sem essa separação, o item pedido no meio do trabalho entraria no prefixo
  cacheável e o reescreveria. Cada item é fixo ou não por si (`fixo`), e a fábrica passa essa lista ao construtor.
- **Dentro da seção a ordem é estável e é a declarada:** capacidades por `prioridade`; em cada uma, o texto-base e
  depois os itens na ordem em que a capacidade os declarou, nunca na ordem em que chegaram ao prompt (a ordem de
  chegada mudaria o texto, e o prefixo, conforme a conversa). Quem declara põe os fixos primeiro.
- **O lugar e a classe são do host.** `config.conhecimento.prioridade`/`.prioridadeDoPiso` mudam a posição das duas
  seções e `.classe`/`.classeDoPiso` mudam a classe (a fábrica só traz o padrão acima). Quem põe um guia carregado
  antes das capacidades de ação faz o corte estável cair antes delas, e o custo de cache disso está no `corte`.
- **Só o layout `agrupado`.** Com `layoutDasCapacidades` `diario` ou `lista-fixa`, **capacidade de conhecimento é
  recusada**: `criarOrquestrador` lança na criação (`conhecimento só é suportado no layout 'agrupado'`), em vez de
  deixar o texto sumir do prompt sem erro. Esses dois layouts não têm onde pôr o bloco de conhecimento, e a fábrica
  ainda não os trata. **O Igris usa `lista-fixa`** (`packages/executor/src/orchestration/fabrica/perfil.js`), então
  ele não pode declarar capacidade de conhecimento enquanto a fábrica não tratar esse layout (ou ele não passar a
  `agrupado`, o que muda o prompt inteiro dele). Capacidade só de ação segue aceita nos três layouts.
- **O texto de um item é o que o host entregou**, sem moldura. As tags são configuráveis (`nomes`), e o texto
  constante da fábrica (legendas, cabeçalho do índice) continua o dela.

### 13.3 O índice de conhecimento

Quem tem capacidade de conhecimento ganha, **sem ligar nada**, um bloco `<knowledge_index>` no system estável: uma
linha por capacidade de conhecimento fora do piso e, embaixo, uma por item **não fixo** de qualquer capacidade de
conhecimento (de piso ou não):

```
<knowledge_index>
Conhecimento disponível que não está carregado — uma linha por item. As capacidades de conhecimento
carregadas aparecem em <knowledge>. Se o trabalho precisa de um item desta lista, peça o texto com
`load_capability` (nome exato, como aqui) antes de usar o que ele descreve. O id da capacidade também
pode ser pedido: traz os padrões dela.

- guia-cadastro — Padrões de tela de cadastro.
  - guia-cadastro__form_date_input — FormDateInput: campo de data, civil ou instante
  - guia-cadastro__pesquisa_de_registros — PesquisaDeRegistros: lupa com busca e criar dentro
</knowledge_index>
```

**Por que existe.** Item não fixo só entra no prompt se a chave, o fato, a semântica ou o pedido do modelo o
trouxerem. Sem uma lista o modelo não tem como pedir o que não sabe que existe: é a rede de segurança contra o
"não sei que não sei", o mesmo papel do índice de capacidades (§11) para as de ação. Ele não repete no bloco de
conhecimento carregado: o bloco mostra só o que tem texto, e a linha de quem não tem mora aqui.

- **Estável.** O texto é calculado uma vez, na montagem do catálogo, e vai num bloco `system:stable` dentro do
  prefixo do cache. O cabeçalho **não muda um byte** depois da 0.4.0; o host que quer outro texto passa
  `conhecimento.cabecalhoDoIndice`.
- **Escopo.** Só conhecimento. O índice de capacidades (§11) continua só de ação, e a R9 só olha ação: ligar
  `indiceDeCapacidades` sem capacidade de ação fora do piso segue recusado, mesmo com conhecimento. Os dois
  índices convivem (49,5 e 49,6 com os padrões), cada um com o seu escopo.
- **Capacidade de piso** só aparece quando tem item listável (a linha dela serve para agrupar os itens); a de
  fora do piso aparece sempre, mesmo com todos os itens fixos, porque o id dela se pede e traz o texto-base e os
  fixos.
- **A posição e a classe são do host:** `conhecimento.prioridadeDoIndice` (padrão `prioridadeDasCapacidades - 0.4`)
  e `conhecimento.classeDoIndice` (padrão `'estavel'`; `'volatil'` faz o corte do system cair antes do índice).
  Entra na mesma validação de empate das demais contribuições estáveis (R15).
- **O índice lista o que o host nega, de propósito.** Como o índice de capacidades (§11), ele é calculado uma vez, na
  montagem, sem olhar o `can` do turno (que é por pedido e muda a cada ator): item e capacidade com `requires` aparecem
  nele com o nome e o resumo, para qualquer ator. O **texto** nunca sai sem o `can` (§13.1): o `load_capability` devolve
  "não está disponível" para o que o host nega. **O que o índice mostra da capacidade negada:** o nome, a linha dela
  com a **primeira frase da `descricao`** da capacidade, e, para cada item, o nome e o resumo. Se a descrição, o nome ou
  o resumo também precisarem ficar escondidos de quem não pode, o host monta o catálogo por ator (uma fábrica por perfil
  de permissão) em vez de depender do `can`, e não põe nada sensível na `descricao` nem no `resumo`.
- **Sem item listável e sem capacidade fora do piso, o bloco não existe.**

### 13.4 Carga por chave e por fato: o que o host determina entra no system

Um item não fixo só entra no prompt se algo o trouxer. Há cinco entradas, e quatro delas são do host ou do modelo, não
do ranking:

| Entrada | Quem decide | Onde o texto aparece |
|---|---|---|
| **Fixo** | o host, por item (`fixo: true`) | no system, sempre que a capacidade carrega |
| **Chave** | o host, por mapa (`cargaPorChave`) | no system, **no mesmo turno** |
| **Fato** | o host, por função (`cargaPorFato(ctx)`) | no system, **no mesmo turno** |
| **Pedido** | o modelo, pelo nome (`load_capability`) | no retorno agora; no system a partir do turno seguinte |
| **Semântica** | a nota do item no ranking | com cauda: na cauda; sem cauda: no system |

**Chave.** O valor do mapa `cargaPorChave` aceita `<capacidade>` (a capacidade inteira) e `<capacidade>/<item>` (um item).
Carregar um item carrega a capacidade dele: o texto-base e os itens fixos entram junto. É a R14 (`REGRAS.md`) que confere,
na montagem, que o item existe e que a capacidade apontada é de conhecimento.

**Fato.** `config.cargaPorFato(ctx)` devolve, a cada turno, uma lista de referências no mesmo formato. O que é "fato" é do
host: no Ariadne, o componente que o código do trabalho importa ou que o Plano cita. Diferente da chave, o fato nasce a
cada turno (pode vir de um banco de dados ou de um arquivo), então **não se confere na montagem**: função que lança,
resultado que não é lista e referência que não existe vão para `renderErrors` (`ref: 'cargaPorFato'`) e o turno segue sem
aquele item, a mesma garantia de `config.chaves`. As referências boas do mesmo turno carregam.

**Por que a chave e o fato valem como "no system" no próprio turno (K11).** São fato, não palpite. Com a cauda ligada, a
separação do que vai ao system e do que vai à mensagem do turno (`separarCauda`) só considerava "no system" o que estava
carregado no FIM do turno anterior; o que a chave acabara de promover caía na cauda, fora do prefixo de cache, e o prompt
do chat do Ariadne cresceu em vez de encolher. Agora a chave e o fato somam as capacidades e os itens que trazem ao que
`separarCauda` já tinha como carregado e hidratado, e o item fixo da capacidade sobe junto (`sobe-junto.js`). A semântica
continua sendo palpite e continua na cauda.

**O que NÃO muda quando a chave sai.** A chave do turno seguinte pode não ser a mesma. O item já carregado fica no system
(o acumulador nunca remove sozinho) até o despejo o tirar. Quem tira é o despejo (por uso), nunca a chave.

**O item determinado não disputa o orçamento da semântica.** O contrato dele chega ao turno pelo estado de sessão
(`contratosDeCarregadas`), e não pelo ranking: não conta no `limiteDeTools` e não pode ser cortado por nota.

**Permissão.** `requires` do item e da capacidade é conferido por `config.can` também aqui: o item ou a capacidade que o
host nega não é promovido, não entra no system, não aparece em `cargaPorChave`/`cargaPorFato` no rastro (o rastro conta
só o que carregou) e o fixo negado não sobe junto. **Vale também para capacidade de ação:** o `requires` da capacidade
barra a carga por chave e por fato, e o `requires` da capacidade ou da função barra o "sobe junto" (do turno e do estado de
sessão) e o contrato que o estado traz de um turno anterior. Antes a carga por chave de uma capacidade de ação ignorava o
`can`, e o manual da função fixa que o host nega chegava ao system com a cauda ligada.

**Rastro.** `aoMontar` e o retorno de `executarTurno` trazem `cargaPorChave: { chave: [referências] }` (só com o campo) e,
com `cargaPorFato`, `cargaPorFato: [referências]`. As referências são as que o host escreveu.

**Por que mora na fábrica.** Promover no estado do Kairos antes do primeiro `prepareTurn`, separar system de cauda e somar
o item determinado ao contrato do turno são desta fábrica; o host só diz o que é fato.

### 13.5 Tetos por tipo, cauda e cartão: o que a semântica traz tem limite

O item que a **semântica** traz (a nota dele no ranking) é palpite, e item custa um texto de milhares de caracteres. O
Kairos tem **um** orçamento (`limits.tools`, padrão 6) para função e item juntos, e corta pela nota: um item de nota
alta tomaria a vaga de uma função de nota baixa (medido em `test/conhecimento-sonda-kairos.test.js`). Por isso a
fábrica separa os dois tipos, cada um com o seu teto (`src/conhecimento/tetos.js`, `aplicarTetosPorTipo`):

| Tipo | Teto | Padrão | De quem |
|---|---|---|---|
| Função (não fixa) | contagem: `limiteDeTools` | 6 | o host, como sempre |
| Item (não fixo, não determinado) | tamanho: `conhecimento.tetoSemantico`, em caracteres | 8000 | o host |

**Como funciona.** Com capacidade de conhecimento no catálogo, a fábrica pede ao Kairos `limiteDeTools` mais o número de
itens não fixos (o Kairos corta o menos possível) e, depois do `discover`, reaplica cada teto sobre o que hidratou:
funções na ordem do Kairos (a da nota) até `limiteDeTools`; itens na mesma ordem enquanto a soma dos tamanhos couber em
`tetoSemantico`. **O primeiro item que estoura o teto corta ele e todos os de nota menor**: um item grande de nota alta
não abre vaga para um pequeno de nota baixa (a ordem é a da relevância). `tetoSemantico: 0` não deixa nenhum item
entrar pela semântica. Sem capacidade de conhecimento o valor que o Kairos recebe é o de sempre.

**Fixo e determinado não contam e nunca são cortados.** O item fixo (`fixo: true`) e o determinado (o que a chave, o
fato ou um pedido anterior do modelo trouxe, ou que já está no system) ficam fora dos dois tetos. É por isso que o teto
é "da semântica": limita o palpite, não o que o host decidiu.

**A fábrica nunca reordena pela nota.** Ela corta **na ordem em que o Kairos entregou** `tools.hydrate`, nunca por
`scores.final`. Por quê: sem refinador de `tool` o Kairos não estampa nota no `explain` (contrato dele) e entrega por
provider; com refinador, a ordem que vale é a do refinador, e reordenar pela nota a desfaria. Duas consequências:

- **Refinador de `tool` neutro.** Havendo item de conhecimento não fixo e o host **sem** refinador de `tool` (nem
  `corteDeFuncao`, que já embrulha um), a fábrica registra no Kairos um refinador que devolve a proposta dele sem mudar
  nada (`refinadorNeutroDeTool`). Isso faz o Kairos seguir o ramo com refinador: `tools.hydrate` sai na ordem da nota e o
  `explain` traz `scores`. Depois do corte a fábrica devolve a lista na ordem que o Kairos daria sem refinador, então o
  conjunto **e a ordem** das funções hidratadas são os do mesmo host sem conhecimento. O neutro não aparece no `refino`
  (que é o do refinador do host). **Custo:** o Kairos passa a pontuar também as funções das capacidades candidatas (até
  8) a cada turno.
- **Refinador do host.** Ele vê das funções o mesmo que veria sem conhecimento: a lista chega com as funções **primeiro**, na
  ordem do anel e com as posições contadas como se o item não existisse; as `limiteDeTools` de maior nota como propostas e
  as demais como candidatas; `caps` sem a parte que o item acrescentou ao anel. O item vem **depois**, com as posições
  seguintes. O orçamento ampliado é só da fábrica. O resultado: o mesmo host escolhe as mesmas funções com e sem
  conhecimento no catálogo, para o refinador que escolhe por ref (inclusive um que inverte a lista), o que promove
  candidata, o que decide pela **posição** ("só os dois primeiros") e o `refinadorDeFuncoes` do Jev (`maxFull` e `enviar`
  contam só funções; o item tem o teto por tamanho). Travado por `test/conhecimento-funcoes-iguais.test.js` (3 protocolos,
  L de 1 a 6, oito refinadores). O `explain` e o `refino` também são os de um catálogo sem conhecimento: o que a fábrica
  rebaixa no orçamento de funções não aparece como mudança do refinador (`proposedTier: 'candidate'` nessas funções).
- **O que o neutro ainda deixa à mostra** (sem refinador do host): o `refiner.*` do neutro **não** entra em `eventosDoKairos`
  (`aoMontar` e retorno). O `explain` do anel `tool` ganha `scores`, `tier`, `proposedTier` e entradas das candidatas, e o caso
  de treino (`aoRegistrarCaso`) herda essas notas: é informação a mais, não mudança de escolha, e o cartão sugerido lê o mesmo
  `explain` (filtrar o desfaria). O `can` do host também é chamado mais vezes nesse caminho (o Kairos pontua mais funções).

Itens com mais de uma capacidade de conhecimento seguem a mesma ordem: o teto de tamanho mantém o de maior nota, e não o
da capacidade declarada primeiro. Empate de nota segue a ordem do Kairos.

**Tamanho.** É o `texto` do item quando é string; quando é função (resolvida só ao ler), o tamanho do contrato que o
turno hidratou.

**O que acontece com o cortado.** Sai do que o turno carrega: o contrato some do prompt e o estado de sessão não o marca
como hidratado. Continua no índice de conhecimento (§13.3); o cartão não o sugere (item hidratado é de capacidade já
carregada, e o cartão é só de capacidade candidata). O `explain` do turno ganha `reason: 'orçamento'` na função cortada
(o mesmo motivo que o Kairos estampa) e `reason: 'teto semântico'` no item cortado por tamanho. `aoMontar` traz `conhecimento: { itensCortados, funcoesCortadas }` (só com capacidade de conhecimento) para o
host medir.

**A cauda.** Com a cauda ligada, o item trazido pela semântica vai para `<manuais_do_turno>` (palpite), dentro do teto.
Ele sai em `<item name="…">` (a tag é `nomes.itemDeConhecimento`) e, havendo item na cauda, a legenda diz que item é texto
para ler e não se executa (`LEGENDA_CAUDA_COM_ITENS`); sem item a legenda é a de sempre, byte a byte.

**O cartão.** O cartão de capacidade de conhecimento candidata **nunca** lista todos os itens (a lista é do índice de
conhecimento, que é estável): mostra `Itens sugeridos: <nomes>` (até 5, os que o anel `tool` marcou, pela nota) ou, sem
nenhum, `Capacidade sugerida; itens no índice de conhecimento.` Item que o host nega não é sugerido. Com
`cartaoSugerido: 'funcoesSugeridas'` e conhecimento no catálogo, a legenda dos candidatos fala também de itens (carregar
função antes de chamar; pedir item pelo nome e ler); sem conhecimento a legenda é a de antes.

**Por que mora na fábrica.** O orçamento do Kairos, o estado de sessão e o cartão do turno são desta fábrica; o host só
escolhe os dois números.

### 13.6 Uso e despejo por item

**O que é.** Com `despejo.despejo` ligado, o **item** de conhecimento no system que não foi usado há mais de `x` mensagens
sai sozinho, no mesmo lote e pela mesma conta de cache da capacidade ociosa (§10). A capacidade fica com o texto-base e os
itens fixos. A linha do item continua no índice de conhecimento (§13.3), então ele pode ser pedido de novo.

**Por que o item sai sozinho e a função não.** A função de uma capacidade de ação é curta (um manual de poucas linhas) e a
capacidade a usa como um todo: tirar uma função e deixar as outras faria o modelo chamar o que não tem manual (R4 do
despejo). O item é um texto de milhares de caracteres, independente dos outros, e deixá-lo parado é o custo que a
capacidade de conhecimento existe para evitar.

**O que conta como uso de um item** (K15):

- o modelo o **pediu** pelo nome (`load_capability`);
- a **chave** ou o **fato** do host o trouxe neste turno (`cargaPorChave`, `cargaPorFato`): o que o host determina não
  envelhece enquanto ele o determinar; quando a chave sai, o relógio de `x` começa da última vez em que ela o segurou;
- o modelo o **declarou** em `_contribuicoes_usadas` pelo nome exposto (só com `despejo.comportamento` e como na
  habilidade: vale se o item estava ao alcance dele neste turno, no system ou na cauda). A saída do turno traz
  `comportamento.itensDeclarados` (só quando há).
- o **host informou** que o turno o usou (`usoInformadoPeloHost`, 0.4.3; abaixo);
- o modelo o **marcou** pela função de declaração de uso, no protocolo `nativo` (`declaracaoDeUso`, 0.4.4; abaixo).

A capacidade de conhecimento inteira também conta como em uso enquanto a chave ou o fato a carregarem, mesmo sem item.
**Desde a 0.4.2 a capacidade de ação carregada pela chave ou pelo fato também conta**, com a mesma regra: enquanto o host a
carrega ela não envelhece; quando a chave sai, o relógio de `x` começa da última vez em que ela a segurou; o que a chave trouxe
neste turno não sai nele. Antes (0.4.0 e 0.4.1) só o conhecimento entrava nesta conta, e a ação carregada pela chave saía depois
de `x` mensagens sem uso do modelo e voltava no turno seguinte pela própria chave: o texto saía do system, a chave o pedia de novo,
e cada volta reescrevia o prefixo do cache. Quem decidiu que a capacidade deve estar lá foi o host, então não cabe ao despejo
tirá-la enquanto ele a determinar. Só tem efeito com o despejo ligado; sem `cargaPorChave`/`cargaPorFato` ou sem despejo nada muda.
A capacidade de ação carregada só pelo ranking ou por `load_capability` segue como sempre: sai depois de `x` sem uso do modelo.

**Uso informado pelo host (0.4.3, `usoInformadoPeloHost`).** O item da cauda só sobe ao system se foi "usado", e o uso do item
é o pedido pelo nome, a carga por chave ou fato e a declaração em `_contribuicoes_usadas`. A declaração só existe no protocolo
de envelope com `despejo.comportamento`. Um host com protocolo `nativo` (o chat do Ariadne) não tem como o modelo declarar, e
a regra que o modelo leu e aplicou no turno sumia no turno seguinte: o item voltava à cauda e o modelo reescrevia sem ela. Quem
sabe o que o turno usou é o host (no Ariadne, o componente que o código gravado passou a importar). O campo
`usoInformadoPeloHost: (ctx, turno) => string[] | Promise<string[]>` é chamado **ao fim do turno** e devolve referências
`<capacidade>` ou `<capacidade>/<item>`. Elas entram no registro de uso pelo mesmo caminho do que o modelo declarou: o item que
estava na cauda e foi informado sobe ao system no turno seguinte, e a capacidade informada não envelhece. Regras:

- só vale referência que estava **ao alcance do modelo neste turno** (no system ou na cauda), como a declaração do modelo: o
  host não promove o que o modelo nunca viu;
- o `can` do host vale (item ou capacidade negada não conta);
- referência desconhecida, mal escrita, fora do alcance ou negada, resultado que não é lista e função que lança vão para
  `renderErrors` (`ref: 'usoInformadoPeloHost'`) e o turno segue, como em `cargaPorFato`;
- turno cancelado não lê o campo;
- funciona em qualquer protocolo e sem `despejo.comportamento`, mas só tem efeito com o despejo ligado (`cauda` ou `despejo`);
  sem o campo, o turno é byte a byte o de antes;
- recusa R19 na montagem se o valor não for função (`REGRAS.md`);
- com o despejo ligado, `aoMontar` traz `cauda` (na forma de `capacidadesAcumuladas`): com ela e com `capacidadesAcumuladas` o host
  sabe o que o turno recebeu e devolve só isso.

O argumento `turno` é `{ numero, operacoes }`: o número é o mesmo `turno` do `aoMontar` e `operacoes` são as do turno (para o host
conferir o que o modelo executou).

**Declaração de uso pelo modelo no `nativo` (0.4.4, `declaracaoDeUso`).** O uso informado pelo host cobre o que o host sabe
calcular (no Ariadne, o código gravado). Onde ele não sabe, quem sabe é o modelo. Com `declaracaoDeUso: true` (ou
`{ nome?, descricao? }`) a fábrica registra uma função de controle (nome padrão `marcar_uso`), anunciada junto das meta-tools,
em que o modelo diz quais itens de conhecimento do contexto do turno ele seguiu, pelo nome exposto. É o `_contribuicoes_usadas`
do envelope para o protocolo que não tem envelope, e segue as mesmas regras:

- só conta item que estava ao alcance do modelo neste turno e que o `can` permite; a função responde na hora o que marcou e o que
  ignorou, com o motivo. No fecho conta o que está no system ou na cauda: o item que o modelo pediu pelo nome no meio do turno
  já conta como uso pelo pedido, não pela marcação;
- no fecho, os marcados entram por `itensDeclarados`, como a declaração do envelope: o item da cauda sobe ao system no turno
  seguinte; turno cancelado não conta;
- marcar é opcional para o modelo: se ele esquecer, o item sai pelo despejo e volta quando a chave, o fato, a semântica ou o
  pedido pelo nome o trouxerem de novo;
- soma-se ao uso informado pelo host (os dois entram no mesmo registro de uso);
- só no protocolo `nativo`, com capacidade de conhecimento e com o despejo ligado; recusa R20 (`REGRAS.md`).

A descrição padrão da função é de `src/declaracao-de-uso.js`; o host pode trocar nome e descrição (texto do host, na língua
e nas regras dele).

**Quem não sai.** Piso nunca (nem o texto-base, nem os fixos); `sticky: true` e `evictAfterIdleTurns: null` valem para o
item como para a capacidade; um número em `evictAfterIdleTurns` troca o `x` dos itens daquela capacidade; o item `fixo`
nunca sai sozinho (sai só com a capacidade); o que a chave ou o fato trouxe **neste** turno não sai nele, mesmo parado há
muito (o registro só vê o uso até o turno anterior: `protecaoDoDespejo`).

**Capacidade de conhecimento sem uso sai inteira** (texto-base, fixos e itens), pela regra de sempre, quando nenhum item
dela foi usado e nenhuma chave ou fato a segurou por `x` mensagens.

**O aviso.** `<descartadas>` cita, como antes, só o que já tinha sido usado: um item usado e depois despejado aparece com o
nome exposto; um que nunca foi usado sai sem aviso.

**Na cauda.** O item trazido pela semântica e não usado vale o turno (e mais um, em continuação curta), como a função; depois de
`m` turnos assim a capacidade só volta com sinal forte. É a regra de §10, sem mudança.

**Por que mora na fábrica.** O registro de uso, a conta de cache e o lote do despejo são desta fábrica; o host só diz o
que é fato e o que é fixo.

### 13.7 O decisor e a calibração tratam o item como item

**O decisor (anel `tool`).** O Kairos põe o item no mesmo anel das funções, e o decisor do host (o Jev, em
`decisoes/src/refinadores/tool.js`) pergunta, para cada candidato, se ele vai ser usado. Para função a pergunta é "a
função X vai ser chamada neste turno?". Para item essa pergunta estaria errada (item não se chama, se lê): vira "o
texto X vai ser necessário neste turno?" (`perguntaDeItem`, chave `it_<ref>`, para a resposta de um item não se confundir
com a de uma função no cache do turno). A **fábrica marca o item**: com capacidade de conhecimento no catálogo, ela
embrulha o refinador de `tool` do host e entrega ao decisor `meta.conhecimento: true` nos itens de conhecimento (como já
embrulha para o corte de função, §12). Sem capacidade de conhecimento, o refinador recebe os itens exatamente como o
Kairos os fez. O resto do anel não muda: item com manual ou fixo (`pinned`) fica de fora da pergunta, e o item sobe a
`full` pela resposta do Jev sob o mesmo teto. O host que monta o próprio refinador (sem o de `decisoes/`) lê
`meta.conhecimento` do item para fazer a pergunta certa; a marca existe para isso.

**A calibração.** `calibrarLimiares` calcula os limiares do Kairos a partir dos exemplos das funções (§3). Os exemplos
(`exemplos`) de um **item não fixo** entram numa lista à parte do resumo: `resumo.exemplosDeItens` (quantas frases),
`resumo.itensSemExemplos` (`<capacidade>/<item>` dos que não têm nenhuma, até 10) e `resumo.itensSemExemplosTotal`.
**Item sem exemplo não é recusa e não trava o cálculo**, ao contrário da função não fixa sem exemplo (que mantém o
`hydrate` no padrão): item é texto que o ranking traz como palpite, limitado pelo teto por tamanho (§13.5), e a nota dele
não é o que decide o corte de função. Os exemplos de item também não entram nos percentis de capacidade nem de função.
Item fixo não disputa o ranking e fica de fora; capacidade `calibravel: false`, também. Sem capacidade de conhecimento, o
resumo é o de antes (sem esses campos).

**Por que mora na fábrica.** A marca em `meta.conhecimento` só a fábrica pode pôr: o Kairos monta o `meta` do item
sem saber que ele é conhecimento, e o decisor é do host. A calibração é a mesma função do calibrador de linha de comando.

## 14. Capacidade de ação carregada na parte volátil (0.4.1)

Isto vale para o host que carrega capacidade de **ação** por trabalho (`cargaPorChave`, `cargaPorFato`, ranking semântico ou
pedido do modelo) **e** corta o system em duas mensagens (`separarSystemVolatil`). Sem `capacidadesCarregadas`, nada muda: o
prompt é o da 0.4.0, byte a byte (`test/compat-sem-conhecimento.test.js` continua passando com os valores gravados na 0.3.0).

**O problema.** A capacidade de ação carregada era desenhada dentro do bloco `<capabilities>`, que fica na parte **estável**
do system (antes do corte). Dois jobs com chaves diferentes carregam capacidades diferentes, então a mensagem estável deles
divergia a partir do ponto em que a primeira capacidade carregada aparece, e o cache de prompt entre jobs perdia esse
trecho. A capacidade de conhecimento já evitava isso (§13.2: o guia carregado é volátil); a de ação não tinha a mesma
saída. O Ariadne pegou o defeito com um teste que compara a mensagem estável (`id: 'sys'`) de dois jobs, `['cadastro']`
contra `['cadastro', 'listagem']`, e exige igualdade.

**O que é.**

```js
criarOrquestrador({
  // …
  separarSystemVolatil: true,
  capacidadesCarregadas: { classe: 'volatil', prioridade: 50.75 },   // prioridade é opcional
})
```

- **`classe: 'estavel'` (padrão):** o comportamento de antes. A capacidade carregada fica no `<capabilities>` estável.
- **`classe: 'volatil'`:** o `<capabilities>` estável fica só com as capacidades **de piso** (`piso !== false`, as que estão
  sempre no prompt). Toda capacidade de ação acumulada que não é de piso — a trazida por chave, por fato, pelo ranking ou
  pedida pelo modelo com `load_capability` — vai para **uma seção própria, volátil**, depois do corte do system. A marcação é
  a de sempre: a seção usa a tag `<capabilities>` e cada capacidade é `<capability name="…">`, com o mesmo conteúdo e a mesma
  ordem (`prioridade` da capacidade) de quando estava no bloco estável.
- **A posição** é `prioridade` (padrão `prioridadeDasCapacidades + 0.75`). O padrão cai depois dos três blocos do
  conhecimento (`− 0.4`, `+ 0.25`, `+ 0.5`) e de uma contribuição estável com prioridade menor que ele. O lugar é escolha do host,
  como no conhecimento; a `prioridade` só vale com `'volatil'` (com `'estavel'` não existe seção própria).
- **O que não muda:** o que entra no prompt, as funções que o modelo pode chamar, o `can` do host, o despejo e a cauda, o
  índice de capacidades (`<capability_index>` continua estável e só de capacidade fora do piso), o `aoMontar` e o retorno do
  turno. **O acumulado continua append-only:** a capacidade carregada num turno continua nos turnos seguintes e só é
  desenhada na parte volátil. Perder a permissão (`can`) tira a capacidade da seção, como tirava do bloco.

**Por que a mensagem estável passa a ser a mesma entre jobs.** O corte do system é a primeira seção volátil da faixa
(§13.2). Com `'volatil'`, tudo o que depende do trabalho (as carregadas) fica depois do corte, e a mensagem `sys` leva só o que
vale para todo job do papel: base, piso, contribuições estáveis. Duas execuções com chaves diferentes mandam o mesmo `sys`, e o
provider reaproveita o cache dele.

**Sem capacidade de piso.** Se não há capacidade de piso nem instrução de mecânica (`mecanicaNoCatalogo`), o bloco estável de
capacidades não existe. A legenda do catálogo (a explicação de `<capability>`, `<functions>`, "chame direto" e "carregue
antes") abre então a seção volátil, uma vez, para o modelo ainda a ler.

**Recusas e aviso.**

- **R18** (`REGRAS.md`): valor que não é objeto, classe fora de `'estavel'`/`'volatil'`, prioridade que não é número, e, com
  `'volatil'`, empate de prioridade com o bloco de capacidades de ação, com os blocos do conhecimento (quando há capacidade de
  conhecimento) ou com uma contribuição de piso estável do host. Erro de montagem (`capacidadesCarregadas inválida: …`), não
  estouro no meio da sessão.
- **Layout:** `'volatil'` só no `agrupado`. Com `diario` ou `lista-fixa`, `criarOrquestrador` lança na criação, como na capacidade
  de conhecimento (§13.2). **O Igris usa `lista-fixa`**, então hoje não pode ligar esta opção (§14.1).
- **Aviso S-1** (`console.warn`, mesmo molde do conhecimento): quando o host declara o campo e um bloco que a fábrica conhece
  e que ele declarou `'estavel'` (o bloco de capacidades de piso, o índice ou o guia de piso do conhecimento) fica **depois**
  da seção volátil, ele vira volátil de fato e perde o cache. A fábrica só confere os blocos que conhece; uma contribuição
  estável do host com prioridade acima da seção volátil também cai depois do corte, e isso o host confere no `corte` do
  system (a volatilidade dela pode depender do turno).

### 14.1 Quem adota

Opt-in, nenhum host muda sem pedir. O Ariadne liga com `'volatil'` junto de `separarSystemVolatil`. O Igris (layout `lista-fixa`)
não pode ligar enquanto a fábrica não tratar esse layout; `MIGRACAO-IGRIS.md` §10 diz o que conferir.
