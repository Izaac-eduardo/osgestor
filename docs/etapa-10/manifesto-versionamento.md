# Manifesto de preparação para versionamento

**Data:** 08/12/2026

## Estado vigente para publicação — revisão final de 10/12/2026

Esta seção é normativa e substitui as descrições históricas dos adendos abaixo. O estado preparado atualmente é o seguinte:

- A cadeia de schema é contínua de 001 a **053**. As migrations 046–053 devem ser versionadas na ordem; nenhuma migration histórica foi editada.
- O executor Docker usa `LATEST_MIGRATION=53`; o executor de publicação aceita explicitamente 039–053; o `compose.prod.yaml` aplica `--version=053`.
- `Dockerfile.migrations` copia os 53 SQLs. A migration 053 é aditiva e permite `servicos_os_execucoes.fim = NULL` para execuções incompletas.
- A validação vigente é backend 581/581, frontend/UI 19/19, builds backend/frontend aprovados e testes limpos/incrementais 001–053 aprovados.
- O conjunto a versionar está limitado a código, testes, migrations, infraestrutura, templates de ambiente e Markdown técnico sanitizado. Backups, dados operacionais, evidências binárias, exports e scripts one-off ficam fora do Git.

Os adendos posteriores a esta seção são registros históricos de execução e não definem a versão de schema, o inventário atual ou os critérios de publicação.

## Aditivo de 10/12/2026 — correção ARLA compartilhada

Foram alterados localmente `src/services/contabilidade-import.service.ts`, `src/services/maintenance-accounting-eligibility.ts`, `src/services/manutencao-financeira.service.ts` e `test/contabilidade-arla.test.ts`. A confirmação passou a neutralizar frota individual em saídas ARLA elegíveis e os relatórios passaram a aceitar qualquer subcentro para essa regra. Nenhuma migration, dependência, stack 18082, banco demonstrativo ou registro histórico foi alterado. Não houve staging, commit, push ou deploy.

Validação: builds backend/frontend aprovados; suíte backend descartável 581/581; imagens `osgestor-backend:etapa10-arla-compartilhada-20261210` e `osgestor-frontend:etapa10-arla-compartilhada-20261210`.
**Branch:** `feat/controle-manutencao-por-obra`
**HEAD/base local:** `e41888ba287a606b7142f3163a0d19296303c5f3` (`producao-atual` aponta para o mesmo commit).
**Escopo:** classificação e proteção local; nada foi staged ou removido.

## 1. Estado do Git

Antes das alterações deste manifesto, o inventário era de 98 arquivos rastreados modificados e 207 arquivos não rastreados, sem arquivos rastreados excluídos e sem conteúdo staged. Para cumprir a tarefa, `.gitignore` foi atualizado e este manifesto foi criado: o estado atual passa a 99 arquivos rastreados modificados e 208 não rastreados. O número 98 solicitado corresponde ao conjunto preexistente, listado abaixo sem `.gitignore`.

O delta local concentra código contábil, importador PoliOS, lotação histórica, relatórios de manutenção, UI, migrations, testes, publicação e documentos/evidências. A referência `origin/main` estava 26 commits atrás do HEAD local e zero à frente na última inspeção; não houve fetch. `producao-atual` é apenas a base local identificada: o commit e a versão de schema efetivamente implantados precisam ser confirmados por processo de publicação antes de se definir releases.

## 2. Regras do `.gitignore`

Adicionei proteção para arquivos locais de credenciais/chaves, backups e temporários, logs, configuração `.vscode`, arquivos CSV de homologação, pastas convencionais de uploads/exports/planilhas/dados/relatórios reais, reconciliação operacional e diretórios específicos de exportação/evidência. Mantive exceções explícitas para `.env.example`, `.env.test.example`, `.env.docker.example`, `.env.prod.example` e outros templates `*.example`.

Não apliquei exclusões globais a `.sql`, `.json`, `.pdf`, `.xlsx`, código, migrations ou fixtures. As migrations 046–052, fontes, testes e arquivos de configuração de publicação permanecem visíveis ao Git. Os padrões de relatório/exportação são limitados a diretórios de dados gerados e evidências conhecidos.

Regras novas verificadas com `git check-ignore -v`:

| Amostra | Resultado esperado | Resultado |
| --- | --- | --- |
| `.env` | Ignorado | Confirmado |
| `.env.prod.example` | Visível (exceção de template) | Confirmado |
| `backups/db.dump` | Ignorado | Confirmado |
| `logs/app.log` | Ignorado | Confirmado |
| `frotas_homologacao.csv` | Ignorado | Confirmado |
| `docs/reconciliacao-013009OS/itens.csv` | Ignorado | Confirmado |
| `docs/etapa-10/exemplos/evidencias-polios-real.json` | Ignorado | Confirmado |
| `docs/etapa-9/exemplos/mao-de-obra-demonstrativo-ficticio.pdf` | Ignorado como saída de exemplo | Confirmado |
| `database/migrations/052_contabilidade_identidade_ocorrencia.sql` | Visível | Confirmado |
| `src/imports/contabilidade-arla.ts` | Visível | Confirmado |
| `test/backend-test-summary.test.ts` | Visível | Confirmado |
| `scripts/backend-test-summary.ts` | Visível | Confirmado |
| `frontend/src/components/reports/InternalLaborSection.tsx` | Visível | Confirmado |

O Git não removeu nem alterou o índice. Se algum arquivo antes não rastreado passou a corresponder às novas regras, ele permanece no disco e simplesmente deixa de aparecer em `git ls-files --others --exclude-standard`; não executei limpeza.

