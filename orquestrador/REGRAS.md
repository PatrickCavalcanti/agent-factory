# Regras de criação de um orquestrador

> **Copiado de `igris@430d2c9`; o texto ainda descreve o Igris como host de referência.** Links para `docs/`, `packages/executor` e `packages/powers` apontam para o GitHub do Igris no sha de origem; ver [`ORIGEM.md`](../ORIGEM.md).

Quem monta um orquestrador com esta fábrica segue estas regras. Quatro delas a
fábrica cobra sozinha (recusa montar); uma quinta é garantida por default
automático do motor, sem recusa nenhuma; as outras dependem de você. Quem declara
**chaves** de contribuição (0.2.5) ganha mais recusas de montagem, listadas no fim
da primeira seção.

Elas não são preferência de estilo: cada uma existe porque a ausência dela
quebrou um host de verdade. A referência é o pipeline V2 do Ariadne
(`okdev-monorepo/packages/ariadne/docs/pendencias/2026-09-12-pipeline-v2-catalogo-mudo-e-fila-da-frente.md`).

## O que a fábrica cobra sozinha (recusa montar)

### 1. Capacidade semântica sem embedder — cobrado

`piso: false` significa "disputa ranking", e o ranking precisa de um embedder
para pontuar um documento contra a pergunta. Sem ele, `montarCatalogo` recusa
a montagem — e essa guarda vem ANTES da guarda de `semanticText` abaixo
(`src/index.js`; a ordem é testada em `test/travas.test.js`, "a guarda do
embedder continua vindo ANTES da de semanticText").

### 2. Capacidade semântica declara `semanticText` — cobrado

O ranking pontua um documento de embedding, e sem `semanticText` esse
documento é a `descricao` — texto escrito para o modelo LER, não para casar
com a pergunta do usuário. `montarCatalogo` recusa a montagem e nomeia a(s)
capacidade(s) sem o campo (`src/index.js` — guarda logo depois da checagem de
embedder).

Declare também `awareness.useWhen`. ⚠️ **`skipWhen` atrai o que pretende
excluir** — bag-of-words não entende negação. Descreva o que fica de fora pelo
caminho certo ("isso vai por pipeline"), nunca repetindo o vocabulário do
vizinho (`src/capacidades.js`, typedef `CapacidadeDeclarada`).

### 3. Contribuição de piso declara `floor: true` — cobrado

Contribuição passada por `config.contribuicoes` sem `floor: true` (seja
`false`, seja a chave ausente — o esquecimento é mais provável do que escrever
`floor: false` de propósito) nunca renderiza: `discover()` do kairos só busca
contribuição por `registry.listFloorsByProvider()`, que filtra `c.floor` por
TRUTHINESS (`filter(c => c.floor)`), não por `=== true` — para `false` e para
a chave ausente isso não muda nada, mas `floor: 1` ou `floor: "sim"`
renderizariam lá. A fábrica exige exatamente `true`, mais estrita que o
kairos de propósito: um `floor` truthy que não é `true` cheira a bug de
digitação, não a intenção declarada. Provado por probe antes desta trava
existir: uma contribuição sem `floor: true` montava sem recusa, `read()` era
chamado zero vezes, o conteúdo não aparecia no prompt, e o turno completava
normalmente — não erra, não avisa, não funciona. `montarCatalogo` recusa a
montagem e nomeia o `ref` (`src/index.js`); a guarda vem ANTES da guarda de
`volatil` abaixo, para que uma contribuição sem os dois campos receba a
mensagem certa (sobre `floor`, a causa raiz — não sobre `volatil`, que falaria
de recalcular um conteúdo que nunca chegaria a renderizar de qualquer forma).

### 4. Contribuição de piso declara `volatil` — cobrado

`true` se o `read(ctx)` muda dentro da conversa, `false` se não muda. Declarar
`false` é resposta; silêncio não é — `montarCatalogo` recusa a montagem e
nomeia o `ref` que falta (`src/index.js`). **Exceção:** contribuição com `chaves`
não declara `volatil` — ela é volátil por definição, e o valor declarado, se vier,
é ignorado (`src/index.js:102`; `CHANGELOG.md` 0.2.5). Quando o discover é pulado por texto
trivial, só o volátil é recalculado — o resto é reexibido como estava
(`refsVolateisDeclaradas`, unida com `config.refsVolateis` no ponto de uso).

Os dois lados da promessa têm teste de regressão pelo MECANISMO NOVO
(`refsVolateisDeclaradas`, sem depender de `config.refsVolateis` na config —
ver `test/reconstrucao-unchanged.test.js`): uma contribuição `volatil: true` é
recalculada quando o discover volta `unchanged`; uma `volatil: false` é
reexibida como estava, mesmo que o `read(ctx)` de fato tivesse produzido um
valor novo. Pode confiar nos dois sentidos, não só no de recalcular.

### Recusas da 0.2.5 — contribuição por chave (só para quem declara `chaves`)

Cada uma vale só para quem usa o mecanismo: sem `chaves` em nenhuma contribuição, nada disto
roda e o host não muda (`CHANGELOG.md` 0.2.5; `src/chaves.js:60`). A montagem chama as três
conferências em ordem — forma e nome, prioridade, refs semânticos (`src/index.js:2052`,
`src/index.js:2061`, `src/index.js:2072`) — e recusa antes de o turno rodar. O porquê de cada recusa está no item; o argumento "o erro só
apareceria no meio da sessão, quando a chave entrasse" vale **só para a colisão de `priority`**:
ela estoura no `acumular` quando os dois blocos têm conteúdo ao mesmo tempo, e com contribuição
por chave isso acontece no meio da sessão (`src/chaves.js:48-52`).

- **`chaves` só vale em contribuição de piso (`floor: true`).** Chave é o critério do piso; a
  contribuição `floor: false` já tem o dela, a relevância pelo canal de conversa
  (`src/chaves.js:24`; `src/index.js:122-129`).
- **`chaves: []` é recusado.** Lista vazia nunca bate (`some` sobre lista vazia dá falso:
  `src/chaves.js:8-12`), então a contribuição jamais entraria. Para "entra sempre", omita o campo
  (`src/chaves.js:25`).
- **Chave fora de `catalogoDeChaves` é recusada** (só com o catálogo declarado). Uma chave que
  nenhum turno traz nunca bate; o catálogo transforma o erro de nome em erro de montagem
  (`src/chaves.js:26`).
- **`priority` obrigatória, e sem empate dentro do nível.** Toda contribuição com `chaves` declara
  `priority`: sem ela cai em 50, a posição do bloco de capacidades. Duas contribuições de piso do
  mesmo nível (`fixas`, `estaveis` ou `dinamicas`) não podem ter a mesma `priority` — com ou sem
  chave, porque o empate estoura no `acumular` quando os dois blocos têm conteúdo ao mesmo tempo.
  Decimal vale (51.01, 51.02) (`src/chaves.js:49-85`).
- **`priority` igual à do bloco de capacidades é recusada** no nível estável — o default
  (`prioridadeDasCapacidades`, padrão 50) é a posição das capacidades (`src/chaves.js:71-73`).
- **Com `semanticaSemChave`, o ref derivado precisa ser válido.** Só para contribuição que tem
  `chaves` **e** `semanticText` (as demais são puladas: `src/chaves.js:111`). `kind` string não vazia; ref
  `chave/<kind>/<origem>.<id>` com três segmentos, único entre si e sem colidir com os refs já
  ocupados no canal de conversa. O porquê: item de conversa com `ref` fora do formato é rejeitado
  **em silêncio** pelo kairos (só um rastro no explain), e o host acreditaria ter entregue conteúdo
  que nunca chegou ao prompt (`src/chaves.js:99-128`; `src/index.js:94-100`).

### Recusas da 0.3.0 — peças novas (só para quem liga o campo)

Cada uma vale só para quem liga o campo correspondente: sem ele, nada roda e o host não muda.

- **R9 — `indiceDeCapacidades` ligado sem capacidade fora do piso.** A montagem recusa quando
  nenhuma capacidade tem `piso: false` com ao menos uma função (`src/index.js:1661-1667`). O porquê: o
  índice só lista capacidade que o ranking pode deixar de fora. Sem nenhuma, o bloco sairia vazio, e o
  host acharia que a rede de segurança da descoberta existe sem ela existir. A recusa transforma
  esquecimento em erro de montagem. Ver `CAPACIDADES.md` §11.

- **R10 — `cargaPorChave` inválida.** A montagem recusa, com todas as mensagens num só erro: chave fora
  de `catalogoDeChaves`; id que não é de uma capacidade declarada; lista vazia ou que não é lista; mapa sem
  `catalogoDeChaves`; mapa sem `config.chaves` (`src/carga-por-chave.js`, chamado em `src/index.js` na
  montagem do catálogo). O porquê: nome errado nunca bateria com as chaves do turno, e a capacidade ficaria
  sem carregar, sem erro nenhum; e sem `chaves` o turno recebe o catálogo inteiro como chaves, então o mapa
  todo carregaria em todo turno e a carga por chave viraria piso disfarçado. Ver `CAPACIDADES.md` §9.1.

- **R11 — `corteDeFuncao` inválido.** A montagem recusa valor fora do domínio, com o caminho do campo
  na mensagem: `carregada.cabeca` e `corte`/`corteKairos` fora de 0..1, `carregada.z` que não é número
  maior que 0, `minFuncoes`/`maxPromovidas` que não são inteiros ≥ 1, `excluir`/`funcoes` que não são lista
  de textos, `campo` fora de `notaBase | notaCabeca | confidence` (`src/corte-de-funcao.js`,
  `normalizarCorte`, chamado em `src/index.js` na montagem do catálogo). Também recusa, contra o catálogo
  (`validarCorteDeFuncao`): campo **vazio** (sem `carregada` nem `semanticasDoPiso`); capacidade em
  `semanticasDoPiso` ou `carregada.excluir` que não está em `config.capacidades`; função em
  `semanticasDoPiso.<id>.funcoes` que a capacidade não tem. O porquê: o Igris avisava e ficava no padrão
  porque lia variável de ambiente; num objeto de config isso esconderia o erro (um valor inválido virando `0`
  por coerção deixaria tudo passar, promovendo até 3 funções por capacidade em todo turno). Um `0`
  **explícito** é válido, como era no Igris (`v >= 0 && v <= 1`): é calibração do host, para medir ou
  afrouxar; o que não passa é `''`, `null` ou texto. Nome de capacidade ou função errado nunca casaria com
  ref nenhum e o corte ficaria desligado sem erro; o campo vazio instalaria o embrulho do refinador do anel
  `tool`, que responde antes do prazo do Kairos, sem cortar nada. Ver `CAPACIDADES.md` §12.

- **`tetoDoSystem` inválido.** A montagem recusa `tetoDoSystem` cujo `chars` não é inteiro maior que 0
  (`'100000'`, `0`, `1.5`, objeto sem `chars`) (`src/teto-do-system.js`, `validarTetoDoSystem`, chamado em
  `src/index.js` na montagem do catálogo). O porquê: `conferirTetoDoSystem` ignora teto inválido de
  propósito (defesa na medição), e sem a recusa quem digitou o valor errado ficaria sem teto e sem aviso.
  O teto em si continua sendo aviso, não recusa (`ARCHITECTURE.md` §3).

### Recusas da 0.4.0 — capacidade de conhecimento (só para quem declara `tipo` ou `itens`)

Valem só para quem usa a capacidade de conhecimento (`CAPACIDADES.md` §13). Sem `tipo: 'conhecimento'` e sem
`itens`, nada disto roda e o host não muda. As mensagens saem juntas, num erro só, e nomeiam a capacidade e o
item.

- **R12 — capacidade de conhecimento mal formada** (`src/conhecimento/declaracao.js`, `validarConhecimento`).
  A montagem recusa: `tipo` fora de `acao | conhecimento`; capacidade de conhecimento com `tools` não vazio;
  `itens` em capacidade que não é de conhecimento; `itens` que não é lista; capacidade de conhecimento sem
  texto-base (`instrucoes` com texto) **e** sem item. O porquê: os tipos não se misturam — função tem
  execução, item é só texto, e misturar os dois deixaria o modelo executar texto ou ler função; e uma
  capacidade sem texto-base nem item carregaria um bloco vazio, e o host acharia que entregou regra.

- **R13 — item inválido** (mesma função). A montagem recusa: `id` fora de `/^[a-z0-9_]+$/`, com `__` ou
  repetido na capacidade; `resumo` que não é texto não vazio ou tem quebra de linha; `texto` que não é texto
  não vazio nem função; `fixo` presente que não é booleano; `titulo` presente vazio ou com quebra de linha;
  `semanticText` presente vazio; `exemplos` ou `requires` presentes que não são lista de textos não vazios; e o
  nome exposto `<capacidade>__<item>` com mais de 64 caracteres. O porquê: o `id` vira o nome que o modelo copia
  (`<capacidade>__<item>`, e `__` é o separador, então um `id` com ele não teria fronteira); o `resumo` e o
  `titulo` entram na linha do índice, e uma quebra de linha quebra o "uma linha por item"; `fixo: 'sim'` seria
  lido como verdadeiro por `if (item.fixo)` e viraria pino sem o host ter escolhido; `exemplos: 'uma frase'` ou
  `requires: 'admin'` seriam lidos como lista de letras; e o nome acima de 64 caracteres só estouraria no
  registro do Kairos, sem dizer qual item é.

- **R14 — `cargaPorChave` aponta item que não existe** (`src/conhecimento/carga.js`, `validarRefsDeCarga`; extensão
  da R10). A montagem recusa o valor `<capacidade>/<item>` cujo item não está declarado na capacidade de conhecimento,
  que aponta item de capacidade de ação (só a de conhecimento tem itens), ou que não é `<capacidade>` nem
  `<capacidade>/<item>`. O porquê: o mesmo da R10 — nome errado nunca bateria com o item e o texto ficaria sem carregar,
  sem erro nenhum. A capacidade desconhecida segue com a mensagem da R10. Só confere o mapa; `cargaPorFato` nasce a cada
  turno e a referência ruim dele vai para `renderErrors`, sem derrubar o turno.

- **R15 — configuração de conhecimento fora do domínio** (`src/conhecimento/config.js`,
  `validarConfigDeConhecimento`). A montagem recusa: `cargaPorFato` que não é função; `conhecimento` que não é
  objeto; `tetoSemantico` que não é inteiro ≥ 0; prioridade (`prioridade`, `prioridadeDoPiso`,
  `prioridadeDoIndice`) que não é número; classe (`classe`, `classeDoPiso`, `classeDoIndice`) que não é
  `'estavel'` nem `'volatil'`; e **empate de prioridade** entre o bloco de capacidades de ação, o
  índice de conhecimento, os guias de piso, os guias carregados e as contribuições de piso estáveis do host. O
  porquê: o empate de prioridade estoura no `acumular`, no meio da sessão, quando o segundo bloco ganha
  conteúdo (`chaves.js`, mesma razão da recusa de prioridade das contribuições por chave); aqui vira erro de
  montagem. Uma posição fora do domínio nunca seria "corrigida" em silêncio, porque o lugar de cada bloco é
  escolha do host.

- **R16 — `conhecimento` ou `cargaPorFato` sem nenhuma capacidade de conhecimento.** A montagem recusa. O
  porquê: campo ligado sem efeito esconde esquecimento (a mesma lógica da R9): o host acharia que a carga de
  guias funciona sem existir guia nenhum.

- **R17 — nome de conhecimento que colide** (`src/conhecimento/declaracao.js`, `validarNomesDeConhecimento`). A
  montagem recusa: o id de uma capacidade de conhecimento igual ao nome exposto de uma função (capacidade de ação
  com `prefixarTools: false`) ou de um item (capacidade de conhecimento com `prefixarTools: false`); e item sem
  prefixo cujo nome é igual ao de uma função ou de outro item. O porquê: o `load_capability` aceita o id de uma
  capacidade de conhecimento e o nome de uma função ou item, e a fábrica trata o id **antes** do Kairos; com o
  mesmo nome nos dois lados o id sequestra o pedido da função (o modelo pede a função e recebe o guia). Função
  prefixada (o padrão) não colide, porque o nome exposto é `<capacidade>__<função>`.

- **R18 — `capacidadesCarregadas` fora do domínio ou com empate de prioridade** (`src/capacidades-carregadas.js`,
  `validarConfigDeCapacidadesCarregadas`; 0.4.1). A montagem recusa: valor que não é objeto; `classe` que não é
  `'estavel'` nem `'volatil'`; `prioridade` que não é número; e, com `classe: 'volatil'`, **empate de prioridade** com o
  bloco de capacidades de ação, com os blocos do conhecimento (quando há capacidade de conhecimento) ou com uma
  contribuição de piso estável do host. O porquê: o mesmo da R15 (o empate estoura no `acumular`, no meio da sessão, quando
  o segundo bloco ganha conteúdo) e a mesma regra de não corrigir em silêncio uma escolha do host. Com `'estavel'` a
  prioridade não posiciona nada (não existe seção própria) e não é conferida contra empate. Vem num erro só
  (`capacidadesCarregadas inválida: …`), na montagem do catálogo, ao lado da R15. O layout que não é `agrupado` com
  `'volatil'` lança na criação do orquestrador, como a capacidade de conhecimento (o `diario` e a `lista-fixa` não têm onde
  pôr a seção).

- **R19 — `usoInformadoPeloHost` que não é função** (`src/index.js`, 0.4.3). A montagem recusa. O porquê: o campo é lido
  ao fim de cada turno; um valor que não é função (uma lista de referências, por exemplo) nunca seria lido, e o host
  acharia que o uso que ele sabe chega ao despejo. É a mesma lógica da R15 para `cargaPorFato`. Erro em tempo de turno
  (a função lança, resultado que não é lista, referência desconhecida, fora do alcance ou negada pelo `can`) **não** é
  recusa: vai para `renderErrors` e o turno segue.

- **R20 — `declaracaoDeUso` inválida ou sem onde valer** (`src/declaracao-de-uso.js`, 0.4.4). A montagem recusa: valor que
  não é `true` nem `{ nome?, descricao? }` (ou com outra chave), nome que não é nome de função, descrição vazia, protocolo que
  não é `nativo` (no envelope o modelo já declara em `_contribuicoes_usadas`; no `fence` a função não é anunciada), nenhuma
  capacidade de conhecimento (não há item para marcar), despejo desligado (marcar não mudaria nada e a função só custaria
  texto) e nome já usado por meta-tool, função ou item. Marcação inválida em tempo de turno **não** é recusa: a função
  devolve os ignorados com o motivo e o turno segue.

A R9 **não muda**: ela e o índice de capacidades olham só capacidade de ação (`foraDoPisoComFuncao` ignora a de
conhecimento); o índice de conhecimento tem a condição dele (há item listável ou capacidade de conhecimento fora do piso)
e não é recusado quando vazio, porque só existe quando há o que listar.

R12, R13, R15, R16 e R17 vêm juntas, num erro só (`capacidade de conhecimento inválida: …`), na montagem do catálogo, depois
da R10. A R14 vem com a R10 (`cargaPorChave inválida: …`). Capacidade de conhecimento **com** a configuração ausente
(valem os padrões) também é conferida contra o empate de prioridade; host sem capacidade de conhecimento e sem os campos
não passa por nenhuma delas.

## Outras garantias do motor (não são recusa)

### Legenda do catálogo tem default

Você não precisa passar `legendas`. O motor mescla `LEGENDAS_PADRAO` com o que
você passar **por chave** (`src/prompt-builder.js`) — cada seção (`indice`,
`contratos`, `candidatos`) tem seu próprio fallback, não um `{ ...default,
...seu }` de objeto inteiro. Isto não é uma recusa de montagem: é um default
automático, sempre presente.

⚠️ O fallback é por valor falsy (`config.legendas?.indice || PADRAO.indice`),
não por presença de chave. Consequência deliberada: **não há como suprimir uma
legenda passando string vazia** — `{ indice: '' }` cai de volta no default, não
apaga a seção. Isso foi corrigido depois de um review pegar que um spread por
objeto deixaria exatamente essa configuração voltar a produzir catálogo mudo.
Se você não quer a redação do motor, passe a sua — vazio não é uma opção
válida.

## O que depende de você

### 5. Não nomeie tool no prompt base

O prompt base está sempre presente; a capacidade dela, não. Nomear a função ali
faz o modelo chamá-la nos turnos em que o roteamento não a carregou.

**Isto não é cobrado pela fábrica** — depende do autor do orquestrador, não do
motor. A checagem mecânica ("nenhum nome literal de tool no prompt base") ficou
de fora de propósito: ela precisaria de exceção para **catálogo fechado** —
quando TODAS as capacidades declaram `piso: true` (tudo `pinned`, sempre
presente desde o primeiro turno, sem depender de ranking nenhum;
`perfis/agente-llm.js` é o caso real), nomear a tool no prompt é seguro e
desejado, porque a tool nunca deixa de estar lá. **O que torna isso seguro é
`piso: true`, não `prefixarTools: false`** — este último só decide QUAL NOME é
exposto (o cru ou o prefixado pelo id da capacidade), nunca SE a tool está
carregada. Lido ao pé da letra como "ponha `prefixarTools: false` e pode
nomear tool no prompt", o critério erraria numa capacidade `piso: false`
(disputa ranking, pode não carregar) — que é exatamente o bug do Ariadne. A
checagem mecânica também poderia dar falso positivo nos dois perfis atuais do
Igris — expectativa, não fato verificado aqui: os dois tomam o prompt base de
fora do pacote (`agent.system_prompt` do banco, `systemPrompt` do
`loadPrompt`), e nada visível neste pacote determina se eles nomeiam tool ali.

⚠️ **Teste que valida a compensação consolida a compensação.** A V2 do Ariadne
tem um teste afirmando que cada ref citada no prompt existe de verdade — ele
tranca o vazamento em vez de removê-lo. Antes de escrever teste sobre um nome
literal no prompt, pergunte por que o nome está lá.

### 6. Antes de mover informação para compensar um sintoma, confirme o canal

A regra que atravessa toda a pendência do Ariadne, onde o padrão se repetiu
**seis vezes**: *o conserto de um defeito criou as condições do seguinte, e o
seguinte se parecia com o anterior*. Tool inventada por falta do nome → o nome
foi injetado no prompt → a injeção mascarou a descoberta quebrada.

O evento `fabrica:catalogo-mudo` (item 7) existe para responder essa pergunta
sem investigação.

### 7. Escute `fabrica:catalogo-mudo`

A fábrica emite (`config.aoEvento`, `src/index.js`) quando o ranking rodou,
havia capacidade semântica não carregada, e nenhum candidato foi oferecido.
Ligue no log do host.

⚠️ **Não dispara em todo turno silencioso.** Quando o discover volta
`unchanged` (texto trivial — "ok", "obrigado"), a descoberta é pulada de
propósito e não há candidato nenhum a oferecer; isso é o comportamento
correto, não o defeito. O evento só olha os turnos em que a descoberta de fato
rodou. Quem ligar o evento e testar mandando "ok" vai ver silêncio — é
esperado, não um sinal de que o evento está quebrado.

### 8. Não monte a config à mão — escreva um perfil

Esta é a regra que previne as outras sete, e é a que a V2 do Ariadne não tinha.

Um perfil é uma função pura que traduz o vocabulário do host (um manifesto, uma
linha de banco) na config da fábrica. O host chama `perfilX(entrada)`; ele nunca
escreve a config literal. Referências: `src/perfis/shadow-loop.js` (manifesto) e
`src/perfis/agente-llm.js` (linha de banco).

Quando o host monta a config à mão, o segundo orquestrador é uma cópia do
primeiro com botões faltando — foi assim que a V2 herdou o mecanismo e não
herdou `legendas`, `refsVolateis`, `conversa`, `can` e `rotulo`.

### 9. Pine o mínimo de uma capacidade semântica

Uma capacidade `piso: false` disputa ranking, e quando ela ganha, **as funções
básicas dela precisam já vir com contrato**. Marque-as `fixa: true`
(`ToolDeclarada`).

Regra do usuário, literal: *"tools mínimas dentro de uma capacidade devem ser
fixas, também devem ser pinadas, porque se eles semanticamente aderiram a outra
parte daquela capacidade, possivelmente as básicas ele vai precisar também."*

`fixa` governa só `pinned` na tool; `loading.always` do provider continua saindo
de `piso`. Default: herda o `piso` da capacidade, então quem não declara nada
mantém o comportamento anterior.

⚠️ **A assimetria é deliberada.** `fixa: true` em capacidade SEMÂNTICA é o caso
de uso. `fixa: false` em capacidade PISO é permitido pelo tipo e **perigoso**: o
provider é `always`, o índice anuncia o nome sempre, mas o contrato só hidrata se
o score individual trouxer — o modelo vê o nome e chama sem o manual. É a
anatomia do defeito medido no pipeline V2 do Ariadne (`projeto/tool/ler` com
`args: {}`). **A seletividade correta é no nível da CAPACIDADE.**

Detalhe de campo a campo: [`CAPACIDADES.md`](./CAPACIDADES.md).

---

## Outras garantias do motor, acrescentadas depois

Nenhuma destas é recusa de montagem — são mecanismo, sempre ligado.

### O contrato de tool traz os argumentos, sempre

`tool.contract` do host é o PARÁGRAFO de cima; os argumentos entram sempre,
renderizados de `inputSchema` por `contrato.js` (`- \`campo*\`: tipo — descrição`,
com objeto aninhado indentado). O host não tem como entregar função sem
assinatura — que era o defeito da V2 (`Campos obrigatórios: path.`, sem tipo e
sem significado).

### Legenda do BLOCO de capacidades

Além das três de seção (`indice`/`contratos`/`candidatos`), há a do bloco:
explica que aquilo são funções chamáveis e como carregar as que ainda não têm
manual. Default automático, mesma mescla por chave.

### Guarda de contrato: tool sem manual no prompt é recusada

`recusaSemManual` (`index.js`) troca o handler de qualquer tool de capacidade
cujo manual **não está no prompt acumulado**. Não lança: devolve texto nomeando
`load_capability`, para o modelo se corrigir no mesmo turno.

Três detalhes que são o desenho, não acaso:

- Vive em `registryDoTurno`, **não** em `decorarTool` — aquele é o gancho do
  consumidor. Por dentro, a decoração do host envolve o guarda, enxerga a
  chamada e recebe a recusa como resultado.
- Lê do **acumulado** (`acumulacao.system.capacidades[].funcoes[]` com `manual`),
  não de `discoverResult.tools.hydrate`: uma tool hidratada três turnos atrás
  continua no prompt e tem de ser permitida.
- **Meta-tools nunca são guardadas** — a saída de emergência não pode ser
  bloqueada por ela mesma.

⚠️ **Card, legenda e guarda são um mecanismo só.** O card dá o NOME da função, a
legenda diz o que fazer com ele, o guarda cobra se o passo for pulado. Já quebrou
uma vez: o card ganhou os nomes e a legenda continuou mandando "diga o que quer
fazer em vez de inventar um nome de função" — instruindo a ignorar o que estava
impresso logo abaixo. **Mudou um, confira os três.**

### Formato do cartão: `cartaoSugerido` (0.2.4)

O card de capacidade candidata tem três formatos (`src/cartao-sugerido.js:6`): `completo` (padrão,
o card de sempre), `funcoesSugeridas` e `nenhum`.

- **Valor fora dos três é recusado.** `cartaoSugerido` diferente de `completo`, `funcoesSugeridas`
  ou `nenhum` lança `cartaoSugerido inválido: "<valor>" (use …)` na montagem do orquestrador, antes
  do turno (`src/cartao-sugerido.js:13-15`; chamada em `src/index.js:1480`). Ausente ou `null` vale
  `completo`.

- **`funcoesSugeridas`:** o card traz só os nomes das funções que o anel `tool` marcou para o
  turno (`full` ou `candidate`), da maior nota para a menor, **até 5**, **sem descrição**
  (`src/cartao-sugerido.js:7`, `src/cartao-sugerido.js:27-45`). Sem nenhuma entrada do anel `tool`
  para a capacidade, o card diz a frase fixa `Capacidade sugerida; funções no índice de capacidades.`
  (`src/cartao-sugerido.js:8`, `src/cartao-sugerido.js:43-45`). A legenda de `candidatos` muda junto:
  manda carregar o manual pelo **nome da função**, nunca pelo nome da capacidade
  (`src/cartao-sugerido.js:55-94`).
- **Por que existe (medido no Igris):** os cartões sugeridos eram 55–90% da mensagem do turno —
  14 a 27 mil caracteres por turno, nunca em cache — e o modelo não usou nenhum deles, enquanto os
  nomes das funções já estão no índice de capacidades (spec do Igris
  `docs/superpowers/specs/2026-11-25-cartao-sugerido-e-uso-declarado-do-jev-design.md`, §1, linha 15;
  auditoria do prompt no insight do Igris
  `docs/insights/2026-11-25-auditoria-do-prompt-duplicacoes-e-cartoes.md`, §2: 23,1 mil caracteres
  nos 8 cartões). O `CHANGELOG.md` 0.2.4 registra o formato, mas não cita o insight; a fonte dos
  números é a spec (o "14 a 27 mil caracteres" está na linha 15 dela); o comentário de
  `src/cartao-sugerido.js:1-4` só traz o "55–90%".
- **Por que a legenda acompanha o formato:** é a mesma regra do parágrafo acima — o card dá o
  nome, a legenda diz o que fazer com ele. Trocar o formato sem trocar a legenda reproduz o defeito
  que já aconteceu. Só vale a legenda do host se ele a passar (`legendas.candidatos`).
- **Atenção:** com `nenhum`, ou com a legenda de `funcoesSugeridas`, a candidata só é achável pelo
  índice, e o índice interno do orquestrador lista só `tools.conscious` (`CHANGELOG.md` 0.2.4).
