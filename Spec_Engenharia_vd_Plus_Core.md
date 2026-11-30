# Engenharia da squad vd+ Core

Aplicação web em Google Apps Script, vinculada à planilha **Plan Engenharia - DB**, com leitura de cards na Businessmap API v2. Centraliza a operação da squad vd+ Core:

1. **Capacidade.** Dias efetivos da squad num período, com waterfall de descontos e previsão de cards por Monte Carlo. A conta é por pessoa no servidor; a tela não mostra pessoa.
2. **Releases & Batman.** Aba unificada: Batman da vez, calendário mensal de releases, cronograma de turnos e CRUD/import de janelas tribais — regras únicas de plantão vinculadas à release.
3. **Calendário de deploy.** Releases por instância (Portugal e Colômbia), com bloqueio de datas proibidas.
4. **Feriados e recesso.** Feriados da planilha e pontes calculadas, com indicação de quais bloqueiam deploy.
5. **Release notes.** Markdown executivo por país (campo País Portugal/Colômbia/Todos): Principais Entregas + Correções.
6. **Ausências.** Cadastro de férias, licenças e ausências parciais em horas, com impacto na capacidade.

Fuso horário: `America/Sao_Paulo`. A semana começa na segunda-feira. Datas são exibidas como `DD/MM/AAAA`. Na leitura das abas, o backend aceita `DD/MM/AAAA`, `D/M/AAAA` e `AAAA-MM-DD`.

## Arquitetura

O projeto Apps Script é vinculado à planilha e usa `SpreadsheetApp.getActiveSpreadsheet()` (via `getActiveDb()`). Os escopos OAuth ficam explícitos em `appsscript.json` (`spreadsheets.currentonly`, `userinfo.email`, `script.external_request`). A Web App roda como `USER_DEPLOYING` com acesso `DOMAIN` (ADR 003): a planilha é acessada na identidade do implantador; o e-mail do visitante para RBAC vem de `Session.getActiveUser()`.

`Index.html` é o shell: cabeçalho, abas, containers e o `AppShell`. Cada módulo traz o próprio HTML, CSS e JavaScript e entra por `include()`.

```javascript
function doGet(e) {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Engenharia vd+ Core')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
```

No `Index.html`, cada módulo entra com `<?!= include('NomeDoModulo'); ?>`.

O JavaScript de cada módulo fica numa IIFE com namespace único, exposto em `window`:

```javascript
window.CalendarModule = (function () {
  var state = {};

  function render() {}

  return {
    init: function () {},
    show: function () {}
  };
})();
```

Regras:

- O `AppShell` é o único que chama `init()` e `show()` dos módulos. Cada módulo é inicializado uma vez só, pelo `AppShell`. Módulo não registra `DOMContentLoaded` próprio.
- Um módulo não chama função de outro módulo. A comunicação entre módulos é por `CustomEvent` na `window`.
- Funções do servidor retornam `JSON.stringify({ success, ... })`. Em erro, `{ success: false, message }`.
- Bibliotecas externas (Tailwind, Chart.js) são carregadas no `Index.html`.

## Arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `Code.gs` | `doGet`, `include`, permissões, leitura e gravação das abas, validação de deploy, feriados e pontes, Businessmap |
| `Index.html` | Shell, Tailwind, Chart.js, abas e `AppShell` |
| `LoadingOverlay.html` | Overlay global vd+ Pulse (`window.VdLoading`) |
| `HeaderModule.html` | Saudação e tema |
| `CapacityModule.html` | Capacidade e gráfico |
| `ReleasesBatmanModule.html` | Aba unificada Releases & Batman (`window.ReleasesBatmanModule`) |
| `BatmanModule.html` / `ReleasesControlModule.html` | Legados (não incluídos no shell; substituídos pela aba unificada) |
| `CalendarModule.html` | Lista de deploys por mês, editar e cancelar |
| `DeployModal.html` | Formulário de criar e editar deploy |
| `HolidaysModule.html` | Feriados, pontes e recesso por ano |
| `ReleaseNotesModule.html` | Release notes |
| `AbsencesModule.html` | Lista e formulário de ausências (`window.AbsencesModule`) |
| `RitualsModule.html` | Cadastro de ritos (`window.RitualsModule`) |