## 3. Segurança e revisão de conteúdo

- `.env` local existe, contém parâmetros de conexão e está ignorado. Valores não foram impressos nem copiados para este documento.
- Os templates de ambiente são candidatos a versionamento, sujeitos à confirmação de que seus valores são placeholders.
- A busca em arquivos rastreados por padrões de credenciais/chaves encontrou ocorrências de senhas/tokens de teste nos testes de autenticação/autorização. São fixtures de teste; nenhuma chave privada ou credencial operacional foi identificada. Valores não são reproduzidos aqui.
- Não foram encontrados arquivos de backup PostgreSQL nas extensões pesquisadas. Dumps, SQL compactado, arquivos de chave/certificado e arquivos temporários agora possuem regras de exclusão.
- Dados reais e operacionais detectados: os dois CSVs de homologação, arquivos de reconciliação de O.S., exports com dados reais de mão de obra e evidências reais PoliOS/lotações. Permanecem no disco e não são candidatos a versionamento.
- Há referências a caminhos absolutos locais em alguns scripts/documentos técnicos. Não as reproduzo. Documentos com tais referências ou conteúdo de operação real ficam em revisão local até saneamento.
- A leitura estática de fontes rastreadas não substitui uma varredura especializada de segredo na revisão final de release.

### Documentação técnica

Os relatórios Markdown recém-criados podem conter caminhos locais, nomes de ambientes, totais ou contexto operacional. A recomendação é versionar somente depois de sanitização manual. Os documentos `README.md` das etapas 7 e 8 também ficam pendentes de revisão. Não versione os arquivos estruturados/exports listados no apêndice de locais. O presente manifesto foi redigido sem valores de credenciais nem conteúdo transcrito de registros reais.

## 4. Classificação individual: 98 modificados antes desta tarefa

Todos os caminhos abaixo são candidatos a versionamento após revisão do diff; são código, configuração ou testes rastreados. O `.gitignore` atual e este manifesto são alterações adicionais desta tarefa e não fazem parte dos 98:

```text
Dockerfile.migrations
compose.prod.yaml
database/tests/abastecimentos-historico.test.ts
database/tests/abastecimentos-import-cancel.test.ts
database/tests/frotas-terceiras.http.test.ts
database/tests/frotas.http.test.ts
database/tests/poli-item-categorias-030.test.ts
database/tests/poli-item-categorias-031.test.ts
database/tests/usuarios-sessoes.test.ts
frontend/src/components/accounting/SharedDecisionSection.tsx
frontend/src/components/accounting/SharedDecisionSection.ui.test.tsx
frontend/src/components/reports/MaintenanceFleetExportSection.tsx
frontend/src/components/reports/ReportsFilters.tsx
frontend/src/pages/FrotasPage.tsx
frontend/src/pages/ImportarContabilidadePage.tsx
frontend/src/pages/ImportarOsPage.tsx
frontend/src/pages/ManutencaoFinanceiraPage.tsx
frontend/src/pages/RelatoriosPage.tsx
frontend/src/services/maintenance.ts
frontend/src/styles/maintenance.css
frontend/src/types/accounting-decision.ts
frontend/src/types/maintenance.ts
frontend/src/types/reports.ts
frontend/vite.config.ts
package.json
scripts/deploy-migration.ts
scripts/docker-migrate.ts
src/config/test-database-guard.ts
src/controllers/contabilidade-import.controller.ts
src/controllers/importacoes-os.controller.ts
src/controllers/manutencao-financeira.controller.ts
src/imports/contabilidade-decision.ts
src/imports/contabilidade-duplicates.ts
src/imports/contabilidade-preview.ts
src/imports/contabilidade-review.ts
src/imports/contabilidade.ts
src/imports/poli-os.ts
src/routes/contabilidade-import.routes.ts
src/routes/index.ts
src/routes/manutencao-financeira.routes.ts
src/services/contabilidade-import.service.ts
src/services/importacoes-os-resolucoes.service.ts
src/services/maintenance-accounting-eligibility.ts
src/services/manutencao-financeira-excel.service.ts
src/services/manutencao-financeira-pdf.service.ts
src/services/manutencao-financeira-report-model.ts
src/services/manutencao-financeira-report.service.ts
src/services/manutencao-financeira.service.ts
test/abastecimento-audit.test.ts
test/abastecimento-destino-frota.test.ts
test/abastecimento-http-permissions.test.ts
test/abastecimentos-base.test.ts
test/abastecimentos-bicos.test.ts
test/abastecimentos-consumo-frota.test.ts
test/abastecimentos-entradas-frota-direta.test.ts
test/abastecimentos-entradas-relatorio.test.ts
test/abastecimentos-exclusao-http-vinculo.test.ts
test/abastecimentos-exclusao.test.ts
test/abastecimentos-historico-bico.test.ts
test/abastecimentos-historico-drilldown.test.ts
test/abastecimentos-historico-edit.test.ts
test/abastecimentos-historico.test.ts
test/abastecimentos-import-audit.test.ts
test/abastecimentos-manual.test.ts
test/abastecimentos-relatorio-media.test.ts
test/abastecimentos-relatorios-granularidade.test.ts
test/abastecimentos-relatorios.test.ts
test/abastecimentos-substituicao.test.ts
test/admin-users.test.ts
test/authentication-audit.test.ts
test/authentication.test.ts
test/authorization.test.ts
test/cadastros-operacionais-audit.test.ts
test/classificacao-importacao.test.ts
test/classificacao-servicos.test.ts
test/contabilidade-decision-blocks.test.ts
test/contabilidade-import-transactional.test.ts
test/contabilidade-import.test.ts
test/contabilidade-pending-shared.test.ts
test/contabilidade-preview.test.ts
test/contabilidade-review-flow.integration.test.ts
test/deploy-migration-runner.test.ts
test/desempenho-oficina-export.test.ts
test/fase-072-integrated.test.ts
test/fase-3-transacional.test.ts
test/frota-identificadores.test.ts
test/helpers/http-auth.ts
test/importacoes-os-audit.test.ts
test/incremental-preview-regression.test.ts
test/lancador-os.test.ts
test/obra-identificadores.test.ts
test/ordens-servico-audit.test.ts
test/ordens-servico-http-permissions.test.ts
test/ordens-servico-reclassificacao.test.ts
test/ordens-servico-sem-obra.test.ts
test/servicos-categorias-gerenciais.test.ts
test/status-importacao.test.ts
test/valor-total-original.test.ts
```

