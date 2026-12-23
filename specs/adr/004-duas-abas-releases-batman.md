# ADR 004 — Duas abas Releases e Batman; Batman canônico na mestre

| Campo | Valor |
| --- | --- |
| Status | Aceito |
| Data | 2026-12-23 |

## Contexto

A unificação em uma aba **Releases & Batman** (ADR implícito da feature `releases-batman`) eliminou regras divergentes, mas a densidade visual (calendário + overlays + hero + cronograma) e a dualidade entidade/escala confundem o usuário. Feriado P1 na grade apagava barras de release e o chip do Batman.

## Decisão

1. **Navegação:** duas abas — **Releases** (planejar) e **Batman** (plantão). Regras de negócio de plantão permanecem únicas.
2. **Batman canônico:** `Controle_Releases.Batman_Email` / `Batman_Nome`. `Escala_Sustentacao` é espelho (1 turno por `Controle_Release_ID`), sincronizado em atribuir, editar janela, limpar Batman e cancelar release.
3. **Calendário:** barras contínuas na janela incluindo feriado P1; feriado como marcador compacto; Batman do dia só em dia útil.
4. **Deploy:** header preferencial `ID_Deploy` (compatível com `ID_Release` legado).

## Consequências

- Spec `releases-batman` fica `superseded` quanto à navegação unificada.
- Capacidade/hero devem ignorar espelhos de releases canceladas.
- Remoção das colunas de janela no deploy fica para entrega futura (documentada no backlog da feature).