## Abas e navegação

| Aba | Container | Módulo |
| --- | --- | --- |
| 📊 Capacidade da Squad | `view-capacity` | `CapacityModule` |
| 🦇 Releases & Batman | `view-releases-batman` | `ReleasesBatmanModule` |
| 📅 Calendário de Deploy | `view-calendar` | `CalendarModule` |
| 🌴 Feriados & Recesso | `view-holidays` | `HolidaysModule` |
| 📦 Release Notes | `view-releasenotes` | `ReleaseNotesModule` |
| 🏖️ Ausências | `view-absences` | `AbsencesModule` |
| ⏱️ Ritos | `view-rituals` | `RitualsModule` |

A aba inicial é **Calendário de Deploy**. Trocar de aba esconde os outros containers e chama `show()` do módulo da aba, quando existir.

## Permissões

Pode editar quem tem o e-mail da sessão (`Session.getActiveUser().getEmail()`) na coluna `Email` da aba `Integrantes_Squad`. A comparação ignora maiúsculas e espaços.

Quem não está na aba só consulta. Botões de criar, editar e cancelar ficam ocultos. O backend repete a verificação em toda função que grava.

`getUserPermissions` devolve `{ email, canEdit, isManager, papel }`. `isManager` é verdadeiro quando `Papel` é `Tech Manager`.

### Ausências

Só integrante da squad cria, edita ou cancela. Regras de alvo:

- O próprio colaborador cadastra, edita e cancela **somente a própria** ausência.
- O gestor (`Papel = Tech Manager`) cadastra, edita e cancela ausência de **qualquer** integrante.
- Colega sem papel de gestor **não** cadastra ausência de outro colega.

A lista de ausências ativas é visível a qualquer usuário autenticado da aplicação. Botões de ação só aparecem para quem pode gravar no alvo.

## Dados

### `Integrantes_Squad`

| Coluna | Conteúdo |
| --- | --- |
| ID | `DEV-000`, `DEV-001`, ... |
| Nome | Nome completo |
| Email | E-mail corporativo |
| Papel | `Tech Lead`, `Developer`, `Tech Manager` |
| Ativo_Escala | `Sim` ou `Não` |
| Ordem_Escala | Posição no rodízio. `0` para quem não entra |
| Estado | Estado usado para casar feriado estadual. Vazio se não houver |
| Cidade | Cidade usada para casar feriado municipal. Vazio se não houver |
| Participacao_Capacidade | Número de 0 a 1. Vazio: usa o default do Papel (Developer=1, Tech Lead=0,3, Tech Manager=fora) |
| Ativo_Capacidade | `Sim` ou `Não`. Vazio = `Sim`. `Não` exclui a pessoa da capacidade |

### `Escala_Sustentacao`

| Coluna | Conteúdo |
| --- | --- |
| ID | `ESC-100`, `ESC-101`, ... |
| Desenvolvedor_Email | E-mail |
| Desenvolvedor_Nome | Nome exibido |
| Data_Inicio | Início do turno |
| Data_Fim | Fim do turno, inclusive |
| Duracao_Semanas | Duração do turno em semanas (derivada da janela; tipicamente alinhada à release) |
| Status | `Concluído`, `Ativo` ou `Programado` |
| Observacao | Texto livre |
| Release_Tribo_VD | Nome da release coberta (ex.: `Release 5.20`). Vazio em turnos legados até backfill |
| Controle_Release_ID | Id em `Controle_Releases` (`CR-xxx`), quando conhecido. Colunas novas ficam **no fim** da aba |

### `Feriados_e_Pontes`

| Coluna | Conteúdo |
| --- | --- |
| Data | `DD/MM/AAAA` |
| Nome do Feriado | Nome |
| Esfera | `Nacional`, `Estadual`, `Municipal` ou `Recesso` |
| Região | `Brasil`, estado, cidade ou `Grupo Boticário` |

Pontes não são cadastradas. O backend calcula em memória.

### `Controle_Releases`

Uma linha é a **release tribal** (janela de desenvolvimento), independente do deploy por instância em `Planejamento_Deploys`. Fase 1: módulo paralelo — não substitui o calendário de deploy.