## 5. Classificação individual: 207 não rastreados

### Candidatos a versionamento após revisão funcional

**Migrations (7):**

```text
database/migrations/046_contabilidade_vinculo_obra.sql
database/migrations/047_contabilidade_permitir_periodos_sobrepostos.sql
database/migrations/048_contabilidade_assinatura_conteudo.sql
database/migrations/049_contabilidade_previas_persistentes.sql
database/migrations/050_contabilidade_evidencia_obra.sql
database/migrations/051_historico_lotacao.sql
database/migrations/052_contabilidade_identidade_ocorrencia.sql
```

**Novos arquivos de produto e testes (37):**

```text
frontend/src/components/accounting/AccountingWorkCell.tsx
frontend/src/components/reports/InternalLaborSection.tsx
frontend/src/components/reports/InternalLaborSection.ui.test.tsx
frontend/src/components/reports/MaintenancePartsSection.tsx
frontend/src/components/reports/MaintenancePartsSection.ui.test.tsx
frontend/src/components/reports/MaintenanceScopeFilters.tsx
frontend/src/components/reports/MaintenanceScopeFilters.ui.test.tsx
frontend/src/pages/LotacaoFrotasPage.tsx
frontend/src/styles/internal-labor.css
frontend/src/styles/lotacao.css
frontend/src/styles/maintenance-parts.css
frontend/src/utils/salary-validation.ts
src/imports/contabilidade-arla.ts
src/imports/contabilidade-normalized-signature.ts
src/imports/mapa-equipamentos.ts
src/routes/lotacao.routes.ts
src/services/contabilidade-obra.service.ts
src/services/lotacao.service.ts
src/services/maintenance-execution-model.ts
src/services/maintenance-internal-labor-excel.ts
src/services/maintenance-parts-model.ts
src/services/obra-resolver.service.ts
test/backend-test-summary.test.ts
test/contabilidade-arla.test.ts
test/contabilidade-fleet-assignment.test.ts
test/contabilidade-normalized-signature.test.ts
test/contabilidade-obra.test.ts
test/contabilidade-partial.test.ts
test/deploy-migrations-isolated.integration.test.ts
test/helpers/contabilidade-work-fixture.ts
test/lotacao.test.ts
test/maintenance-execution-association.test.ts
test/maintenance-execution-model.test.ts
test/maintenance-parts-model.test.ts
test/maintenance-unified.test.ts
test/manutencao-financeira-internal-excel.test.ts
test/manutencao-financeira-internal-pdf.test.ts
```

**Runner obrigatório pelo `package.json` (2):** `scripts/backend-test-summary.ts` e `scripts/run-backend-test-suite.ts`. A fixture `scripts/fixtures/internal-labor-demo.ts` é sintética e determinística, candidata a acompanhar testes/geração de exemplo após confirmar que não contém dados operacionais.

### Permanecer local, ignorado ou em revisão

**Editor e dados de homologação (3):**

```text
.vscode/settings.json
frotas_homologacao.csv
prefixos_homologacao.csv
```

**Documentação e artefatos (136 no inventário anterior, mais o manifesto atual):** os 18 caminhos abaixo foram individualmente encontrados; os binários/JSON/CSV de evidência permanecem locais. Markdown técnico só deve ser versionado após revisão de caminhos locais, dados reais, totais e identificadores.

```text
docs/etapa-10/adaptacao-mapa-equipamentos.md
docs/etapa-10/auditoria-duplicidades.md
docs/etapa-10/auditoria-importacao-multiplas-abas.md
docs/etapa-10/auditoria-rascunhos-arla.md
docs/etapa-10/auditoria.md
docs/etapa-10/correcao-duplicidades.md
docs/etapa-10/correcao-falhas-testes.md
docs/etapa-10/correcao-importacao-multiplas-abas.md
docs/etapa-10/correcao-rascunhos-arla.md
docs/etapa-10/preparacao-versionamento.md
docs/etapa-10/validacao-lotacao-real.md
docs/etapa-10/validacao-migrations.md
docs/etapa-10/validacao-polios-real.md
docs/etapa-10/validacao-testes.md
docs/etapa-5/auditoria-final/relatorio.md
docs/etapa-5/auditoria-telas/relatorio.md
docs/etapa-7/README.md
docs/etapa-8/README.md
```

Os demais arquivos de documentação anteriormente não rastreados estão organizados nos diretórios de exportação/evidência cobertos abaixo. Eles não são código necessário; não versionar automaticamente.

**Exports de dados/evidências reais e saídas geradas — locais (nomes exatos):**

