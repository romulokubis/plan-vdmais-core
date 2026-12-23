# Feature: Separar abas Releases e Batman

| Campo | Valor |
| --- | --- |
| Status | `implementada` |
| Spec de produto | `Spec_Engenharia_vd_Plus_Core.md` → abas, Releases, Batman / Escala |
| Módulos | `ReleasesModule.html`, `BatmanModule.html`; `Code.gs` |
| Abas / dados | Abas **Releases** e **Batman**; `Controle_Releases` + `Escala_Sustentacao` + `Planejamento_Deploys` |
| Predecessor | `specs/features/releases-batman/spec.md` (`superseded` na navegação) |

## Problema

Uma única aba empilha hero, calendário, cards com overlays e cronograma. Feriado P1 na grade remove barras de release e Batman; cards expandem feriados/ausências/impacto junto do plantonista. Batman entidade vs escala com leitores diferentes gera plantão fantasma ao cancelar release.

## Objetivo

1. Duas abas: **Releases** (planejar janelas) e **Batman** (acompanhar plantão).
2. Calendário em camadas: barra de release contínua na janela (inclui feriado); feriado como marcador compacto; Batman só em dia útil.
3. Cards enxutos com contexto (feriados/ausências/impacto) colapsável.
4. Fonte canônica Batman na mestre + espelho sincronizado; sem turnos ativos de release cancelada.

## Fora de escopo

- Redesign de Calendário de Deploy / Feriados / Ausências (cadastro).
- Remoção definitiva das colunas de janela em `Planejamento_Deploys`.
- Voltar rodízio global por quantidade/semanas.

## Regras de negócio

1. Regras únicas de Batman permanecem (entidade preferencial; escala = espelho; sem rodízio global).
2. **Calendário:** barras de release em dias da janela que não sejam fim de semana, **incluindo** feriado P1. Feriado = badge compacto. Chip Batman só em dia útil (`!fimDeSemana && !feriadoP1`) com release cobrindo o dia.
3. **Batman canônico:** `Controle_Releases.Batman_Email` / `Batman_Nome`. Escala espelha 1 turno por `Controle_Release_ID`.
4. Cancelar release ou limpar Batman → invalidar/cancelar espelho na escala. Capacidade e hero ignoram turnos cujo CR está `Cancelado`.
5. Ao atualizar janela/nome da mestre → propagar para deploys com aquele `Controle_Release_ID` e atualizar espelho.
6. Header de deploy: `ID_Deploy` (leitura dual com `ID_Release` legado). Valores `REL-xxx` inalterados.
7. API canônica de atribuição: `assignBatman` (alias de `regenerateBatmanSchedule`).
8. Overlays (feriados/ausências) são **projeção**, não colunas da release.

## Dados

Sem novas abas. Endurecimento:

| Aba | Mudança |
| --- | --- |
| `Controle_Releases` | Inalterado (já tem Batman_*) |
| `Escala_Sustentacao` | Espelho sync no cancel/clear; 1 turno ativo/programado por CR |
| `Planejamento_Deploys` | Header `ID_Deploy` (+ dual `ID_Release`); janela propagada da mestre |

## Permissões

- Releases: CRUD/import com `canEdit`; leitura para todos autenticados.
- Atribuir Batman: `Tech Manager` (`isManager`).
- Form de release: campo Batman só para Tech Manager.

## Interface

### Aba Releases

- Cabeçalho: Nova release / Importar BM (`canEdit`).
- Calendário mensal (DOM→SÁB) + lista “Releases do período”.
- Card: nome, CR, janela, dias úteis, Batman; contexto colapsado (contagens no toggle).
- Sem botão Atribuir Batman; sem Batman no form é opcional via link mental à aba Batman (form ainda pode setar Batman se manager).

### Aba Batman

- Hero Batman da vez + cronograma (filtros/busca).
- Atribuir Batman (Tech Manager).

Ordem no shell: Capacidade → **Releases** → **Batman** → Calendário de Deploy → …

## API / backend

- `getReleaseControls`, `saveReleaseControl`, `updateReleaseControl`, `cancelReleaseControl` (com sync espelho).
- `getEscalaBatman` (ignora espelhos de CR cancelado).
- `assignBatman` / `regenerateBatmanSchedule`.
- `getEscalaRosterMembers`, import BM (inalterados na assinatura).

## Eventos (CustomEvent)

| Evento | Quem dispara | Quem escuta |
| --- | --- | --- |
| `vdCore:releaseControlsChanged` | `ReleasesModule` após CRUD/import | `BatmanModule`, `CapacityModule`, `ReleasesModule` (se necessário) |
| `vdCore:batmanChanged` | `BatmanModule` após atribuir | `ReleasesModule`, `CapacityModule` |
| `vdCore:absenceChanged` | `AbsencesModule` | `ReleasesModule` (overlays), `CapacityModule` |
| `vdCore:permissionsLoaded` | `AppShell` | Ambos os módulos |

## Impacto em capacidade / outros módulos

Capacidade continua usando escala; passa a ignorar turnos de CR cancelado. Filtro por release mestre inalterado.

## Critérios de aceite

- [x] Duas abas no shell; nenhuma “Releases & Batman” unificada.
- [x] Em feriado P1 dentro da janela: barra de release visível + marcador de feriado; Batman só em dia útil.
- [x] Cards com contexto colapsável; sem texto “Sem feriados…” quando vazio.
- [x] Cancelar release / limpar Batman não deixa plantão ativo no hero/capacidade.
- [x] Specs + ADR alinhados; sem rodízio global.

## Notas de implementação

- Extrair de `ReleasesBatmanModule.html` → `ReleasesModule.html` + `BatmanModule.html`.
- Remover `ReleasesBatmanModule` do `Index.html`.
- ADR 004.
