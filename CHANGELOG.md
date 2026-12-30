# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões por tag `vX.Y.Z`,
consumidas por `git+https://github.com./PatrickCavalcanti/agent-factory.git#semver:^X.Y.Z`.

## [0.4.9] — 2026-12-30

### Corrigido

- **Skill cujo texto entrou no turno saía também como sugerida.** Vale para a preparada, a semeada, a herdada, a
  reofertada e a que já estava na memória de trabalho quando o turno a pediu; a lista vazia some. A que falhou na carga
  continua sugerida. Vale com ou sem `legendas.habilidades`.

### Adicionado

- **`promoverDonoDe(ref)`** (opcional, síncrono): o host pede a capacidade dona de uma skill sugerida, mesmo sem tier
  `full`. A dona que entra só por ele não abre as leituras dela ao decisor do loop.
- **`preExecucao: false` numa função de leitura** (antes só na capacidade): o decisor do loop não a executa.
- **`legendas.habilidades`** (opcional): abre a lista de skills sugeridas no lugar da linha do kairos.
- **`entrega: 'sugestao'`** em função de leitura: o resultado do loop entra num bloco `<busca_automatica>` antes do
  pedido, em qualquer confiança, e nunca como comando do assistente nem `tool_result`. O item sai marcado no rastro, e o
  conteúdo não consegue fechar o bloco.

Sem os quatro, a saída é a da 0.4.8, salvo a correção acima.

## [0.4.8] — 2026-12-24

### Corrigido

- **Turno cancelado durante a preparação não inicia mais o agente.** Antes, só o cancelamento depois do início era obedecido.
  A ação escolhida pelo decisor também não roda se o cancelamento chega no aviso de início dela.
- **A ação autorizada era oferecida, mas nem sempre escolhida**, sobretudo ao pedir a mesma de novo e nas capacidades que
  ainda não estavam carregadas. Agora ela entra nas opções já no primeiro passo, e o texto do decisor diz que repetir vale.

### Mudado

- **`peerDependencies`: `genos-orchestrator` `^0.3.15`** (era `^0.3.12`). É ela que obedece ao cancelamento pedido antes do início.
- **Conferência da escrita autorizada**: com ação autorizada entre as opções, a chamada ao decisor leva mais duas notas de 0 a
  1, sobre o texto do pedido sozinho. `manda_agora`: abaixo de `PISO_MANDA_AGORA` (0,5) a ação não roda. `pede_a_mais`: acima
  de `TETO_PEDE_A_MAIS` (0,45) o pedido traz detalhe que os argumentos fixos perderiam, e ela também não roda. A confiança
  da ação e as duas notas, multiplicadas, precisam ainda dar `PISO_CONJUNTO_ESCRITA` (0,46). Por isso `cortes.escrita`
  abaixo de 0,46 deixa de ter efeito. E o pedido precisa falar da coisa que o rótulo nomeia, conferido no texto, sem modelo: "cria uma nota" não roda "criar nota do dia", e "liga a tomada da bancada" não roda
  "ligar a luz da bancada". "Liga a luz" continua rodando "ligar luz do escritório". Em qualquer desses casos, ou sem
  resposta, a ação vai para o modelo (`naoDizORotulo`, `semOrdemNoPedido`, `pedidoTrazMais` ou `notaConjuntaBaixa` no passo). **O texto do pedido em
  teste do host precisa citar a coisa do rótulo**. **Dublê de decisor em teste do
  host precisa responder `manda_agora: { noul: 0.95 }` e `pede_a_mais: { noul: 0.1 }`** para a ação rodar.
- Por isso, "tenta de novo" e "sim" seguem pelo modelo, não pelo caminho rápido; pedidos com mais de uma parte, em geral, também.
- Exports novos em `./decisoes/loop`: `PISO_MANDA_AGORA`, `TETO_PEDE_A_MAIS` e `PISO_CONJUNTO_ESCRITA`.
- A capacidade de uma ação autorizada escolhida entra no turno mesmo sem `carregar_*`.
- Sem ação autorizada nas opções, as perguntas ao decisor são as mesmas de antes, letra por letra.

## [0.4.7] — 2026-12-24

**Ação autorizada do loop que passa da espera termina em segundo plano.** Vale só para o host que declara
`config.loop.aoTerminarAdiada`. Sem ela, o comportamento é o da 0.4.6.

### Adicionado

- **`config.loop.aoTerminarAdiada`**: recebe o desfecho da ação solta, uma vez, com `adiadaId`, `ok`, `resultado`, `erro` e
  `efeitoDesconhecido`. Pode chegar depois do fim do turno. Se ela lançar ou rejeitar, sai um `console.warn` com o `adiadaId`.
- **`autorizacoes[].esperaMs`**: espera daquela ação, contada do disparo. Sem ela, vale a sobra do prazo do loop.
- **`aoChamada` com `fase: 'adiada'`**, no lugar do `fim`. Host que trata tudo que não é `inicio` como `fim` precisa separar.
- **`rodarLoop({ aoAdiar })`**, para quem usa o motor direto. O item do rastro sai com `emAndamento: true` e sem `erro`.
  `aoPasso` recebe `tipo: 'adiada'` no lugar do `resultado`.
- **Bloco `<pre_hidratacao>`**: linha `EM ANDAMENTO`, com aviso de parada próprio no lugar do de orçamento.

### Mudado

- Nesse modo, o prazo não aborta a ação autorizada. Parar durante a espera aborta; depois de solta, não a alcança.
- A operação do turno sai como `ok: false, emAndamento: true`. O registro do turno a escreve como `em andamento`, não como
  erro.
- Host que passa o próprio `rodar` precisa repassar `aoAdiar` ao `rodarLoop`. Sem isso, a ação não é solta.

## [0.4.6] — 2026-12-24

- Exemplos, comentários e documentos revisados para usar dados neutros. Sem mudança de comportamento.

## [0.4.5]

**Escrita do loop que cai no meio sai como efeito desconhecido, não como falha.** Antes, só o prazo e o cancelamento
levavam essa marca: uma conexão que caía depois do envio aparecia como `FALHOU (confirmado)`, e a escrita podia ser
repetida. A marca vale só para escrita autorizada (`fn.autorizada`). Em qualquer chamada do loop, leitura incluída, mudam o
sinal de cancelamento e a rejeição sem texto.

### Mudado

- **`rodarLoop`: `executar` que rejeita numa escrita autorizada é `efeitoDesconhecido: true`.** A exceção é o erro com
  `falhaConfirmada: true` (nada foi executado). `{ ok: false }` devolvido continua sendo falha confirmada. Quem usa o motor
  direto e rejeita para dizer "não executei" precisa marcar o erro. Leitura não ganha a marca.