```text
docs/etapa-10/exemplos/evidencias-lotacao-real.json
docs/etapa-10/exemplos/evidencias-polios-real.json
docs/etapa-10/exemplos/mao-de-obra-polios-real.pdf
docs/etapa-10/exemplos/mao-de-obra-polios-real.xlsx
docs/etapa-5/exportacoes/correcao-final-2026-09/desempenho-oficina.pdf
docs/etapa-5/exportacoes/correcao-final-2026-09/desempenho-oficina.xlsx
docs/etapa-5/exportacoes/correcao-final-2026-09/manutencao-por-frota.pdf
docs/etapa-5/exportacoes/correcao-final-2026-09/manutencao-por-frota.xlsx
docs/etapa-5/exportacoes/desempenho-oficina-2026-09.pdf
docs/etapa-5/exportacoes/desempenho-oficina-2026-09.xlsx
docs/etapa-5/exportacoes/manutencao-por-frota-2026-09.pdf
docs/etapa-5/exportacoes/manutencao-por-frota-2026-09.xlsx
docs/etapa-5/exportacoes/padronizados-2026-09/desempenho-oficina.pdf
docs/etapa-5/exportacoes/padronizados-2026-09/desempenho-oficina.xlsx
docs/etapa-5/exportacoes/padronizados-2026-09/gastos-por-obra.pdf
docs/etapa-5/exportacoes/padronizados-2026-09/gastos-por-obra.xlsx
docs/etapa-5/exportacoes/padronizados-2026-09/gastos-por-veiculo.pdf
docs/etapa-5/exportacoes/padronizados-2026-09/gastos-por-veiculo.xlsx
docs/etapa-5/exportacoes/padronizados-2026-09/manutencao-por-frota.pdf
docs/etapa-5/exportacoes/padronizados-2026-09/manutencao-por-frota.xlsx
docs/etapa-5/exportacoes/padronizados-2026-09/ordens-servico.pdf
docs/etapa-5/exportacoes/padronizados-2026-09/os-por-semana.pdf
docs/etapa-5/exportacoes/padronizados-2026-09/os-por-semana.xlsx
docs/etapa-7/exemplos/dezembro-obra-pagina-1.png
docs/etapa-7/exemplos/dezembro-obra-pagina-2.png
docs/etapa-7/exemplos/dezembro-obra.pdf
docs/etapa-7/exemplos/dezembro-obra.xlsx
docs/etapa-7/exemplos/dezembro-sem-obra-pagina-1.png
docs/etapa-7/exemplos/dezembro-sem-obra.pdf
docs/etapa-7/exemplos/dezembro-sem-obra.xlsx
docs/etapa-7/exemplos/manifesto.json
docs/etapa-7/exemplos/novembro-compartilhadas-pagina-1.png
docs/etapa-7/exemplos/novembro-compartilhadas-pagina-2.png
docs/etapa-7/exemplos/novembro-compartilhadas-pagina-3.png
docs/etapa-7/exemplos/novembro-compartilhadas.pdf
docs/etapa-7/exemplos/novembro-compartilhadas.xlsx
docs/etapa-7/exemplos/novembro-frota-pagina-1.png
docs/etapa-7/exemplos/novembro-frota-pagina-2.png
docs/etapa-7/exemplos/novembro-frota.pdf
docs/etapa-7/exemplos/novembro-frota.xlsx
docs/etapa-7/exemplos/novembro-geral.pdf
docs/etapa-7/exemplos/novembro-geral.xlsx
docs/etapa-7/validacao/baseline.json
docs/etapa-7/validacao/comparacao.json
docs/etapa-7/validacao/interface.json
docs/etapa-7/validacao/pdf-layout.json
docs/etapa-7/validacao/tela-compartilhadas-desktop.png
docs/etapa-7/validacao/tela-compartilhadas-mobile.png
docs/etapa-7/validacao/tela-geral-desktop.png
docs/etapa-7/validacao/tela-obra-desktop.png
docs/etapa-7/validacao/tela-relatorios.png
docs/etapa-7/validacao/testes-backend.tap
docs/etapa-8/exemplos/dezembro-consumo-sem-unidade-confirmada-ranking.png
docs/etapa-8/exemplos/dezembro-consumo-sem-unidade-confirmada.pdf
docs/etapa-8/exemplos/dezembro-consumo-sem-unidade-confirmada.xlsx
docs/etapa-8/exemplos/dezembro-obra-ranking.png
docs/etapa-8/exemplos/dezembro-obra.pdf
docs/etapa-8/exemplos/dezembro-obra.xlsx
docs/etapa-8/exemplos/manifesto.json
docs/etapa-8/exemplos/novembro-despesas-compartilhadas-ranking.png
docs/etapa-8/exemplos/novembro-despesas-compartilhadas.pdf
docs/etapa-8/exemplos/novembro-despesas-compartilhadas.xlsx
docs/etapa-8/exemplos/novembro-frota-pa07-ranking.png
docs/etapa-8/exemplos/novembro-frota-pa07.pdf
docs/etapa-8/exemplos/novembro-frota-pa07.xlsx
docs/etapa-8/exemplos/novembro-geral-ranking.png
docs/etapa-8/exemplos/novembro-geral.pdf
docs/etapa-8/exemplos/novembro-geral.xlsx
docs/etapa-8/validacao/auditoria-fontes.json
docs/etapa-8/validacao/baseline.json
docs/etapa-8/validacao/comparacao.json
docs/etapa-8/validacao/interface.json
docs/etapa-8/validacao/pdf-layout.json
docs/etapa-8/validacao/ranking-consumo-sem-unidade.png
docs/etapa-8/validacao/ranking-custo-desktop.png
docs/etapa-8/validacao/tela-compartilhadas-desktop.png
docs/etapa-8/validacao/tela-compartilhadas-mobile.png
docs/etapa-8/validacao/tela-geral-desktop.png
docs/etapa-8/validacao/tela-obra-desktop.png
docs/etapa-8/validacao/tela-relatorios.png
docs/etapa-8/validacao/testes-backend-etapa9.tap
docs/etapa-8/validacao/testes-backend.tap
docs/etapa-9/exemplos/mao-de-obra-dados-reais.pdf
docs/etapa-9/exemplos/mao-de-obra-dados-reais.xlsx
docs/etapa-9/exemplos/mao-de-obra-demonstrativo-ficticio-pagina-1.png
docs/etapa-9/exemplos/mao-de-obra-demonstrativo-ficticio-pagina-2.png
docs/etapa-9/exemplos/mao-de-obra-demonstrativo-ficticio-pagina-31.png
docs/etapa-9/exemplos/mao-de-obra-demonstrativo-ficticio.pdf
docs/etapa-9/exemplos/mao-de-obra-demonstrativo-ficticio.xlsx
docs/etapa-9/validacao-excel.json
docs/etapa-9/validacao-pdf.json
docs/reconciliacao-013009OS/analise-direcionada/analise-direcionada.md
docs/reconciliacao-013009OS/analise-direcionada/conflitos-status-detalhados.csv
docs/reconciliacao-013009OS/analise-direcionada/itens-pendencias-detalhada.csv
docs/reconciliacao-013009OS/analise-direcionada/resumo.json
docs/reconciliacao-013009OS/analise-direcionada/servicos-classificacao-detalhada.csv
docs/reconciliacao-013009OS/divergencias.csv
docs/reconciliacao-013009OS/itens.csv
docs/reconciliacao-013009OS/ordens-servico.csv
docs/reconciliacao-013009OS/plano-correcao/itens-insercao-aprovacao.csv
docs/reconciliacao-013009OS/plano-correcao/plano-correcao.md
docs/reconciliacao-013009OS/plano-correcao/propostas-correcao.csv
docs/reconciliacao-013009OS/plano-correcao/resumo.json
docs/reconciliacao-013009OS/plano-correcao/servicos-correcao-condicionada.csv
docs/reconciliacao-013009OS/plano-correcao/status-revisao-operacional.csv
docs/reconciliacao-013009OS/plano-correcao/valores-correcao-aprovacao.csv
docs/reconciliacao-013009OS/reconciliacao-013009OS.xlsx
docs/reconciliacao-013009OS/resumo.json
docs/reconciliacao-013009OS/segunda-analise/causas-financeiras.csv
docs/reconciliacao-013009OS/segunda-analise/classificacoes-incertas.csv
docs/reconciliacao-013009OS/segunda-analise/conflitos-status.csv
docs/reconciliacao-013009OS/segunda-analise/itens-ausentes.csv
docs/reconciliacao-013009OS/segunda-analise/itens-confirmados.csv
docs/reconciliacao-013009OS/segunda-analise/itens-valores-divergentes.csv
docs/reconciliacao-013009OS/segunda-analise/ordens-servico-segunda-analise.csv
docs/reconciliacao-013009OS/segunda-analise/possiveis-duplicidades.csv
docs/reconciliacao-013009OS/segunda-analise/reconciliacao-013009OS-segunda-analise.xlsx
docs/reconciliacao-013009OS/segunda-analise/resumo.json
docs/reconciliacao-013009OS/sincronizacao-incremental/relatorio-tecnico.md
```

