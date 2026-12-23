# Feature: Controle de Releases como hub

| Campo | Valor |
| --- | --- |
| Status | `implementada` (fases A+B+C) |
| Spec de produto | Atualizar `Spec_Engenharia_vd_Plus_Core.md` na implementação |
| Módulos | `ReleasesModule.html`, `BatmanModule.html`, `CalendarModule.html`, `DeployModal.html`, `CapacityModule.html`, `ReleaseNotesModule.html`; `Code.gs` |
| Abas / dados | `Controle_Releases` (mestre), `Planejamento_Deploys`, `Escala_Sustentacao`, `Ausencias_e_Eventos`, feriados |
| Backlog origem | `specs/backlog/controle-de-releases-hub.md` |

## Problema

Informações da release ficam fragmentadas (deploys, Batman na escala, feriados, ausências). Falta um hub único por release tribal com impacto no período.

## Objetivo

Tornar `Controle_Releases` o **ponto central** de cada release: Batman na entidade, deploys PT/CO com responsável/coresponsável, overlays de feriados/ausências e impacto (capacidade) filtrados pela release. Release notes e Capacidade passam a filtrar só pela release mestre.

## Fora de escopo

- Redesign completo fora da aba Releases & Batman / Calendário de Deploy existentes.
- Mudança de board Businessmap ou import BM além do já existente.

## Decisões fechadas

| Tema | Decisão |
| --- | --- |
| Ordem de migração | **1º** ligar deploys PT/CO à release mestre; **2º** overlays (feriados/ausências) na UI da release |
| Release notes e Capacidade | Filtram **somente** pela release mestre (`Controle_Releases`) |
| Batman | Gravar na entidade release; geração **deixa o rodízio global** e **espelha** só atribuições por release |

## Fases de entrega

### Fase A — Deploys → release (primeira)

1. Cada linha de `Planejamento_Deploys` referencia `Controle_Release_ID` (e/ou `Release_Tribo_VD` canônico da mestre).
2. Em todo deploy: `Responsavel` + `Coresponsavel` obrigatórios (e-mail/nome da squad).
3. UI Calendário / DeployModal: escolher release mestre; datas de janela preferem a mestre; validação de deploy inalterada em regras de dia proibido.
4. Migrar gradualmente janelas duplicadas em `Planejamento_Deploys` para a mestre (sem quebrar listagem atual durante a transição).
5. Release notes: seleção/filtro pela release mestre (não só pela linha de deploy).

### Fase B — Overlays na UI da release (segunda)

1. No detalhe/calendário da release: feriados/pontes/recesso P1 e ausências ativas cuja janela intersecta a release.
2. Visualização de impacto: capacidade efetiva / redução de time no período da release (reuso de regras de `getCapacity` filtradas pela janela).
3. Capacidade da aba Capacidade: quando o filtro for “por release”, usa só a janela da mestre.

### Fase C — Batman na entidade release

1. Colunas (ou campos) na `Controle_Releases`: Batman (e-mail/nome) alinhado à janela da release.
2. `Escala_Sustentacao`: turnos **gerados/espelhados** a partir das atribuições por release (não mais rodízio global por quantidade+semanas independente).
3. Gerar turnos na UI: atribui Batman à release e materializa/atualiza o turno vinculado (`Controle_Release_ID`).
4. Regras unificadas da aba Releases & Batman passam a ler Batman preferencialmente da entidade release; escala continua fonte para “dia a dia” enquanto o espelho existir.

## Regras de negócio

1. Release mestre ativa = linha em `Controle_Releases` com `Status ≠ Cancelado`.
2. Deploy PT e CO de uma mesma tribal apontam para a mesma mestre.
3. Responsável e coresponsável são obrigatórios em criar/editar deploy.
4. Batman: um por release; permanência = `Data_Inicio`–`Data_Fim` da mestre.
5. Sem rodízio global: novos turnos só existem como espelho de releases (atribuição explícita).
6. Capacidade e release notes não usam janela “solta” de deploy quando houver mestre vinculada.
7. Cancelar release mestre não apaga histórico de deploys; deploys cancelados continuam exclusão lógica.

