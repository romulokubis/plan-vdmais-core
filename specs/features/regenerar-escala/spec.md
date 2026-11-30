# Feature: Regenerar escala de sustentação

| Campo | Valor |
| --- | --- |
| Status | `superseded` pela fase C do hub |
| Spec de produto | Escala / Releases & Batman |
| Módulos | `ReleasesBatmanModule.html`; `regenerateBatmanSchedule` / `getEscalaBatman` / `ensureEscalaSheet` em `Code.gs` |
| Sucessor | `specs/features/controle-de-releases-hub/spec.md` (fase C) |

## Objetivo (atual — fase C)

Tech Manager **atribui Batman** a uma release mestre: grava `Batman_Email`/`Batman_Nome` em `Controle_Releases` e espelha/atualiza **1 turno** em `Escala_Sustentacao` na janela da mestre. **Sem rodízio global.**

## Entrada

- `controleReleaseId` (obrigatório)
- `batmanEmail` (obrigatório; integrante com `Ativo_Escala = Sim`)

## Schema

Colunas no fim de `Escala_Sustentacao` (não alteram índices 1–8):

- `Release_Tribo_VD`
- `Controle_Release_ID`

Em `Controle_Releases` (fim): `Batman_Email`, `Batman_Nome`.

## Regras

1. Só `Tech Manager`.
2. Exige release ativa + Batman válido.
3. Upsert do turno com `Controle_Release_ID` = release (não apaga outros turnos).
4. Leitura de Batman na UI: entidade primeiro; escala só como legado.

## Interface

- Botão **Atribuir Batman** na aba Releases & Batman.
- Form de release (gestor) também pode setar Batman e espelhar ao salvar.

## Histórico

Versão anterior permitia rodízio por `quantidadeTurnos`/`duracaoSemanas` sem release — **descontinuada** na fase C do hub.