**Scripts não necessários ao runtime e pendentes de revisão individual (21):**

```text
scripts/_etapa9-audit.mjs
scripts/analyze-os-directed.ts
scripts/audit-maintenance-parts.ts
scripts/generate-internal-labor-pdf-examples.ts
scripts/generate-maintenance-parts-examples.ts
scripts/generate-maintenance-unified-examples.ts
scripts/investigate-maintenance-period-readonly.ts
scripts/prepare-os-correction-plan.ts
scripts/reconcile-os-preview.ts
scripts/reconcile-os-second-preview.ts
scripts/recover-test-admin.ts
scripts/validate-internal-labor-excel.mjs
scripts/validate-internal-labor-pdf.mjs
scripts/validate-maintenance-exports.ts
scripts/validate-maintenance-parts-pdf-layout.mjs
scripts/validate-maintenance-parts-ui.ts
scripts/validate-maintenance-parts.ts
scripts/validate-maintenance-pdf-layout.mjs
scripts/validate-maintenance-ui.ts
scripts/validate-maintenance-unified.ts
```

`scripts/recover-test-admin.ts` altera credencial de usuário e exige revisão própria; `scripts/_etapa9-audit.mjs` é temporário. Scripts de geração/validação podem ser versionados somente se forem ferramentas estáveis, parametrizadas e sem caminhos ou dados reais.

### Conferência de contagem dos 207