| Coluna | Conteúdo |
| --- | --- |
| ID | `CR-001`, `CR-002`, ... |
| Release_Tribo_VD | Ex.: `Release 5.20` |
| Data_Inicio | Início da janela (inclusive) |
| Data_Fim | Fim da janela (inclusive) |
| Origem | `Manual` ou `Businessmap` |
| Businessmap_Card_Id | Id do card em Programação de Releases (vazio se manual) |
| Status | `Ativo` ou `Cancelado` |
| Observacao | Texto livre |
| Atualizado_Em | Data/hora da última edição ou sync (gravado pelo backend) |
| Batman_Email | E-mail do plantonista da release (coluna **no fim**; fase C) |
| Batman_Nome | Nome exibido (coluna **no fim**; fase C) |

Criar / editar / cancelar pela aba **Releases & Batman**, quem tem `canEdit`. Atribuir Batman: `Tech Manager`. Cancelar é exclusão lógica (`Status = Cancelado`).

Import Businessmap (board `879`, workflow `8641`): dry-run obrigatório lista **todas** as releases elegíveis (criar / atualizar / ignorar). Na confirmação o usuário **seleciona** quais aplicar; o servidor revalida e só **cria**/**atualiza** as marcadas (`Data_Inicio`/`Data_Fim`/`Businessmap_Card_Id`/`Origem`). Não altera `Observacao`/Batman nem reativa cancelados. Datas preferem campos do card; se faltarem, parse do intervalo no título (ex.: `Release 5.18 (29/09 a 12/10)`).

**Batman (fase C):** fonte preferencial = colunas da entidade. A escala recebe um **espelho** (1 turno com `Controle_Release_ID`) para hero/cronograma/capacidade. Sem Batman na entidade, a UI ainda pode derivar da escala (legado).

### `Planejamento_Deploys`

Uma linha é o deploy de uma release em uma instância. Cada release da tribo costuma ter uma linha para Portugal e outra para a Colômbia. **Fase A (hub):** cada deploy referencia a release mestre em `Controle_Releases`; a janela de desenvolvimento espelha a mestre; responsável + coresponsável são obrigatórios.

| Coluna | Conteúdo |
| --- | --- |
| ID_Release | `REL-001`, `REL-002`, ... |
| Release_Tribo_VD | Ex.: `Release 5.16` (canônico da mestre quando vinculado) |
| Data_inicio_release | Início da janela (espelha a mestre quando há `Controle_Release_ID`) |
| Data_fim_release | Fim da janela (espelha a mestre quando há vínculo) |
| Release_Sistema | Versão no sistema de destino |
| Data_Deploy | Data do deploy. Vazia quando `Em definição` |
| Responsavel | E-mail (preenchido na criação; não altera na edição) |
| Status | `Em definição`, `Agendado`, `Concluído` ou `Cancelado` |
| Observacao | Texto livre |
| Instancia | `Portugal` ou `Colômbia` |
| Controle_Release_ID | `CR-xxx` da mestre (coluna **no fim**; obrigatório ao criar/editar) |
| Coresponsavel | E-mail do coresponsável da squad (coluna **no fim**; obrigatório) |

`ensureDeploysSheet` acrescenta as colunas hub sem mudar os índices 1–10. Na leitura, backfill opcional preenche `Controle_Release_ID` por match de `Release_Tribo_VD` com mestres ativas.

### `Ritos`

Nome canônico da aba. Se ainda existir `Rituais_e_Overhead`, o backend renomeia para `Ritos` na gestão. Só há ritos (não há overhead).

| Coluna | Conteúdo |
| --- | --- |
| ID | `RIT-001`, `RIT-002`, ... |
| Nome | Nome do rito |
| Horas_Ocorrencia | Horas descontadas em cada ocorrência, por pessoa |
| Cadencia | `Diaria`, `Quinzenal`, `Mensal`, `Trimestral` ou `Semestral` |
| Obrigatorio | `Sim` ou `Não`. Só `Sim` entra na conta |
| Data_Ancora | Opcional (`DD/MM/AAAA` ou `AAAA-MM-DD`). Alinha quinzenal/mensal/… à cerimônia real |

Ocorrências no período filtrado:

- `Diaria`: cada dia útil (segunda a sexta) do intervalo.
- `Quinzenal` sem âncora: segunda-feira de cada semana ISO ímpar. Com âncora: segundas a cada 14 dias a partir da segunda da âncora.
- `Mensal` / `Trimestral` / `Semestral` sem âncora: primeiro dia útil do mês-alvo. Com âncora: dia do mês da âncora (se fim de semana, próximo dia útil). Trimestral: jan/abr/jul/out. Semestral: jan/jul.

Criar / editar / excluir pela aba **Ritos**, só `Tech Manager`. Planilha com `Horas_Semana`/`Categoria` migra na gestão: `Horas_Ocorrencia = Horas_Semana ÷ 5`, `Cadencia = Diaria`; linhas `Overhead` são descartadas.

### `Ausencias_e_Eventos`

| Coluna | Conteúdo |
| --- | --- |
| ID | `AUS-001`, `AUS-002`, ... |
| Desenvolvedor | E-mail do ausente |
| Data_Inicio | Início |
| Data_Fim | Fim, inclusive |
| Tipo | `Ferias`, `Licenca`, `Treinamento`, `Consulta medica`, `Compensacao de horas` ou outro texto |
| Modalidade | `Dia` ou `Hora` |
| Horas | Obrigatória quando `Modalidade = Hora`. Vazia quando `Modalidade = Dia` |
| Observacao | Texto livre |
| Criado_Por | E-mail de quem cadastrou |
| Status | `Ativo` ou `Cancelado` |

Criar:

- O ID é o maior número de `ID` existente mais um, no formato `AUS-000`.
- `Criado_Por` é o e-mail da sessão.
- `Status` nasce `Ativo`.
- `Data_Fim` não pode ser anterior a `Data_Inicio`.
- Com `Modalidade = Dia`, `Horas` fica vazia.
- Com `Modalidade = Hora`, `Horas` deve ser um número maior que zero.

Editar: o dono ou o gestor altera período, tipo, modalidade, horas e observação. `Criado_Por` e `ID` permanecem.

Cancelar é exclusão lógica: `Status` vira `Cancelado`. Ausências canceladas não entram na capacidade nem na lista padrão da tela.

Compatibilidade: linha legada sem `ID`/`Modalidade`/`Status` ainda é lida. Sem `Modalidade`, vazio em `Horas` vale como `Dia` e valor preenchido vale como `Hora`. Sem `Status`, vale `Ativo`. Na primeira gravação, o backend migra a aba legada para o schema novo.

## Feriados e pontes

Na mesma data pode haver mais de uma linha. Vence a de maior prioridade: `Nacional` e `Recesso` (1), `Estadual` (2), `Municipal` (3).

Só feriados com vencedor de prioridade 1 bloqueiam deploy e geram ponte. Estaduais e municipais aparecem na aba de feriados como informativos, com deploy permitido.

Pontes:

- Feriado de prioridade 1 na quinta-feira torna a sexta seguinte uma ponte.
- Feriado de prioridade 1 na terça-feira torna a segunda anterior uma ponte.
- Feriado em outro dia da semana não gera ponte.
- Se a data da ponte já é feriado, ela continua como feriado e não aparece duplicada.
- Ponte não gera outra ponte.

## Deploys

Uma data é recusada para deploy quando é:

1. Sábado ou domingo.
2. Sexta-feira.
3. Feriado de prioridade 1 ou ponte.
4. Dia útil imediatamente anterior a um feriado de prioridade 1.

A validação roda no backend ao criar e ao editar. A mensagem de recusa diz o motivo.

Criar:

- O ID é o maior número de `ID_Release` existente mais um, no formato `REL-000`.
- Exige `Controle_Release_ID` (release mestre ativa) e `Coresponsavel` (e-mail da squad).
- `Release_Tribo_VD`, `Data_inicio_release` e `Data_fim_release` vêm da mestre.
- `Responsavel` é o e-mail da sessão.
- `Status` nasce `Agendado`.

Editar:

- Mantém as mesmas obrigatoriedades de mestre e coresponsável; janela continua espelhando a mestre.
- `Responsavel` mantém o valor original.
- O status pode ser qualquer um dos quatro.

Cancelar é exclusão lógica: o status vira `Cancelado`. Deploys cancelados não aparecem no calendário.

O calendário lista os deploys agrupados por mês da `Data_Deploy`, ou da `Data_inicio_release` quando não há data de deploy, em ordem cronológica. Cada card mostra instância, release do sistema, status, release da tribo, `Controle_Release_ID`, coresponsável (quando houver), janela de desenvolvimento e data do deploy.

## Releases & Batman (aba unificada)

Substitui as antigas abas Escala/Batman e Controle de Releases. Persiste em `Controle_Releases` + `Escala_Sustentacao`. Não altera `Planejamento_Deploys` nesta fase.

Ordem da tela:

1. **Hero** — Batman da vez (turno que contém hoje) + chip da release vinculada.
2. **Calendário mensal** — semana **DOM→SÁB**; faixas de release só em dias úteis; feriados P1 só em dia útil; chip Batman só em dia útil com release (regra unificada: turno que contém o dia; se vários, prefere `Controle_Release_ID` da release do dia).
3. **Releases do período** — cards com janela, dias úteis, **Batman da entidade** (`Batman_Email` / `Batman_Nome`; fallback escala só para legado), overlays de **feriados/pontes P1** e **ausências**, e **impacto** (capacidade efetiva / % de redução).
4. **Cronograma por release** — cards de próximos + histórico colapsável (layout da antiga Escala). Hero / dia a dia ainda leem a escala espelhada.

Ações: **Nova release**, **Importar BM** (`canEdit`), **Atribuir Batman** (`Tech Manager`: release mestre + Batman → grava na entidade e espelha 1 turno na escala). Sem rodízio global por quantidade/semanas.

Backend: `getEscalaBatman`, `getReleaseControls`, `regenerateBatmanSchedule` (só atribuição por release), `saveReleaseControl` / `updateReleaseControl` (colunas Batman + espelho), `cancelReleaseControl`, import BM, `getEscalaRosterMembers`. `getCapacity` aceita `controleReleaseId`.

## Escala de sustentação

O plantonista vigente é o do turno cujo intervalo `Data_Inicio`–`Data_Fim` contém a data de hoje.

**Duração do turno (regra operacional atual):** o Batman permanece durante a **vigência da release de negócio** (janela em `Controle_Releases`). Não é plantão de um dia: a pessoa cobre todo o intervalo do turno. `Duracao_Semanas` reflete essa janela (antes o padrão operacional era 2 semanas fixas). A UI do Controle de Releases pode mostrar o nome **no dia** do calendário; o vínculo real é o turno completo.

Ao carregar a escala, o backend:

1. Garante as colunas `Release_Tribo_VD` e `Controle_Release_ID` no fim da aba (sem alterar índices das colunas 1–8).
2. Grava a coluna `Status` de cada turno com as duas datas preenchidas:
   - `Data_Fim` anterior a hoje: `Concluído`.
   - O intervalo contém hoje: `Ativo`.
   - `Data_Inicio` posterior a hoje: `Programado`.
3. Turnos sem `Release_Tribo_VD` podem receber backfill por maior sobreposição com uma release `Ativo` em `Controle_Releases` (só preenche vazios).

Turno sem data interpretável não tem status alterado.

A UI unificada (**Releases & Batman**) mostra o hero e o cronograma descritos na seção anterior. O selo de status usa o valor já gravado. Não há tabela plana infinita.

Podem ser Batman só integrantes com `Ativo_Escala = Sim`.

O Tech Manager **atribui Batman** a uma release ativa: grava `Batman_Email`/`Batman_Nome` e **espelha/atualiza** 1 turno na escala (`Release_Tribo_VD` + `Controle_Release_ID`, janela = mestre). **Não há rodízio global** por quantidade/semanas. Não apaga turnos futuros não vinculados.

Hub fases A+B+C: ver `specs/features/controle-de-releases-hub/spec.md`.

## Capacidade

A tela consulta um período, com início e fim inclusivos. Na **primeira** abertura da aba Capacidade e no atalho **Este mês**, o filtro é o mês civil corrente e a consulta roda. Trocar de aba e voltar **preserva** o filtro e o último resultado (não reseta para o mês corrente). A consulta (incluindo a previsão de cards) não dispara na abertura da app. O resultado não é gravado.

Entram na conta quem tem `Ativo_Capacidade ≠ Não` e participação > 0:

- Default por Papel: `Developer` = 1; `Tech Lead` = 0,3; `Tech Manager` = fora.
- `Participacao_Capacidade` preenchida sobrescreve o default (0 a 1). Valor 0 exclui.

Jornada: 7,5 horas de segunda a sexta. Não há fator de foco.

Para cada pessoa, no período filtrado:

1. Os dias candidatos são segunda a sexta (`base` = esses dias × jornada × participação).
2. Sai o feriado que se aplica à pessoa e a ponte de feriado nacional ou recesso (`feriados`).
3. Sai a ausência com `Status` ativo (ou sem status, na linha legada). `Modalidade = Dia` (ou `Horas` vazio na linha legada): cada dia útil do intervalo sai por inteiro. `Modalidade = Hora` (ou `Horas` preenchido na linha legada): desconta essa quantidade no cruzamento com o período, no máximo as horas desses dias. Ausência `Cancelado` não entra (`ausencias`).
4. Dia que sobrou e cai num turno de sustentação dessa pessoa vale zero para entrega (`batman`).
5. Em cada data de ocorrência de rito obrigatório que ainda tem horas, desconta até `Horas_Ocorrencia` (`rituais`).
6. `Horas_Efetivas` = participação × horas restantes = `base − feriados − ausencias − batman − rituais` (agregado da squad).

O total da squad é a soma das horas efetivas. A API devolve o waterfall agregado (`base`, `feriados`, `ausencias`, `batman`, `rituais`, `total`) em horas; a UI mostra em dias.

Feriado casa pelo texto, sem diferenciar maiúsculas nem acento:

- `Nacional` e `Recesso` valem para toda a squad.
- `Estadual` vale quando `Região` é o `Estado` da pessoa.
- `Municipal` vale quando `Região` é a `Cidade` da pessoa.

Cidade ou estado novo passa a valer quando existe na pessoa e numa linha de feriado. Não há lista fechada no código. Pessoa sem estado não recebe feriado estadual. Pessoa sem cidade não recebe feriado municipal.

A tela mostra o período, os dias efetivos e o waterfall (base, feriados, ausências, Batman, ritos) em dias. Conversão: horas ÷ `jornada` (7,5). Uma casa decimal e sufixo `dias`. Não há lista por pessoa. `getCapacity` devolve horas (`jornada`, waterfall, `meses[].horas`) sem acumulado, sem nome nem papel.

**Filtro por release mestre (fase B):** o seletor **Release mestre** preenche início/fim com a janela de `Controle_Releases` e chama `getCapacity({ controleReleaseId })`. Com release selecionada, as datas manuais ficam bloqueadas; **Este mês** volta ao período manual.

O gráfico mostra os dias efetivos de cada mês (horas ÷ jornada). Sem soma acumulada entre meses. A repartição mensal usa as horas restantes após os cortes; ritos raros pesam só nos meses em que caem.

### Previsão de cards

O mesmo botão **Consultar** chama `getThroughputForecast`. O Monte Carlo **não** usa os dias efetivos do período — só o horizonte em meses civis. A UI deixa isso explícito e mostra a ponte **cards por dia efetivo** = mediana ÷ dias efetivos (quando dias > 0).

O histórico não segue o filtro. São os seis meses civis já encerrados antes do mês corrente, no fuso `America/Sao_Paulo`, no board `335`. Entra o card ativo ou arquivado cuja `first_end_time` cai nesse intervalo: a primeira vez que foi para Done ou Ready to archive. Entram somente os tipos Story e Technical Story. Os ids saem pelo nome em `/boards/335/cardTypes` e, se ali não aparecerem os dois, em `/cardTypes`. Se nenhum dos dois caminhos trouxer esses nomes, valem os ids já vistos neste board: Story `1` e Technical Story `12`. Também fica de fora o card cuja coluna atual ou última coluna é uma destas: `80228` (⛔ Cancelado), `124129` (Cancelado), `139956` (Cancelled). Mês sem card entra nas simulações com zero. O histórico fica em cache por 6 horas. O gráfico do histórico de 6 meses fica sempre visível.

O período filtrado só define o horizonte: a quantidade de meses civis que o intervalo toca. Cada mês do horizonte sorteia, com reposição, um dos seis meses do histórico. São 10.000 simulações. Rótulos: **Cenário conservador (P15)**, **Mediana (P50)**, **Cenário otimista (P85)**. O gráfico principal agrupa o histórico em blocos do mesmo tamanho do horizonte e coloca ao lado a faixa projetada, com marcador na mediana.

Se o filtro não fecha meses cheios, a tela avisa. A resposta não traz título, dono nem lista de cards.

## Release notes

Credenciais só em Script Properties: `BUSINESSMAP_BASE_URL` e `BUSINESSMAP_API_KEY`.

O board da squad é **VD Plataforma Core**, id `335`, no workspace VS Internacional - Times. Release notes e throughput leem esse board.

A categoria de cada card sai da primeira tag que casar com a tabela. Sem tag compatível, vale o nome do tipo do card. Comparação sem diferenciar maiúsculas e sem acento.

O card da release fica no board `879` (Internacional VD - Nível 3 - Iniciativas), workflow `8641` (Programação de Releases). Os cards da squad se ligam a ele como item relativo, na seção Relativos e Dependências. Outras squads ligam seus cards como filhos, e esses filhos não entram. A tela escolhe uma **release mestre** em `Controle_Releases` e um **país** (`Portugal` ou `Colômbia`) — `getReleaseNotes({ controleReleaseId, pais })`. A data do deploy no texto vem do deploy vinculado à **mesma instância** do país. Legado: ainda aceita `id` de linha em `Planejamento_Deploys` com `pais`. O backend procura no workflow, entre cards ativos e arquivados, o card cujo título começa com `Release_Tribo_VD` da mestre. A comparação ignora maiúsculas, acentos e espaços, então `Release 5.18` casa com `Release 5. 18 (29/09 a 12/10)`. Entram só os relativos do board `335` cujo **campo personalizado País** (`field_id` `217`) contenha o país escolhido (`Portugal` ou `Colômbia`, comparação normalizada) ou o valor **Todos**. **Card sem País preenchido não entra.** Cards do tipo Ticket ficam de fora. Também fica de fora o card cuja coluna atual ou última coluna é uma destas: `80228` (⛔ Cancelado), `124129` (Cancelado), `139956` (Cancelled). Classificação interna por tag/tipo continua a mesma; **no Markdown publicado** entram Principais Entregas (Novidades, Melhorias, Outros — incl. Story/Technical Story) e Correções. Infraestrutura fica de fora. Se nenhum card publicável sobrar, a tela mostra o cabeçalho e avisa. Seção sem cards não aparece. Cada card publicável entra como `### {título}`.

| Classificação interna | Tag ou tipo | Sai no Markdown |
| --- | --- | --- |
| Novidades | `epic`, `feature`, `novidade`, `nova funcionalidade`, `story`, `technical story` | Principais Entregas |
| Melhorias | `improvement`, `melhoria`, `ux` | Principais Entregas |
| Correções | `bug`, `defect`, `correcao` | Correções Importantes |
| Infraestrutura | `tech debt`, `debito tecnico`, `infra`, `refactor`, `infraestrutura` | Não |
| Outros | Sem correspondência | Principais Entregas |

Formato:

```markdown
# Atualização Plataforma VD+ — {número da release} ({Portugal|Colômbia})
**Data de Deploy:** {Data_Deploy em DD/MM/AAAA}

## 🚀 Principais Entregas (Impacto no Negócio)
### {título}

## 🐛 Correções Importantes (Bugs Resolvidos)
### {título}
```

Seção sem cards não aparece.

## Interface

Saudação: `Olá {PrimeiroNome}, como está o seu dia?` `PrimeiroNome` é o trecho do e-mail antes de `@` e do primeiro `.`, com inicial maiúscula. Enquanto o e-mail não chega, a saudação é `Olá, como está o seu dia?`.

Tema claro e escuro com Tailwind (`darkMode: 'class'`). A escolha fica em `localStorage` na chave `vdCore_theme`, com valor `light` ou `dark`. Sem valor salvo, vale a preferência do sistema.

## Ausências (tela)

A aba lista ausências com `Status = Ativo` em grade de cards (mesmo padrão visual de Feriados & Recesso), ordenadas por `Data_Inicio`. Cada card mostra nome (ou e-mail), período, tipo, modalidade, horas (se `Hora`) e observação.

Filtros da lista:

- **Ano** (obrigatório): entra ausência cujo período cruza o ano. Padrão: ano corrente.
- **Mês** (opcional): se preenchido (1–12), restringe ao mês desse ano; se em branco (“Todos os meses”), carrega o ano inteiro.
- Com mês em branco, a grade agrupa por mês (seção `Janeiro 2026 (n)`, …), só nos meses com pelo menos uma ausência. Ausência que começa em ano anterior e atravessa o ano filtrado entra em janeiro desse ano.
- `getAbsences(year, month)` aplica o filtro no backend por sobreposição de datas; `month` nulo/vazio = ano inteiro.

Integrante da squad vê o botão de cadastrar. No formulário:

- Colaborador comum: o campo de pessoa fica fixo no próprio e-mail.
- Gestor: escolhe o integrante em lista vinda de `Integrantes_Squad`.
- `Modalidade = Dia` esconde o campo de horas. `Modalidade = Hora` exige o valor.
- Tipos sugeridos no select: `Ferias`, `Licenca`, `Treinamento`, `Consulta medica`, `Compensacao de horas`, `Outro`.

Ações de editar e cancelar só aparecem quando o usuário é o dono da ausência ou gestor.

## Eventos

| Evento | Quem dispara | `detail` | Quem escuta |
| --- | --- | --- | --- |
| `vdCore:permissionsLoaded` | `AppShell` | `{ email, canEdit, isManager, papel }` | `CalendarModule`, `AbsencesModule`, `RitualsModule`, `ReleasesBatmanModule` |
| `vdCore:openDeployModal` | `CalendarModule` | Deploy a editar, ou nada para criar | `DeployModal` |
| `vdCore:deployScheduled` | `DeployModal` e `CalendarModule` após gravar ou cancelar | Nenhum | `CalendarModule` recarrega a lista |
| `vdCore:releaseControlsChanged` | `ReleasesBatmanModule` após gravar, cancelar ou import | Nenhum | `ReleasesBatmanModule` pode recarregar |
| `vdCore:absenceChanged` | `AbsencesModule` após gravar, editar ou cancelar | Nenhum | `AbsencesModule` recarrega a lista |
| `vdCore:ritualsChanged` | `RitualsModule` após gravar, editar ou excluir | Nenhum | `RitualsModule` recarrega a lista |
| `vdCore:themeChanged` | `HeaderModule` | `{ theme: "light" }` ou `{ theme: "dark" }` | `CapacityModule` |
| `vdCore:loading` | Qualquer módulo | `{ message }` opcional | `VdLoading` / `AppShell.loading` |
| `vdCore:loadingDone` | Qualquer módulo | Nenhum | `VdLoading` decrementa o contador |

Enquanto o backend responde, o shell mostra o **vd+ Pulse Overlay** (`LoadingOverlay.html`): véu com blur, marca vd+ com anéis em órbita e mensagem contextual. Delay de aparição ~150 ms; mínimo visível ~300 ms. Chamadas em paralelo usam contador (só some quando todas terminam). Trocar de aba chama `reset`. API: `AppShell.loading.start(msg)` / `.done()` ou `window.VdLoading`.

## Em aberto

Itens detalhados em `specs/backlog/` (hoje sem item aberto). Feature priorizada ainda não implementada:

- **Controle de Releases como hub** — fases A+B+C entregues (Batman na entidade + espelho; sem rodízio global). Spec: `specs/features/controle-de-releases-hub/spec.md`.

## Documentação SDD

O processo Spec-Driven Development está em `specs/README.md`. Constituição: `specs/constitution.md`. Features: `specs/features/`. ADRs: `specs/adr/`.