- **`executar` do loop no orquestrador** classifica a falha com `efeitoDaFalha`. Falha confirmada: recusa do `can`, texto
  `Erro: Argumentos invalidos para …`, `isError: true` e `ok: false` sem marca. Todo o resto é desconhecido: handler que
  lança, outro texto `Erro:`, código `timeout`, `cancelled` ou `internal`, e retorno que não se reconhece.
- **Marca do host:** um `ok: false` de resultado incerto leva `error.details.efeito_desconhecido: true`.
- **`aoChamada` (fase `fim`) e `operacoes`** levam `efeitoDesconhecido: true` e `erro: "efeito desconhecido — <motivo>"` na
  escrita autorizada que pode ter executado. Antes, `erro` era só o motivo.
- **Bloco `<pre_hidratacao>`:** a linha passa a dizer `EFEITO DESCONHECIDO (<motivo>): a execução foi disparada e a
  confirmação não chegou; …`. Função autorizada nesse estado não tem o manual antecipado no turno.
- **O handler chamado pelo loop recebe sempre o sinal do loop** (`signal` e `abortSignal`: turno e prazo), mesmo que o `ctx`
  do turno traga outro. Handler que respeita o sinal passa a ser interrompido no prazo do loop.

### Adicionado

- **`efeitoDaFalha({ lancou, resultado })`** em `./loop-do-turno`: `'nao_ocorreu'` ou `'desconhecido'`.

### Corrigido

- No prazo do loop, o sinal entregue a `executar` nem sempre era abortado: os dois relógios vencem juntos e, quando o da
  corrida disparava antes, o do sinal era cancelado.
- Rejeição ou exceção sem texto (`reject('')`) saía como sucesso, em escrita e em leitura. Agora sai como falha.

## [0.4.4] — 2026-12-02

**O modelo pode marcar o que usou também no protocolo `nativo`.** No envelope ele declara o uso em `_contribuicoes_usadas`; no
`nativo` não havia como, e o único gesto que contava era pedir o item pelo nome. Campo novo e opcional; sem ele nada muda.

### Adicionado

- **`config.declaracaoDeUso: true | { nome?, descricao? }`** (opcional, `src/declaracao-de-uso.js`). Registra uma função de
  controle (nome padrão `marcar_uso`), anunciada junto das meta-tools, em que o modelo diz quais itens de conhecimento do contexto
  deste turno ele seguiu (`itens`: nomes expostos). A função responde na hora `{ ok, marcados, ignorados? }` (ignorado: não é item,
  fora do contexto do turno, negado pelo `can`). No fecho do turno os marcados entram pelo caminho do `_contribuicoes_usadas`
  (`itensDeclarados`): o item da cauda marcado sobe ao system no turno seguinte. Turno cancelado não conta. A saída do turno ganha
  `declaracaoDeUso: { itens: [refs] }` (só com o campo). Marcar é opcional para o modelo: sem marcar, o item sai pelo despejo e
  volta quando for preciso. Recusa **R20** (`REGRAS.md`): valor inválido, protocolo que não é `nativo`, sem capacidade de
  conhecimento, sem despejo, nome já usado. **Sem o campo o turno é byte a byte o de antes** (nenhum valor de
  `test/compat-sem-conhecimento.snapshot.json` mudou). `test/declaracao-de-uso-no-nativo.test.js` (8 testes). Detalhe:
  `orquestrador/CAPACIDADES.md` §13.6 e `orquestrador/ARCHITECTURE.md` §3.

## [0.4.3] — 2026-12-02

**O host pode informar, ao fim do turno, o que o turno usou.** O item de conhecimento que a semântica traz vai para a cauda e só
sobe ao system se for usado; no protocolo `nativo` o modelo não tem como declarar o uso, e a regra que ele leu e aplicou sumia no
turno seguinte. Campo novo e opcional; sem ele nada muda.

### Adicionado

- **`config.usoInformadoPeloHost: (ctx, turno) => string[] | Promise<string[]>`** (opcional). Lido ao fim do turno, devolve
  referências `<capacidade>` ou `<capacidade>/<item>` que o host sabe que o turno usou. Contam como uso no registro do despejo,
  pelo caminho do que o modelo declara em `_contribuicoes_usadas`: o item que estava na cauda e foi informado sobe ao system no
  turno seguinte. **Por que:** o item trazido pela semântica só sobe se for "usado", e a declaração do modelo só existe no
  protocolo de envelope com `despejo.comportamento`; no protocolo `nativo` (o chat do Ariadne) a regra que o modelo leu e aplicou
  sumia no turno seguinte. Só vale referência que estava ao alcance do modelo no turno (system ou cauda) e que o `can` permite;
  erro, resultado que não é lista e referência desconhecida, fora do alcance ou negada vão para `renderErrors`
  (`ref: 'usoInformadoPeloHost'`) e o turno segue; turno cancelado não lê. Qualquer protocolo; só tem efeito com o despejo ligado.
  **Sem o campo o turno é byte a byte o de antes** (nenhum valor de `test/compat-sem-conhecimento.snapshot.json` mudou).
  Recusa **R19** (`REGRAS.md`) se não for função. Com o despejo ligado, `aoMontar` traz também `cauda` (o que o modelo recebe fora do system neste turno, na forma de
  `capacidadesAcumuladas`), para o host devolver só o que o turno recebeu. `test/uso-informado-pelo-host.test.js` (12 testes). Detalhe:
  `orquestrador/CAPACIDADES.md` §13.6 e `orquestrador/ARCHITECTURE.md` §3.

## [0.4.2] — 2026-12-02

**A capacidade de ação carregada pela chave ou pelo fato conta como em uso para o despejo.** Antes só o conhecimento contava
(`CAPACIDADES.md` §13.6). A capacidade de ação carregada pela chave saía depois de `x` mensagens sem uso do modelo e a chave a
recarregava no turno seguinte: uma ida e volta que reescreve o prefixo do cache a cada ciclo, para um texto que o host disse que
queria. Agora a chave que a carrega a segura: quando a chave sai, o relógio de `x` começa da última vez em que ela a segurou, e o que
a chave trouxe **neste** turno não sai nele (`protecaoDoDespejo`). É a mesma regra do conhecimento, sem opção nova.

### Mudado

- `index.js`: `emUsoPorCarga` deixou de filtrar por capacidade de conhecimento; toda capacidade que a chave ou o fato carregou
  entra (com `ref` nulo, a capacidade inteira). Só tem efeito com o despejo ligado (`usadasDoTurno` e `protecaoDoDespejo` só rodam
  nele): **host sem `cargaPorChave`/`cargaPorFato` ou sem despejo roda byte a byte como na 0.4.1.**