| Destino | Quantidade | Observação |
| --- | ---: | --- |
| Versionáveis de código, migrations e testes (após revisão) | 46 | 7 migrations + 12 frontend + 10 backend + 15 testes + 2 scripts do runner |
| Documentação/evidências | 137 | Inclui relatórios técnicos revisáveis e artefatos locais de empresa; nomes listados acima |
| Scripts auxiliares restantes | 20 | Ferramentas one-off; não entram automaticamente |
| Fixture sintética auxiliar | 1 | `scripts/fixtures/internal-labor-demo.ts`; versionar somente após checagem de conteúdo e necessidade |
| Editor e dados de homologação | 3 | Local |
| **Total no snapshot inicial** | **207** | Incluía `docs/etapa-10/preparacao-versionamento.md`; este manifesto adiciona o 208º arquivo não rastreado bruto. As regras novas fazem 122 itens desse inventário aparecerem como ignorados; permanecem no disco. |

Nota: a primeira linha de código versionável conta `scripts/backend-test-summary.ts` e `scripts/run-backend-test-suite.ts`; a fixture fictícia permanece sob revisão. Não há dependências novas: `package.json`/lockfiles existentes devem ser revisados com o commit funcional correspondente, sem incluir `node_modules`.

## 6. Arquivos que devem permanecer locais

Além dos arquivos de evidência enumerados acima, permanecem locais `.vscode/settings.json`, `frotas_homologacao.csv`, `prefixos_homologacao.csv`, `.env`, backups, logs, outputs PDF/XLSX/PNG/JSON/TAP, arquivos de reconciliação e scripts temporários. Nenhum foi apagado. Um arquivo ignorado não é automaticamente seguro para publicação: antes de versionar documentação, confirmar que contém dados fictícios ou sanitizados.

## 7. Infraestrutura e migrations

Registro histórico anterior: as migrations 046–052 estavam presentes localmente e o mecanismo de publicação então executava até 052. O estado vigente desta revisão é 001–053: a migration 053 foi adicionada ao executor e aos testes de instalação limpa, atualização incremental desde 045, segunda execução e falha/rollback. O relatório histórico permanece apenas como evidência da rodada anterior.

Compose estático foi validado. A construção efetiva das imagens segue pendente porque o Docker Engine local não estava disponível; validação estática não substitui `docker build`. A última limitação conhecida do executor antigo era 044, mas a versão aplicada em produção é desconhecida. Confirmá-la antes de selecionar migrations para publicação; não presumir que produção esteja em 045.

## 8. Proposta de commits — sem staging

Esta é uma proposta de agrupamento; cada conjunto é deliberadamente revisado antes de qualquer `git add`.

1. **Executor de migrations e publicação:** `Dockerfile.migrations`, `compose.prod.yaml`, `scripts/deploy-migration.ts`, `scripts/docker-migrate.ts`, as sete migrations listadas na seção 5 e `test/deploy-migration-runner.test.ts`, `test/deploy-migrations-isolated.integration.test.ts`. Incluir dependências/configuração só após conferir o diff correspondente.
2. **Importação contábil:** arquivos modificados em `src/imports/`, `src/controllers/contabilidade-import.controller.ts`, rotas/serviço contábil, `frontend/src/pages/ImportarContabilidadePage.tsx`, `frontend/src/components/accounting/SharedDecisionSection.tsx`, tipos de decisão, migrations relacionadas (não dividir o schema de sua funcionalidade), e testes contábeis novos/alterados.
3. **PoliOS, obra e lotação:** `src/imports/poli-os.ts`, `src/imports/mapa-equipamentos.ts`, `src/services/contabilidade-obra.service.ts`, `src/services/lotacao.service.ts`, `src/services/obra-resolver.service.ts`, `src/routes/lotacao.routes.ts`, `frontend/src/pages/ImportarOsPage.tsx`, `frontend/src/pages/LotacaoFrotasPage.tsx`, `frontend/src/pages/FrotasPage.tsx`, estilos relacionados, migrations 046/050/051 e testes correspondentes.
4. **Relatórios de manutenção:** serviços/modelos de relatório, controllers/routes, `frontend/src/pages/ManutencaoFinanceiraPage.tsx`, `frontend/src/pages/RelatoriosPage.tsx`, `frontend/src/components/reports/*` versionáveis, tipos, estilos e testes. Excluir evidências/exportações reais.
5. **Parser do runner:** `scripts/backend-test-summary.ts`, `scripts/run-backend-test-suite.ts`, `test/backend-test-summary.test.ts` e as alterações necessárias em `package.json`.
6. **Documentação técnica sanitizada:** somente Markdown aprovado após remover caminhos absolutos e dados operacionais. Excluir todos os exports reais e as pastas de evidências; este manifesto pode acompanhar o commit de documentação após revisão final.

Os commits 2–4 são grupos de revisão, não listas de staging prontas. O inventário integral das alterações rastreadas está na seção 4. Não foram executadas operações de staging.

## 9. Validação desta tarefa

- Teste direcionado do parser/runner: **5/5 aprovados**; execução filtrada através de `npm.cmd run test:backend` reportou 5 testes, 5 aprovados, nenhum reprovado/ignorado/cancelado.
- Build backend: **aprovado** (`npm.cmd run build`).
- `git check-ignore -v`: padrões de credenciais, backups, logs e dados reais confirmados; migrations, código, testes, runner e templates `.env` permanecem visíveis.
- `git diff --check`: executado após as alterações; resultado reportado no encerramento.
- Sem execução de suíte completa nesta tarefa. Sem acesso à VPS, staging, commit, push, reset, clean, stash ou deploy.

## 10. Pendências antes de qualquer publicação

1. Revisar conteúdo e diff de cada commit funcional.
2. Sanitizar Markdown técnico e confirmar se fixtures nominadas como fictícias realmente não contêm informações reais.
3. Confirmar commit e migration efetivamente ativos em produção por canal autorizado.
4. Repetir build real de imagens quando Docker Engine estiver disponível.
5. Fazer varredura final de segredos e validar os templates de ambiente.