## Dados

### `Controle_Releases` (adições)

| Coluna / campo | Conteúdo | Obrigatório |
| --- | --- | --- |
| `Batman_Email` | E-mail do plantonista da release | Sim (fase C) |
| `Batman_Nome` | Nome exibido | Sim (fase C) |

(Schema atual de janela/origem/BM permanece.)

### `Planejamento_Deploys` (adições / evolução)

| Coluna / campo | Conteúdo | Obrigatório |
| --- | --- | --- |
| `Controle_Release_ID` | `CR-xxx` da mestre | Sim (fase A, após migração) |
| `Responsavel` | E-mail (já existe; continua) | Sim |
| `Coresponsavel` | E-mail do coresponsável | Sim (fase A) |

`Data_inicio_release` / `Data_fim_release` passam a espelhar a mestre quando houver vínculo (migração gradual).

### `Escala_Sustentacao`

Mantém `Release_Tribo_VD` / `Controle_Release_ID`. Na fase C, linhas futuras nascem só a partir da atribuição na mestre.

## Permissões

- Leitura: autenticado.
- CRUD release / import BM: `canEdit`.
- Gerar/atribuir Batman: `Tech Manager`.
- CRUD deploy: `canEdit` (regras atuais).

## Interface

- **Releases & Batman:** detalhe da release mostra Batman (entidade), overlays (fase B), atalho aos deploys PT/CO.
- **Calendário de Deploy / modal:** vínculo obrigatório à release mestre + responsável/coresponsável.
- **Capacidade:** filtro por release mestre.
- **Release notes:** escolha pela mestre.

## API / backend

Estender / criar conforme fases: persistência de vínculo deploy↔CR, `Coresponsavel`, Batman na mestre, espelho de escala, `getCapacity` / release notes por `Controle_Release_ID`, overlays no `getReleaseControls` (ou endpoint dedicado).

## Eventos (CustomEvent)

| Evento | Quem dispara | Quem escuta |
| --- | --- | --- |
| `vdCore:releaseControlsChanged` | ReleasesModule | BatmanModule, Capacidade (se filtro por release) |
| `vdCore:batmanChanged` | BatmanModule | ReleasesModule, Capacidade |
| `vdCore:deployScheduled` | DeployModal / Calendar | Calendar, Release notes se necessário |

## Impacto em capacidade / outros módulos

- Capacidade e release notes mudam fonte de janela (mestre).
- Escala deixa de gerar rodízio global (fase C) — breaking change operacional; comunicar na DoR.

## Critérios de aceite

### Fase A
- [x] Deploy cria/edita com `Controle_Release_ID` + responsável + coresponsável
- [x] Calendário lista deploys ligados à mestre (`Controle_Release_ID` / coresponsável no card)
- [x] Release notes filtram pela mestre (`getReleaseNotesOptions` + `controleReleaseId`)
- [x] Migração não quebra deploys/release notes legados durante transição (backfill + payload `id` legado)

### Fase B
- [x] UI da release mostra feriados P1 e ausências na janela (`feriadosNaJanela` + `ausenciasNaJanela`)
- [x] Capacidade pode filtrar só pela release mestre (`controleReleaseId` / seletor na aba)
- [x] Impacto básico (redução) visível no detalhe da release (`impacto` via `getCapacity`)

### Fase C
- [x] Batman gravado em `Controle_Releases` (`Batman_Email` / `Batman_Nome`)
- [x] Geração/espelho de escala só a partir de atribuições por release (sem rodízio global)
- [x] Aba Releases & Batman lê Batman da entidade (com fallback documentado só para legado)

## Notas de implementação

Ordem obrigatória: **A → B → C**. Atualizar Spec de produto a cada fase. Possível ADR se o schema de deploy mudar de forma estrutural. Arquivos: `ReleasesBatmanModule.html`, `CalendarModule.html`, `DeployModal.html`, `CapacityModule.html`, `ReleaseNotesModule.html`, `Code.gs`, specs.