- Valor gravado de compatibilidade que mudou, e só ele: em `test/compat-sem-conhecimento.snapshot.json`, o campo `estado` do `v040`
  das variantes `chavesCauda` e `chavesCaudaVolatil` (carga por chave + despejo com cauda; 18 valores: 3 protocolos x 2 variantes x 3
  pedidos). O registro de uso do despejo, que vai no estado, passa a guardar o `ultimoUso` da capacidade carregada pela chave.
  `system`, mensagens, requisições, retornos, erros e eventos dessas variantes seguem iguais, e os `v030` não foram regravados.

### Adicionado

- `test/carga-por-chave-acao-conta-como-uso.test.js` (6 testes): a capacidade de ação segurada pela chave ou pelo fato não sai sem
  uso; solta, sai só depois de `x`; a que nenhuma chave segura segue saindo.

## [0.4.1] — 2026-11-28

**Capacidade de ação carregada na parte volátil.** Opt-in: host que não declara `capacidadesCarregadas` roda o turno da
0.4.0, byte a byte (`test/compat-sem-conhecimento.test.js` continua passando). O porquê e o desenho estão em
[`orquestrador/CAPACIDADES.md`](./orquestrador/CAPACIDADES.md) §14 e em
[`orquestrador/ARCHITECTURE.md`](./orquestrador/ARCHITECTURE.md) §3 (linha `capacidadesCarregadas`); o que o Igris confere, em
[`MIGRACAO-IGRIS.md`](./MIGRACAO-IGRIS.md) §10.

### Adicionado

- **`config.capacidadesCarregadas: { classe?: 'estavel' | 'volatil', prioridade?: number }`**, no molde do `conhecimento`.
  Com `classe: 'volatil'`, o `<capabilities>` estável fica só com as capacidades de piso, e a capacidade de ação carregada
  (por `cargaPorChave`, por `cargaPorFato`, por ranking semântico ou por `load_capability` do modelo) vai para uma seção
  própria, depois do corte do system (`separarSystemVolatil`), com a mesma marcação `<capability name="…">`. Dois jobs com
  chaves diferentes passam a ter a mensagem estável (`sys`) idêntica, e o cache de prompt entre eles volta a valer. Só a posição
  e a classe mudam: funções, `can`, despejo, acumulado entre turnos (append-only), índice de capacidades e retornos de
  `aoMontar` são os mesmos. Padrão `classe: 'estavel'` (o comportamento de antes); `prioridade` padrão
  `prioridadeDasCapacidades + 0.75`, só vale com `'volatil'`.
- **Módulo** `orquestrador/src/capacidades-carregadas.js` (`normalizarCapacidadesCarregadas`,
  `validarConfigDeCapacidadesCarregadas`, `avisosDeClasseDasCapacidadesCarregadas`); o prompt-builder ganha a opção
  `capacidadesCarregadas` (`{ piso, prioridade, classe }`).

### Recusas novas de montagem (só para quem usa o campo)

- **R18:** `capacidadesCarregadas` que não é objeto, classe fora de `'estavel'`/`'volatil'`, prioridade que não é número e,
  com `'volatil'`, empate de prioridade com o bloco de capacidades, com os blocos do conhecimento ou com contribuição de piso
  estável do host. `'volatil'` em layout que não é `agrupado` lança na criação do orquestrador.
- **Aviso S-1** (`console.warn`): bloco declarado estável que fica depois da seção volátil vira volátil de fato.

## [0.4.0] — 2026-11-28

**Capacidade de conhecimento.** Um terceiro tipo de capacidade, ao lado da de ação: texto que o modelo lê e não executa
(padrões de tela, formato de relatório, documentação de componente), com um texto-base e **itens** que entram fixos, por
chave, por fato, pela semântica ou a pedido, e saem pelo despejo. Tudo é opt-in: **host que não declara
`tipo: 'conhecimento'` nem os campos novos roda o turno da 0.3.0, byte a byte, com duas exceções: a DA2 (em "Mudado") e a
correção do `can` (em "Corrigido", só para quem tem `can` negando algo)**. O porquê
de cada peça está em [`orquestrador/CAPACIDADES.md`](./orquestrador/CAPACIDADES.md) §13 e em
[`orquestrador/ARCHITECTURE.md`](./orquestrador/ARCHITECTURE.md) §3; o guia de adoção para o Igris, em
[`MIGRACAO-IGRIS.md`](./MIGRACAO-IGRIS.md) §9.

### Adicionado

- **Capacidade de conhecimento** (`tipo: 'conhecimento'`, `itens: [{ id, titulo?, resumo, texto, semanticText?, exemplos?,
  fixo?, requires? }]`, `instrucoes` como texto-base). O item é registrado no Kairos como uma função sem execução, então
  ganha nota própria, hidratação, `load_capability` e estado de sessão sem mudar o Kairos. `fixo` é `false` por padrão,
  também em capacidade de piso. Executar um item devolve `{ erro: 'item_de_conhecimento', mensagem }`.
- **Pedido pelo `load_capability`**: o item pelo nome (traz o texto-base uma vez e os itens fixos) e a capacidade pelo id
  (texto-base, fixos e a lista dos outros). Item inexistente lista os da capacidade. `can`/`requires` valem na capacidade e
  no item, em todo caminho que devolve texto.
- **Bloco próprio no system** (`<knowledge>`, tags em `nomes.conhecimento` e `nomes.itemDeConhecimento`): seção estável para
  os guias de piso (texto-base e fixos) e seção volátil para os carregados, depois do corte estável; itens na ordem
  declarada. **Índice de conhecimento** (`<knowledge_index>`): uma linha por item não fixo, calculado uma vez, dentro do
  prefixo estável, independente de `indiceDeCapacidades`.
- **Lugar e classe de cada bloco são do host** (`config.conhecimento`): `prioridade`, `prioridadeDoPiso`,
  `prioridadeDoIndice`, `classe`, `classeDoPiso`, `classeDoIndice`, `cabecalhoDoIndice`. Padrões: índice a
  `prioridadeDasCapacidades − 0,4` (estável), guias de piso `+ 0,25` (estável), guias carregados `+ 0,5` (volátil).
- **Carga por chave e por fato**: `cargaPorChave` aceita `<capacidade>/<item>`; novo `config.cargaPorFato(ctx)` devolve
  as referências que o host chama de fato neste turno (erro vai para `renderErrors`, sem derrubar o turno). `aoMontar` e
  o retorno trazem `cargaPorFato`.
- **Tetos por tipo**: função por contagem (`limiteDeTools`), item da semântica por tamanho (`conhecimento.tetoSemantico`,
  padrão 8000 caracteres, `0` = nenhum item pela semântica). Fixo e determinado (chave, fato, pedido) não contam. O Kairos
  recebe a soma e a fábrica reaplica cada teto. `aoMontar` ganha `conhecimento: { itensCortados, funcoesCortadas }`.
- **Cauda e cartão com itens**: o item da cauda sai em `<item>` com legenda própria (`LEGENDA_CAUDA_COM_ITENS`, exportada por
  `despejo/cauda`); o cartão da capacidade de conhecimento candidata mostra `Itens sugeridos` e nunca a lista inteira
  (`conteudoComItensSugeridos`, `legendaDoCartao(formato, { temConhecimento })`).