Nenhum arquivo foi excluído ou removido do índice. Aguardando autorização para qualquer operação de staging ou publicação.

## Adendo — resultado final da validação Docker (08/12/2026)

Atualiza as pendências Docker registradas nas seções 7 e 10:

- `.dockerignore`: versionar a exceção `!/scripts/deploy-migration.ts`, posicionada depois de `/scripts/*`; as demais proteções foram mantidas.
- `Dockerfile.migrations`: versão vigente inclui explicitamente os SQL 001–053. Nenhuma migration SQL histórica foi editada.
- Builds efetivos aprovados para backend, frontend e migrations, com tags exclusivas `osgestor-backend:etapa10-20261208`, `osgestor-frontend:etapa10-20261208` e `osgestor-migrations:etapa10-20261208`.
- O registro histórico desta validação foi encerrado na 052; a versão vigente acrescenta a 053. O executor atual aceita 039–053, e o runner de instalação/upgrade valida 001–053 em banco descartável.
- Compose de integração usou projeto, recursos e credenciais sintéticas exclusivos. Os sete contêineres, volumes, redes e imagens preexistentes permaneceram preservados. A evidência completa está no adendo de `validacao-integracao-final.md`.
- O manifesto proposto para o commit de infraestrutura/publicação deve incluir `.dockerignore` e `Dockerfile.migrations`, além dos arquivos já listados no item 1 da seção 8. O arquivo novo `docs/etapa-10/auditoria-dependencias.md` é documentação candidata e deve passar pela revisão de conteúdo já prevista antes do versionamento.
- As contagens finais foram 576/576 backend agregado e 15/15 frontend UI. Builds aprovados; alerta de bundle frontend >500 kB permanece.
- `npm audit`: backend 14 (7 moderadas, 6 altas, 1 crítica; todas permanecem no conjunto omitindo dev); frontend 5 (1 moderada, 4 altas; 3 omitindo dev). Não houve mudança em dependências/lockfiles. Detalhes em `docs/etapa-10/auditoria-dependencias.md`.

As afirmações anteriores de Docker indisponível, imagem migrations falha e execução pendente ficam substituídas por este adendo e pelo adendo final de `validacao-integracao-final.md`. Nenhum staging, commit, push, reset, clean, stash, deploy ou acesso à VPS foi feito.

A limpeza removeu somente o Compose temporário `osgestor-etapa10-int-20261208` (4 contêineres próprios, 1 volume e 3 redes), a imagem temporária do runner completo e o diretório temporário com credenciais fictícias. As imagens finais backend/frontend/migrations com tags `etapa10-20261208` foram mantidas. Os sete contêineres anteriores foram conferidos novamente e conservaram os IDs e estados listados acima.

## Adendo — dependências após remediação autorizada (08/12/2026)

A atualização alterou os manifestos e lockfiles do backend e frontend: `package.json`, `package-lock.json`, `frontend/package.json` e `frontend/package-lock.json`. O backend passou a instalar SheetJS 0.20.3 do CDN oficial, fixado por URL e integridade no lockfile. A árvore ExcelJS manteve 8 achados de produção (6 moderados e 2 altos); a atualização não pode ser considerada completa para publicação sem decidir a remediação compatível dessa cadeia. Frontend com `npm audit` e `npm audit --omit=dev` zerados.

O teste completo backend continuou em 576/576 e o frontend em 15/15; builds nativos e imagens Docker pós-atualização aprovados. A comparação financeira em banco descartável coincidiu integralmente com o baseline. Detalhes, versões, advisories e limitações estão em `docs/etapa-10/correcao-dependencias.md` e no adendo de `auditoria-dependencias.md`.

Proposta de commit: incluir os dois manifests/lockfiles com o grupo de tratamento de dependências, preservando o script `test:backend` já existente. Incluir os três relatórios técnicos somente após revisão do conteúdo; nenhum dado operacional de empresa, arquivo real, segredo ou output gerado deve integrar esses commits. A existência de oito findings no backend é pendência explícita de liberação, não evidência de risco zero.

Validação desta atualização: `npm audit` backend 8 (6 moderadas, 2 altas; idem omit-dev), frontend 0 (idem omit-dev); 576 backend e 15 frontend aprovados; builds nativos e das imagens `osgestor-backend:etapa10-sec-20261208`, `osgestor-frontend:etapa10-sec-20261208` e `osgestor-migrations:etapa10-sec-20261208` aprovados. Comparação outubro–dezembro igual ao baseline da etapa 8; `git diff --check` será registrado após a finalização dos relatórios.

## Adendo — investigação final da cadeia ExcelJS (08/12/2026)

Após a remediação controlada, `package.json` e `package-lock.json` do backend incluem somente os overrides transitivos escopados a ExcelJS: `unzipper@0.12.5` e `uuid@11.1.1`. Os cinco findings moderados restantes derivam do advisory de `glob@7.2.3`; nenhum override fora da faixa semver foi mantido. Versionar esses dois arquivos junto com a documentação de tratamento de dependências. Versionar também `docs/etapa-10/risco-residual-exceljs.md` após revisão, sem incluir dumps, planilhas, PDFs ou credenciais dos diretórios temporários.

