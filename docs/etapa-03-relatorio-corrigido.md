# Relatório corrigido — Etapa 03 DEMO

## Escopo e localização

A implementação anterior da Etapa 03 foi encontrada fora da worktree correta:

- `C:\Users\User\Documents\osgestor`
- branch `feat/controle-manutencao-por-obra`
- arquivos principais: `database/demo-seed-etapa-03.sql`, `scripts/demo-seed-etapa-03.ts`, `scripts/restore-demo-etapa-03.ts` e testes/backend associados.

Esses arquivos não foram apagados, revertidos ou copiados. A implementação corrigida está somente nesta worktree:

- `C:\Users\User\Documents\osgestor-worktrees\demo-isolamento-seguro`
- branch `etapa-1/demo-isolamento-seguro`
- somente frontend DEMO, adaptador local, fixtures e `localStorage`.

## Implementação corrigida

A fixture agora preserva os 10 registros recentes legados e gera mais 33 OS distribuídas por 11 meses anteriores. O mês atual permanece coberto pelos registros recentes, inclusive com eventos dentro dos últimos 15 dias. As datas são calculadas em runtime, portanto não ficam presas ao ano/mês da execução original.

O estado mantém vínculos entre OS, obras, frotas e funcionários; os custos das OS possuem correspondência na manutenção financeira; abastecimentos têm histórico de 12 meses; lotações e contabilidade continuam locais. A janela financeira foi validada contra o total do dashboard.

## Volumes da fixture atual

| Módulo | Volume |
|---|---:|
| Obras | 3 |
| Frotas | 4 |
| Funcionários | 4 |
| Ordens de serviço | 43 |
| Serviços de OS | 29 |
| Produtos de OS | 40 |
| Abastecimentos | 16 |
| Lançamentos contábeis/manutenção | 45 |
| Lotações | 3 |
| Meses cobertos | 12 |

Também permanecem cenários de OS sem obra, status variados, naturezas interna/terceiro/material, importações fictícias, duplicidade e pendências por meio dos fluxos locais já existentes.

## Testes e build

- `npm run test:demo`: **19/19 aprovados** — os 17 testes previamente aprovados continuam passando, mais 2 testes novos de Etapa 03.
- `npm --prefix frontend run build:demo`: **aprovado**.
- Verificação de artefatos `public` e `dist`: aprovada.
- Nenhum SQL, migration, backend ou banco foi executado ou alterado.

## Validação local

O Vite DEMO foi iniciado em `http://127.0.0.1:5174`. As rotas SPA `/`, `/dashboard`, `/ordens-servico`, `/abastecimentos`, `/manutencao-financeira` e `/relatorios` responderam HTTP 200 e entregaram o shell frontend. A aplicação usa o adaptador local; não há transporte externo permitido.

## Inventário de operações 501

1. `POST /importacoes-os/:token/atualizar-seguras` — explicitamente não simulado; retorna 501 e não altera OS existentes.
2. Qualquer combinação de método/caminho sem handler DEMO — fallback do roteador, retorna 501 `DEMO_ENDPOINT_NOT_SIMULATED`.

Não foi encontrada outra operação explicitamente retornando 501. O fallback genérico é intencional para impedir chamadas silenciosas ou acesso externo. O item 1 permanece pendente para tratamento futuro.

## Pendências

- Simular `atualizar-seguras` em etapa posterior, com regras locais e testes próprios.
- Fazer validação visual interativa com navegador disponível; nesta sessão foi feito smoke test HTTP do servidor Vite e build dos artefatos.

A Etapa 04 não foi iniciada.
