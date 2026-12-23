# Backlog: Separar abas Releases e Batman

| Campo | Valor |
| --- | --- |
| Prioridade | `alta` |
| Status | `priorizado` (implementado — ver feature) |

## Problema

A aba unificada **Releases & Batman** mistura planejamento de janelas, plantão, overlays de feriados/ausências e impacto de capacidade. No calendário, feriado P1 apaga barras de release e o chip do Batman; nos cards, overlays competem com o nome do plantonista.

## Objetivo

Duas abas com papéis claros, calendário em camadas (release visível mesmo em feriado) e modelo de dados sem plantão fantasma após cancelar release.

## Hipótese de solução

- Aba **Releases**: calendário + lista + CRUD/import.
- Aba **Batman**: hero + cronograma + atribuir Batman.
- Batman canônico em `Controle_Releases`; escala como espelho sincronizado no cancel/clear.
- Spec: `specs/features/separar-abas-releases-batman/spec.md`.

## Perguntas em aberto

- (nenhuma — decisões fechadas no plano de implementação)

## Dependências

- Hub fases A+B+C (`controle-de-releases-hub`)
- Unificação prévia (`releases-batman`) — navegação supersedida