- **Uso e despejo por item**: o item sem uso há mais de `x` mensagens sai sozinho (a capacidade fica com o texto-base e os
  fixos); chave, fato, pedido e declaração em `_contribuicoes_usadas` contam como uso (`comportamento.itensDeclarados`).
- **Decisor e calibração**: a fábrica marca o item em `meta.conhecimento` no refinador de `tool` do host, e o decisor
  pergunta "o texto vai ser necessário?" (`perguntaDeItem`, exportada por `decisoes/refinadores`); a calibração conta os
  exemplos dos itens à parte (`exemplosDosItens`, `resumo.exemplosDeItens`).
- **Subpath novo** `@okds/agent-factory/conhecimento` (`ehConhecimento`, `validarConhecimento`,
  `validarNomesDeConhecimento`, `itemParaTool`, `recusaDeItem`, `refsDeConhecimento`).

### Recusas novas de montagem (só para quem usa o campo)

- **R12:** capacidade de conhecimento mal formada (`tipo` inválido, com `tools`, `itens` em capacidade de ação, sem
  texto-base e sem item).
- **R13:** item inválido (`id` fora do padrão, com `__` ou repetido; `resumo` vazio ou com quebra de linha; `texto`
  inválido; `fixo` que não é booleano; `titulo`, `semanticText`, `exemplos` e `requires` fora do formato; nome exposto
  acima de 64 caracteres).
- **R14:** `cargaPorChave` aponta item que não existe, ou item de capacidade de ação.
- **R15:** `config.conhecimento` ou `cargaPorFato` fora do domínio (inclui o empate de prioridade entre os blocos).
- **R16:** `conhecimento` ou `cargaPorFato` sem nenhuma capacidade de conhecimento.
- **R17:** id de capacidade de conhecimento igual ao nome exposto de função ou de item.
- Os layouts `diario` e `lista-fixa` **recusam** capacidade de conhecimento (só o `agrupado` a trata).

### Mudado

- **O que a chave carrega conta como "no system" no mesmo turno, também para capacidade de ação (decisão DA2).** Com a
  cauda ligada, a capacidade carregada por `cargaPorChave` ia para `<manuais_do_turno>` (a mensagem do turno, fora do
  prefixo de cache) e só entrava no system no turno seguinte; agora as instruções, o índice e as funções `fixa` dela
  entram direto no system. Função que só a semântica hidratou continua indo para a cauda. **Só muda para quem usa
  `cargaPorChave` com `despejo.cauda`**, e o texto passa de lugar (system, mensagens, requisições e estado de sessão mudam;
  retornos de ferramenta, erros e eventos não). `test/compat-sem-conhecimento.test.js` guarda os dois valores
  (`v030` e `v040`) dessas variantes e prova que os demais 45 casos ficaram iguais à 0.3.0.

### Corrigido (revisão da Fase 2)

- **Segurança: o `can` do host vale na carga por chave e no "sobe junto", também para capacidade de ação.** A carga por
  chave de uma capacidade de ação não conferia `requires`, e o "sobe junto" da cauda só filtrava conhecimento: o manual da
  função `fixa` que o `can` negava (pelo `requires` da capacidade ou da função) chegava ao system, e dali ao estado de
  sessão e ao turno seguinte. Agora a capacidade negada não é promovida, o que o host nega não sobe junto (turno e estado)
  e o contrato que o estado traz de um turno anterior passa pelo mesmo gate (`funcaoNegadaPeloHost`). **Muda os bytes só
  de quem tem `can` negando algo que estava carregado**; o host que não nega nada fica igual (o snapshot
  `compat-sem-conhecimento` não mudou). A mesma fuga existia na 0.3.0 quando o estado de sessão já trazia a capacidade
  carregada; fechou junto.

- **Tetos por tipo: a fábrica não reordena mais as funções pela nota crua (B2).** Com conhecimento no catálogo, o teto de
  função cortava pela nota do `explain`; sem refinador de `tool` o Kairos não estampa nota (contrato dele) e a ordem do
  provider decidia, e com refinador a reordenação desfazia a escolha do refinador. Agora o corte é na ordem que o Kairos
  entregou. Sem refinador do host e com item não fixo, a fábrica registra um refinador de `tool` **neutro** (devolve a
  proposta do Kairos), o Kairos entrega na ordem da nota e a fábrica devolve a lista na ordem do host sem conhecimento.
  O refinador do host vê das funções o mesmo que veria sem conhecimento (ver B, na revisão 2, abaixo). Resultado: o conjunto e
  a ordem das funções hidratadas com `limiteDeTools = L` são os do mesmo host sem conhecimento, nos três protocolos, sem
  refinador do host e com ele. **Custo:** com o neutro o Kairos pontua as funções das capacidades candidatas (até 8) a cada turno. O neutro não
  aparece em `refino`. O item cortado e a função cortada ganham `reason` no `explain` (`teto semântico` e `orçamento`).
  `aplicarTetosPorTipo` deixou de receber `notaPorRef`.

- **`cargaPorFato` com valor que não serializa (BigInt, objeto circular, objeto sem protótipo) não derruba mais o turno (M1):**
  a mensagem de erro da referência cai em `String(ref)` e, por fim, num marcador; o erro vai para `renderErrors`.

- **Cartão: o que o host nega sai antes do corte em 5 sugestões (M3).** `funcoesSugeridasDaCapacidade` ganhou o 4º
  parâmetro `permitida`; antes o filtro vinha depois do corte e podia deixar o cartão sem sugestão.

- **Removido `capacidadesDaCarga` (`orquestrador/src/carga-por-chave.js`, M4):** não tinha chamador desde que a carga passou a
  ser calculada por `resolverCarga` (chave e fato juntos). Não fazia parte do contrato público (o snapshot não mudou).

### Corrigido (revisão 2 da Fase 2)

- **Segurança: o `can` do host vale para o nome que o modelo pede e para o que já está no system (A); o loop do Jev e o acompanhante estão no item seguinte.** O Kairos só confere o
  `requires` da **função**: com o `requires` da **capacidade** negado, `load_capability` devolvia as instruções e o manual e
  `call_capability` **executava** a função; nos protocolos envelope e fence a chamada direta pelo nome não conferia `requires`
  nenhum. Agora a capacidade ou a função que o `can` nega não se carrega (texto vazio, o mesmo que o Kairos devolve para o nome
  que recusa por permissão), não executa (`call_capability` responde `permissão negada para <ref>`, como o dispatcher do
  Kairos) e não conta como uso; vale nos três protocolos e para as formas de nome que o Kairos aceita (ref, nome exposto,
  chave). E o que o `can` nega **sai do system acumulado** no turno seguinte (permissão revogada no meio da sessão: cartão,
  instruções, índice e manual), em vez de ficar até o fim da sessão. A mesma fuga existia na `0.3.0`. **Muda os bytes só de
  quem tem `can` negando algo**; `compat-sem-conhecimento` não mudou.
