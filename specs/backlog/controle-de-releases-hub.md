# Backlog: Controle de Releases como hub (centralização)

| Campo | Valor |
| --- | --- |
| Prioridade | `alta` |
| Status | `priorizado` → feature; **fase A implementada** (B e C pendentes) |

## Problema

Informações da release estão fragmentadas: janela e nome em deploys, Batman na escala, feriados/recesso em feriados, redução de time em ausências, datas de deploy por país no calendário. Falta uma visão única por release dos impactos no período.

## Objetivo

Evoluir o Controle de Releases para ser o **ponto central** de cada release tribal (Batman na entidade, deploys PT/CO com resp./coresp., overlays, impacto).

## Decisões (fechadas)

| Tema | Decisão |
| --- | --- |
| Ordem de migração | **1º** deploys PT/CO → release; **2º** overlays (feriados/ausências) na UI |
| Release notes e Capacidade | Filtram **só** pela release mestre |
| Batman | Na entidade release; geração **espelha** atribuições por release (sem rodízio global) |

## Feature spec

[`specs/features/controle-de-releases-hub/spec.md`](../features/controle-de-releases-hub/spec.md)

Fases: **A** deploys → **B** overlays → **C** Batman na entidade.

## Dependências

- Fase 1 + unificação Releases & Batman entregues.
- Abas: `Planejamento_Deploys`, `Escala_Sustentacao`, `Ausencias_e_Eventos`, feriados.