Verificações desta etapa: 576/576 testes backend e 15/15 frontend; builds nativos aprovados; imagem backend final `osgestor-backend:etapa10-exceljs-final-20261208`. `npm audit` e `npm audit --omit=dev` do backend ainda reportam 5 moderados e não devem ser descritos como limpos; frontend permanece em zero. O residual e a recomendação de publicação estão em `risco-residual-exceljs.md`. A validação dentro do contêiner teve limitação de DNS (`EAI_AGAIN`), registrada no relatório.

O projeto Docker `osgestor-etapa10-sec-20261208` em `localhost:18082` foi preservado. O ensaio adicional isolado `osgestor-exceljs-final-20261208` usa `localhost:18083` e também permanece disponível. Os comandos delimitados para eventual remoção futura constam no relatório de risco e não foram executados. Não houve staging, commit, push, deploy ou acesso à VPS.
## Adendo — validação da stack 18083 (09/12/2026)

A stack demonstrativa `osgestor-exceljs-final-20261208` foi identificada em `localhost:18083`. Somente o serviço frontend foi recriado com a tag `osgestor-frontend:etapa10-lotacao-20261209`; o projeto 18082, os demais contêineres, bancos, volumes e dados demonstrativos foram preservados.

O banco 18083 é `osgestor_docker_test`, com 53 migrations aplicadas; a coluna `lancamentos_contabeis.planilha_indice` foi criada pela migration 052 e a migration 053 tornou `servicos_os_execucoes.fim` anulável. A falha anterior ocorreu exclusivamente no banco local `oficina_teste_fase051`, que não foi alterado.

Resultados: backend 576/576, frontend 15/15, builds aprovados, `git diff --check` aprovado. Totais HTTP do demonstrativo permaneceram R$14.479,75 de custo efetivo, R$4.100,00 de mão de obra informativa, R$18.579,75 gerencial e R$13.300,00 em abastecimentos. Não houve confirmação de fixtures, staging, commit, push, deploy ou acesso à VPS.
## Adendo — Bloco 1 (09/12/2026)

- Frontend da stack demonstrativa 18083 reconstruído com a tag `osgestor-frontend:etapa10-lotacao-20261209b`; somente o serviço frontend foi recriado.
- Alterações funcionais locais: histórico de lotação em janela com estados de carregamento/erro/vazio e campos de evidência; encerramento explícito de prévia contábil sem itens elegíveis.
- Fixture complementar criada: `docs/etapa-10/validacao-manual/fixtures/11_FICTICIO_PoliOS_um_servico_multiplos_executores.xlsx`.
- Parser PoliOS: defeito confirmado na associação de executor em linha física sem identidade de serviço e descarte de horário incompleto. Lógica ainda não alterada; proposta aguarda autorização específica.
- Nenhuma migration, dependência, regra financeira, banco, volume, seed, commit, push, staging, deploy ou VPS foi alterado/utilizado.

## Adendo — revalidação do Bloco 1 (10/12/2026)

- A imagem frontend efetivamente executada na demonstração é `osgestor-frontend:etapa10-revalidacao-20261209b`, digest local `sha256:356d42bf5a61c2e24d817e62787a71e0dbb83577de73f5636ac919875490a747`.
- A imagem backend efetivamente executada é `osgestor-backend:etapa10-revalidacao-20261209`, digest local `sha256:05ca836b667bdce1d5c9e0277346ebbd93ce4b8edb51e474b29ae46cc801f5d2`.
- A alteração do proxy Docker está em `frontend/nginx.conf`; o encaminhamento de produção correspondente já existia em `frontend/nginx.prod.conf`.
- Backend agregado: 579/579; frontend UI: 15/15; builds backend/frontend aprovados; `git diff --check` aprovado.
- A fixture `docs/etapa-10/validacao-manual/fixtures/11_FICTICIO_PoliOS_OS970111.xlsx` foi testada somente em banco descartável. Nenhuma importação reservada foi confirmada na 18083.
- Não houve staging, commit, push, deploy, VPS, restauração, seed, alteração da 18082 ou exclusão de registros históricos.

## Adendo — segunda revalidação do Bloco 1 (10/12/2026)

- Imagens ativas na 18083: `osgestor-frontend:etapa10-segunda-revalidacao-20261210` (`sha256:9159c0741df8fbaa2d2492fda48cde2d68fbd527a12dc3e73c74c7bcd169226b`) e `osgestor-backend:etapa10-segunda-revalidacao-20261210` (`sha256:87a73a0fa6405dbc1a86f449d96d7091a4f5fb289048c81f7a92b8ce561717ff`).
- Backend agregado: 580/580; frontend UI: 15/15; builds aprovados; `git diff --check` aprovado.
- Correções abrangem a prévia `PRONTA` de PoliOS, encerramento sem custo, histórico contábil, regra ARLA 32 e pesquisa unificada de obra.
- Banco demonstrativo e stack 18082 preservados; 970111 não foi importada na 18083.
## Rodada final local — 10/12/2026

- Migration nova: `database/migrations/053_execucoes_os_incompletas.sql`, aditiva, para representar execução sem término com `fim=NULL`.
- Imagens locais: `osgestor-backend:etapa10-producao-local-20261210b` e `osgestor-frontend:etapa10-producao-local-20261210`.
- A migration foi aplicada somente em `osgestor_docker_test`, sem alteração de dados demonstrativos.
- Não versionar `.env*`, dumps, backups, fixtures de operação, credenciais, volumes ou artefatos `dist` gerados localmente.
- Backup/rollback: realizar backup lógico, conferir checksum de migrations, aplicar em ordem e manter as imagens anteriores para rollback; não restaurar sem autorização.
- Deploy, VPS, staging, commit e push permanecem fora desta rodada.