- **Segurança: o `can` do host vale no loop do Jev e no acompanhante.** O espaço do loop trazia a função e a capacidade que o `can` nega: o Jev executava a função negada (também pela `intencaoAnterior`, inclusive intenção de um turno em que o `can` liberava e agora está revogado) e o modelo lia o manual dela; e, sem loop, a função negada que entra como acompanhante (`acompanha` ou `view.exibir: 'auto'`) de uma função liberada hidratada tinha o manual completo no system. Agora o espaço do loop só tem o que o `can` permite, `executar` recusa a negada com `permissão negada` (segunda barreira), a intenção e o conjunto de manuais (loop, acompanhantes e "sobe junto") passam por `funcaoNegadaPeloHost`. Existia na `0.3.0`. **Muda os bytes só de quem tem `can` negando algo**; `compat-sem-conhecimento`, `contrato` e `pureza` seguem verdes e o snapshot não mudou. Fora do alcance desta correção: o array `tools` da requisição nos protocolos envelope e fence lista nome e descrição curta de toda tool registrada, inclusive a negada (a chamada é barrada na execução); isso vem da `0.3.0` e não é manual.
- **O refinador de `tool` escolhe as mesmas funções com e sem conhecimento no catálogo (B).** O item ocupava posição e vaga no
  que o refinador via, e o `refinadorDeFuncoes` do Jev contava item e função juntos em `maxFull` e em `enviar`. Agora o
  refinador do host recebe as funções **primeiro**, com as posições contadas como se o item não existisse, `caps` sem a parte
  do item e o item **depois**; o do Jev conta só funções em `maxFull` e em `enviar` (o item tem o teto por tamanho, da
  fábrica; `criarRefinadorJev` ganhou `tetos.contam`). Provado com três capacidades de função de notas próximas e uma de
  conhecimento, nos três protocolos e L de 1 a 6, para o refinador neutro, o que promove candidata, o **posicional** ("os dois
  primeiros") e o do Jev com `maxFull` 2 e 4: conjunto e ordem das funções iguais em todos (`conhecimento-funcoes-iguais`).
  Quem decide pela posição também fica igual; a escolha só difere se o refinador decidir **por item** (o que ele faz com o
  item é dele).
- **`refino` e `explain` não contam como mudança do refinador o rebaixamento que a fábrica faz (C).** As funções além de
  `limiteDeTools` voltam a candidatas antes de o refinador ver a lista, mas o `explain` as mostrava propostas como `full` e
  finais como `candidate`, e o `refino.porAnel.tool.mudancas` as registrava. Agora o `proposedTier` delas é `candidate`.
- **O refinador neutro da fábrica não aparece nos eventos que o host observa (D).** `eventosDoKairos` (no `aoMontar` e no
  retorno) não traz o `refiner.applied`/`refiner.fallback` do anel `tool` quando o refinador é o neutro. **Fica à mostra, por
  desenho:** o `explain` do anel `tool` ganha `scores`, `tier`, `proposedTier` e entradas das candidatas (o Kairos só estampa
  nota no ramo "com refinador"; o cartão sugerido lê o mesmo `explain`), o caso de treino (`aoRegistrarCaso`) herda essas
  notas e o `can` do host é chamado mais vezes. É informação a mais, não mudança de escolha.

### Atenção

- Em `0.x` o `^` não atravessa minor: o host que estava em `^0.3.0` precisa trocar para `^0.4.0`.
- O **Igris** usa `layoutDasCapacidades: 'lista-fixa'`, que recusa capacidade de conhecimento. Para adotar o tipo ele precisa
  de uma decisão (`MIGRACAO-IGRIS.md` §9); até lá a `0.4.0` não o afeta, salvo a DA2 se ele usar `cargaPorChave` com cauda
  (hoje não usa).
- O snapshot do contrato público ganhou `./conhecimento` e os exports `LEGENDA_CAUDA_COM_ITENS`, `perguntaDeItem` e
  `exemplosDosItens`.
- Peer dependencies: `@okds/kairos` `>=0.840.261021 <0.842.0`, `genos-orchestrator` `^0.3.12` (não mudaram).

## [0.3.0] — 2026-11-27

Peças que estavam coladas no Igris e as que o Ariadne precisa (índice, carga por chave, corte de função, fiação do
decisor, teto do system, registro de casos). **Host que não declara os campos novos não muda: o turno é o da 0.2.5.**
Cada campo é opt-in e nenhum lê `process.env`: o host lê o ambiente e entrega objeto. O porquê de cada campo está em
[`orquestrador/ARCHITECTURE.md`](./orquestrador/ARCHITECTURE.md) §3.

### Adicionado

- **Índice de capacidades** (`config.indiceDeCapacidades`, `true` ou `{ cabecalho?, prioridade? }`): bloco
  `<capability_index>` no system estável, uma linha por capacidade fora do piso com o nome exato de cada função (só a
  primeira frase da `descricao`). Texto calculado uma vez, na montagem. Subpath novo
  `@okds/agent-factory/indice-de-capacidades` (`renderizarIndiceDeCapacidades`, `cabecalhoDoIndice`,
  `contribuicaoDoIndiceDeCapacidades`, `foraDoPisoComFuncao`).
- **Carga por chave** (`config.cargaPorChave`, mapa `chave → [ids de capacidade]`): as capacidades das chaves do
  turno entram carregadas, pelo mesmo caminho do `carregar` das fontes, sem depender do ranking. Exige `chaves` e
  `catalogoDeChaves`. `aoMontar` e o retorno trazem `cargaPorChave`; o que a chave carregou não entra em
  `promocoes.fontes`.
- **Corte de função** (`config.corteDeFuncao`, `{ carregada?, semanticasDoPiso?, ativo? }`): a fábrica embrulha o
  refinador do anel `tool`; `full` que não passa vira `candidate`. `carregada` corta manual novo em capacidade que já
  estava no prompt; `semanticasDoPiso` corta as funções semânticas de capacidade que mistura piso e relevância. A
  fábrica não exclui capacidade nenhuma por padrão (`carregada.excluir: []`): o host declara. O retorno e o
  `aoMontar` trazem `corteDeFuncao` (as decisões do turno).
- **Fiação do decisor e seleção local**, subpaths `@okds/agent-factory/decisoes/refinadores-do-turno`
  (`refinadoresDoTurno`, `normalizarRefino`, `REFINO_PADRAO`, `comTardias`) e `@okds/agent-factory/decisoes/selecao`
  (`criarSelecaoLocal`, `configDaSelecao`, `registrarCatalogoSemantico`, `serializarSelecao` e o estado por
  `dataDir`). Portados do `refinadores.js` e do `selecao.js` do Igris com config por objeto, `dataDir`,
  `limiaresDoModelo` e `embedder` por parâmetro.
- **Teto por tamanho do system** (`config.tetoDoSystem: { chars }`): acima do teto, `renderErrors` ganha
  `{ ref: 'teto-do-system', error }` e `aoEvento` recebe `{ tipo: 'fabrica:teto-do-system', turno, tamanho, teto }`.
  É aviso: o turno completa.
- **Registro de casos para treino** (`config.aoRegistrarCaso(caso, insumos)` e `config.dadosDoCaso(ctx)`): no fecho de
  cada turno não trivial a fábrica monta o caso com `montarCaso` e o entrega ao gancho, sem aguardar. Erro síncrono vai
  a `renderErrors`; rejeição tardia também sai por `aoEvento({ tipo: 'fabrica:registro-de-casos', erro })`.

### Recusas novas de montagem (só para quem liga o campo)

- **R9:** `indiceDeCapacidades` ligado sem nenhuma capacidade fora do piso com função.
- **R10:** `cargaPorChave` com chave fora de `catalogoDeChaves`, id de capacidade desconhecido, lista vazia, mapa sem
  `catalogoDeChaves` ou sem `chaves`.
- **R11:** `corteDeFuncao` com valor fora do domínio (cabeça e cortes fora de 0..1, `z` ≤ 0, inteiros < 1, lista que
  não é lista, `campo` desconhecido), campo vazio (sem `carregada` nem `semanticasDoPiso`), ou capacidade/função que
  não existem em `config.capacidades`. Corte `0` explícito é aceito, como no Igris.
- **Teto:** `tetoDoSystem` com `chars` que não é inteiro maior que 0.

### Atenção

- Host sem nenhum campo novo: turno igual ao da 0.2.5.
- O evento do teto usa `.tipo` (a convenção dos diagnósticos da fábrica, ao lado de `fabrica:catalogo-mudo`), não
  `.type`, que é dos eventos do genos. Quem ouve `aoEvento` e testa `.type` não vê este evento.
- `normalizarCorte` lança em vez de avisar e seguir no padrão (o Igris avisava porque lia variável de ambiente).
- `_limparSelecaoParaTestes` e `_memoDeDerivacoesParaTestes` (em `decisoes/selecao`) existem só para teste: o
  snapshot do contrato as lista por serem exports, mas não dependa delas fora de teste.
- Em `0.x` o `^` não atravessa minor: o host que estava em `^0.2.5` precisa trocar para `^0.3.0`.

## [0.2.5] — 2026-11-27

Contribuição por chave. **Host que não declara chaves não muda.**

### Adicionado

- `contribuicoes[].chaves` (só em `floor: true`): a contribuição entra só quando o turno traz uma das chaves; sem o
  campo, é base e entra sempre. É volátil por definição (dispensa `volatil`): relida a cada turno, inclusive no
  trivial, e retirada do prompt acumulado quando a chave sai.
- `config.chaves(ctx)`: as chaves do trabalho do turno. Sem a função, o turno tem todas as chaves. Se lançar, o
  turno segue só com a base e o erro vai para `renderErrors`. Memoizado pelo objeto `ctx`.
- `config.catalogoDeChaves`: chave de contribuição fora dele é recusa de montagem; chave do turno fora dele é
  ignorada e registrada em `renderErrors`.
- `config.semanticaSemChave` (opt-in): contribuição com chave que não bateu e tem `semanticText` vira item de
  conversa `chave/<kind>/<origem>.<id>`.
- `config.limiaresDeConversa` (`{ include, candidate }`): cortes do canal de conversa do kairos.
- `aoMontar` publica `chaves: { doTurno, entraram, ficaram }` quando o host usa chaves.

### Recusas novas de montagem (só para quem declara chaves)

- contribuição com `chaves` sem `priority` ou com a prioridade do bloco de capacidades; empate de `priority` entre
  pisos do mesmo nível (decimal vale: 51.01, 51.02); com `semanticaSemChave`, `kind` vazio ou ref derivado repetido.

### Atenção

- Pôr `chaves` numa contribuição que era `volatil: false` muda a posição dela no system (passa para a parte
  volátil), e com isso o prefixo de cache.

## [0.2.4] — 2026-11-25

Leva à linha 0.2.x as mudanças da 0.1.1 (ramo `release/0.1.x`).

### Adicionado

- `config.cartaoSugerido`: `completo` (padrão, o card de sempre) | `funcoesSugeridas` (só os nomes das funções
  que o anel `tool` marcou para o turno, até 5, pela nota) | `nenhum` (sem card de candidata). A legenda de
  `candidatos` acompanha o formato, salvo se o host passar a sua. Cards de capacidade já carregada que voltam com a
  cauda ficam sempre completos (`1365060`, `fa1a2db`).
- `config.idsDeclaradosNoTurno(ctx)`: consulta feita pelo loop do Jev entra na oferta de `_contribuicoes_usadas`
  como tipo `funcao`; oferecida E declarada pelo modelo, conta como uso no fecho do despejo (sobe para o contexto
  fixo). Turno cancelado não promove. `comportamento.funcoesDeclaradas` só aparece quando há declaração; a operação
  do Jev ganha `ref` (`83c5dc9`, `50d6044`).

### Atenção para hosts sem índice próprio de capacidades

- Com `nenhum` (ou com a legenda de `funcoesSugeridas`), a candidata só é achável pelo índice; o índice interno do
  orquestrador lista só `tools.conscious`. O Igris tem índice próprio com todas as capacidades.

## [0.2.3] — 2026-11-16

### Corrigido

- **No protocolo nativo, a função do catálogo COM manual pode ser chamada pelo nome, como no envelope.** A orientação de
  `mensagemDeToolDesconhecida` (0.1) ensinava `call_capability`, mas a volta não sumiu: no chat do Ariadne o modelo
  chamou `codigo__ler_codigo` direto no primeiro turno de toda conversa com o manual no prompt (4 de 4 de 2026-10-29 a
  2026-11-14), e a pessoa via um erro vermelho antes de o turno se corrigir. O Igris não tinha o problema porque no
  envelope o nome é a porta. Agora a fábrica embrulha o provider do turno (`provedorComAtalhoDoCatalogo`, export novo de
  `.`) e troca, na resposta, a chamada pelo nome do catálogo (nome exposto ou sinônimo cru) por
  `call_capability({ ref, args })` — **só se a função tem manual** (no prompt, na cauda ou carregado antes, no turno: a
  mesma guarda do envelope). A troca acontece antes de o genos executar e gravar o histórico, então eventos,
  `nativeToolCalls`, `<turn_operations>` e `aoChamada` continuam vendo só `call_capability`; o kairos confere escopo,
  permissão e argumentos como em qualquer chamada; e a lista nativa segue com as três meta-tools (o cache
  do prefixo não muda). Vale para `generate` e para o `response.completed` do `stream`; nunca para nome registrado
  como função nativa. Diferença do envelope: a conferência é na chegada da resposta, então carregar e chamar no
  MESMO lote é recusado (lá passa, porque a guarda roda na execução). Envelope e fence não mudam.

### Mudado

- **`mensagemDeToolDesconhecida(toolName, nomesDoCatalogo?)`** ganhou o segundo argumento e textos novos. Função do
  catálogo que chega a ela é a que ficou sem manual: o texto manda carregar com `load_capability` pela `ref`. Nome com
  `__` fora do catálogo: diz que não existe e aponta `search_capabilities`. Sem o mapa, todo nome com `__` cai no
  segundo caso (antes o texto mandava usar `call_capability` com o próprio nome).

## [0.2.2] — 2026-11-04

### Adicionado

- **`separarSystemVolatil`** (opção de `criarOrquestrador` e de `criarConstrutorDePrompt`, padrão `false`): o system sai em
  DUAS mensagens `developer` — `id: 'sys'` com tudo até antes da primeira seção volátil e `id: 'sys-volatil'` dali em diante. É
  volátil a primeira seção que vem de um piso declarado `volatil: true` (o `montar` ganhou `refsVolateis`, que a fábrica preenche
  com `contribuicoes[].volatil` e `config.refsVolateis(ctx)`) ou o nível dinâmico (`system:dynamic`, volátil por definição).
  Para o cache de prompt entre execuções: com o system num bloco só, a marca de cache do provider ficava depois de um
  final que muda a cada job (worktree, tentativa, mensagem), e o prefixo igual dos jobs nunca era reaproveitado. Com a
  fronteira, o host marca o primeiro bloco. `system` e `secoes` do payload e do `aoMontar` seguem inteiros; a junção das duas
  mensagens com dois LF dá exatamente os bytes de `system` (testado). Sem seção volátil, ou com a volátil abrindo o
  system (nada estável antes), sai uma mensagem só, idêntica a quando a opção está desligada. Com a opção desligada nada
  muda. O genos repassa as duas mensagens ao provider em ordem, antes do histórico e do pedido; quem lê `mensagens` do
  payload e supunha uma só mensagem `developer` deve olhar `id` (`sys` / `sys-volatil`).

## [0.2.1] — 2026-11-03

### Corrigido

- **Registro de operações do turno marcava `ok` a função que devolve recusa sem lançar.** O genos emite
  `tool.completed` sempre que o handler retorna (o evento não traz o retorno), e o dispatcher do kairos
  devolve `{ ok: true, result }` mesmo quando o handler devolve `{ ok: false }`. Resultado: `operacoes`, o
  bloco `<turn_operations>` e o `aoChamada` (`fase: 'fim'`) diziam `ok`/`resultado: ok` para uma recusa
  (caso medido: `pipeline__abrir_pedido` recusado por falta de autorização, registrado como `ok`). Agora o
  retorno de cada chamada é observado (por fora do `decorarTool`) e passa por `falhaDoResultado` — a mesma
  regra do loop do Jev, sem segunda heurística; pela meta-tool `call_capability` o retorno é desembrulhado do
  envelope do dispatcher (`result`) antes. A falha sai com `ok: false` e o motivo em `erro`, cortado em
  300 caracteres (entra no bloco e no histórico de todo turno seguinte). Handler de sucesso segue `ok`.
- **`falhaDoResultado` lê mais formas de motivo.** Além de `error` e `reason`, agora `erro`, `mensagem`, `message`, `motivo`
  (primeira string encontrada, no objeto ou aninhada) e `code` como último recurso; `{ ok: false, faltas }` segue
  sem texto (`ok: false`). Retorno MCP `{ isError: true, content }` também é falha: vale o primeiro item de texto do `content`; se for
  JSON com motivo (`{"ok":false,"error":{"message":"…"}}`), o motivo do JSON; senão, o texto. Vale para o loop do Jev também, que usa a mesma função.
- **Linha do kairos no `load_capability`.** Quando o kairos terminar o retorno com `Para executar: call_capability, com ref = o nome do cabeçalho (##) e args = os parâmetros.`, a fábrica ajusta por protocolo: no nativo
  (`registraCapacidades === false`) acrescenta "Não chame pelo nome direto."; em envelope/fence remove a linha (lá o
  nome direto é a porta). Testado com a linha real do kairos `0.841.261103` (devDependency subida de `^0.841.261021`) em nativo, envelope e fence.

### Adicionado

- **`aoChamada` (`fase: 'fim'`) ganha o campo aditivo `desfecho`**: `'concluiu'`, `'recusa'` (o handler devolveu a
  recusa) ou `'lancou'` (exceção, `tool.failed`). Os campos atuais não mudam, mas `ok: false` agora também vale
  para recusa devolvida: host que lia `ok === false` como "lançou" (ex.: `tool_threw`) deve olhar `desfecho`.

### Comportamento que muda por consequência

- Função recusada deixa de contar como "usada" no registro de uso do despejo (`usosDoTurno` ignora `!op.ok`) e
  `consultasDoTurnoDe` (apoio) passa a devolver `ok: false` para consulta recusada.

### Pendências

- `recusaSemManual` (`manual_nao_carregado`, devolve `{ erro, mensagem }` sem `ok: false`) segue `ok` no
  histórico e em `aoChamada`; só o conjunto `recusadas` a distingue (para o registro de uso). Tornar essa recusa
  uma falha do registro é decisão de comportamento, fora desta versão.

## [0.2.0] — 2026-11-01

### Adicionado

- **`mecanicaNoCatalogo`** (opção de `criarOrquestrador` e de `criarConstrutorDePrompt`, padrão `false`):
  porta do Ariadne `fc2457a8` + `b7bec589`. A mecânica de chamada sai do topo do system e vive no
  bloco de capacidades, escrita pela estratégia de protocolo; no `nativo` o manual sai como
  `<function ref="…">` e não há seção de protocolo (a legenda ensina `call_capability`/`load_capability`);
  o registro de operações do turno sai em forma neutra (`Operação executada | referência: … |
  argumentos: … | resultado: …`). Só no layout `agrupado` (outro layout é recusado na montagem).
  Desligada, o prompt é byte a byte o de antes — o Igris não muda. Teste: `orquestrador/test/mecanica-no-catalogo.test.js`.

## [0.1.0] — 2026-10-31

Primeira versão: a fábrica do Igris como biblioteca própria.

### Adicionado

- **Cópia literal** da fábrica de `igris@430d2c9` (`313a67a`): `orquestrador/` ← `packages/orchestrator`
  (sem `bancada/`, `SINCRONIA.md`), `decisoes/` ← `packages/decisions` (sem `eval/` e sem as CLIs
  `treino/*.mjs`; fica `treino/lib/`). Os testes de D9 não vieram (ver `ORIGEM.md`). Ver `ORIGEM.md`.
- **`apoio/`** (`8ea5198`): peças puras do host — `continuidade`, `intencao`, `consultas-anteriores`,
  `chaveDasCapacidades`, `conversa`, `valores-do-registro`, `pista-contexto` (subpaths `./apoio/<peça>`).
- **Genericização** (padrão neutro + parâmetro; o Igris passa o valor de antes):
  - `protocoloOpts.prefixoDoEnvelope` e `schemasDoEnvelope(prefixo)` (`a7353d3`).
  - `criarProvedorDeCliente({ modoBancada, chaveDeBancada, consumer, xTitle })`, `xTitle` em
    `criarCliente`, `embedderDoRoteamento({ resolver })`, `raizPowers` em `extrairCasos` /
    `pisoIncondicional` / `criarServicoDeTreino`, `dirCache` em `criarServicoDeTreino` (`2c7d258`).
- **Portes do Ariadne** (genéricos, com teste que falha antes): `config.pricingResolver` (`c45d15d`),
  `config.provider(ctx)` (`fac102d`), tool de catálogo chamada pelo nome ensina `call_capability` no
  protocolo nativo — `mensagemDeToolDesconhecida` (`c52b2b4`), `removerBlocosDeOperacoes` e
  `NOMES_PADRAO` exportados de `prompt-builder` (`af11bb5`).
- `config.genos`: opções extras para o `createOrchestrator` do genos; as da fábrica vencem (`355b9a3`).
- `test/contrato.test.js` (congela os 52 subpaths e os nomes exportados) e `test/pureza.test.js`
  (falha com `@igris/`, `IGRIS_` em código ou import relativo para fora do pacote) (`116b2c6`).
- Subpaths para o código que fica no Igris: `./decisoes/{args,conferencia,conferencia-texto,linha-sinal,sombra}`
  e `./despejo/{config,registro-de-uso,conta,despejar,cauda,aviso,costura}`.
- `perfilAgenteLlm` e `perfilShadowLoop` aceitam `prefixoDoEnvelope` na entrada (vai para
  `protocoloOpts.prefixoDoEnvelope`; sem ele, nome neutro).
- `instrucoesNextTool(assistente)` (`./decisoes/perguntas`, export novo) e a opção `assistente` em
  `montarPerguntas`/`decidir`: o texto do `next_tool` deixa de dizer "Igris" (padrão neutro:
  `assistente pessoal`); o Igris passa `'assistente pessoal Igris'` e recebe o texto de antes, byte a byte.
  `INSTRUCOES_NEXT_TOOL` continua exportado, agora com o texto neutro.
- `test/pureza.test.js` cobre também `process['env']`/`process?.env`, desestruturação de `process.env`
  (`const { env } = process`), `new URL('…', import.meta.url)` e `createRequire(…)(…)` que saiam da
  raiz do pacote.
- `README.md`, `ORIGEM.md`, `MIGRACAO-IGRIS.md`, `docs/pendencias/2026-10-31-criacao.md`.

### Alterado

- `nomeExposto` delega a `exposedName` de `@okds/kairos/core/names`; nome prefixado com mais de 64
  caracteres lança já em `nomeExposto` (`209fe07`).
- `refino.test.js` lê a versão do kairos pelo pacote resolvido, não por caminho fixo.
- `@okds/kairos` (`>=0.840.261021 <0.842.0` — a 0.841 só muda o `call_capability` do bridge; o consumidor escolhe) e `genos-orchestrator` (`^0.3.12`) são `peerDependencies`
  (semver, porque o pnpm recusa URL git em peer) e `devDependencies` (URL git); `zod` é dependência.

### Quebras em relação a `@igris/orchestrator` e `@igris/decisions`

- **Nomes de pacote e subpaths:** `@igris/orchestrator[/x]` → `@okds/agent-factory[/x]`;
  `@igris/decisions[/x]` → `@okds/agent-factory/decisoes[/x]`. `@igris/orchestrator/bancada` saiu.
- **Nome do schema do envelope:** o padrão deixa de ser `igris_envelope*` e passa a `envelope*`;
  para os bytes do Igris, `protocoloOpts: { prefixoDoEnvelope: 'igris' }` — inclusive depois dos
  perfis `perfilAgenteLlm`/`perfilShadowLoop`, que repassam o prefixo recebido na `entrada`
  (`prefixoDoEnvelope`). As constantes `SCHEMA_*` têm nome neutro; o nome do Igris vem de
  `schemasDoEnvelope('igris')`.
- **`consumer` obrigatório** em `criarClienteDoGateway` e `criarProvedorDeCliente` (era `'module:executor'`).
- **Fim da leitura de `process.env`** em `criarProvedorDeCliente`: `IGRIS_TEST`, `NODE_ENV`,
  `IGRIS_DECISOES_BANCADA`, `IGRIS_DECISOES_CHAVE` viram `modoBancada`/`chaveDeBancada`, lidos pelo host.
- **`X-Title`** padrão `'agent-factory'` (era `'igris-decisions'`): `xTitle`.
- **`raizPowers` obrigatório** em `extrairCasos`, `pisoIncondicional` e `criarServicoDeTreino`;
  `RAIZ_POWERS_PADRAO` deixou de ser exportado. `criarServicoDeTreino` com o extrator padrão sem
  `raizPowers` lança já na criação (`TypeError`), não só no primeiro `treinar()`.
- **`embedderDoRoteamento({ resolver })` obrigatório**: some o import dinâmico de `@igris/embeddings`.
- **Cache de embeddings do treino:** `<dataDir>/agent-factory/cache` (era `<dataDir>/igris/cache`);
  `dirCache` devolve o do Igris.
- **Peças de apoio** deixam de ser relativas ao executor (`./conversa.js` → `@okds/agent-factory/apoio/conversa`).
- **Histórico da conversa** (comportamento): o `<turn_operations>…</turn_operations>` completo imitado
  pelo modelo é removido antes de costurar o bloco da plataforma. Só blocos completos: abertura sem
  fechamento (inclusive a tag citada em prosa) mantém o texto intacto — o porte do Ariadne `7d5e76e5`
  descartava o resto da resposta.
- **Nome da tag de operações:** `nomes.operacoes` explicitamente `undefined` cai no padrão
  (`turn_operations`) no construtor de prompt (antes virava a tag `<undefined>`), e o histórico remove
  com o mesmo nome efetivo que o construtor usa (`construtor.removerOperacoes`).
- **Tool desconhecida no protocolo nativo** responde com a orientação de `call_capability`.

Ligação do Igris: [`MIGRACAO-IGRIS.md`](./MIGRACAO-IGRIS.md).
