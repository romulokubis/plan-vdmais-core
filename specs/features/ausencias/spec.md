# Feature: Ausências

| Campo | Valor |
| --- | --- |
| Status | `implementada` |
| Spec de produto | `Spec_Engenharia_vd_Plus_Core.md` → `Ausencias_e_Eventos`, Capacidade, Ausências (tela), Permissões |
| Módulos | `AbsencesModule.html`; `getAbsences`, `saveAbsence`, `updateAbsence`, `cancelAbsence`, `getSquadMembers` em `Code.gs` |
| Aba | `Ausencias_e_Eventos` |

## Objetivo

Permitir que integrantes registrem férias/licenças (dias) e ausências parciais (horas), com impacto correto na capacidade, sem cadastro peer-to-peer entre colegas.

## Regras de negócio

1. `Modalidade = Dia`: zera dias úteis do intervalo; `Horas` vazia.
2. `Modalidade = Hora`: exige `Horas > 0`; desconta só essas horas no cruzamento com o período.
3. Linha legada sem `Modalidade`: `Horas` vazio = Dia; preenchido = Hora.
4. `Status = Cancelado` não entra na capacidade nem na lista padrão.
5. Colaborador só opera a própria ausência; `Tech Manager` (gestor) opera qualquer integrante.
6. Cancelar é exclusão lógica (`Status = Cancelado`).
7. Lista filtra por **ano** (obrigatório) e **mês** (opcional). Sem mês, retorna todas as ausências ativas que cruzam o ano.
8. Critério de inclusão: período `[Data_Inicio, Data_Fim]` sobrepõe o intervalo do filtro (ano ou mês/ano).
9. Com mês em branco, a tela agrupa os cards por mês do ano filtrado (só meses com dados). Ausência que começa no ano anterior e atravessa o ano filtrado aparece em janeiro.
10. Lista em grade de cards (padrão visual alinhado a Feriados & Recesso).

## Permissões

- Lista: qualquer usuário autenticado da app.
- Criar / editar / cancelar: integrante da squad + regra de alvo (próprio ou gestor).

## Critérios de aceite

- [x] Schema com ID, Modalidade, Observacao, Criado_Por, Status
- [x] Aba Ausências no front
- [x] Capacidade respeita Modalidade e Status
- [x] URL/Web App e demais módulos inalterados no fluxo feliz
- [x] Filtro de ano obrigatório na lista
- [x] Filtro de mês opcional; em branco carrega o ano inteiro
- [x] Visão anual organizada por mês
