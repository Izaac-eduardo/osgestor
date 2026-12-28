# Etapa 05 — Revisão visual e funcional da DEMO

## Escopo e isolamento

Revisão realizada exclusivamente na worktree `demo-isolamento-seguro`, branch `etapa-1/demo-isolamento-seguro`. A DEMO continua frontend-only, usando adaptador local, fixtures e `localStorage`; não foram executados SQL, migrations, deploy, merge ou push. Alterações preexistentes da worktree foram preservadas.

## Melhorias realizadas

- Substituído o branding exposto nas áreas de acesso e na navegação por `OSGestor DEMO`, removendo referências visuais à empresa real.
- Corrigidos textos visíveis com codificação incorreta na Sidebar, Login, alteração de senha, fixtures recentes e metadados HTML.
- Preservada a identidade preto, branco e laranja e os estilos responsivos já existentes: menu móvel, overlay, rolagem horizontal de tabelas e limites de altura dos modais.
- Mantidos os fluxos de dashboard, O.S., abastecimentos, manutenção financeira, contabilidade, lotação e relatórios; não houve redesenho das telas que já estavam adequadas.
- Mantido o relatório único de manutenção com filtros combináveis, totais e exportações existentes.
- Adicionado teste de regressão para branding fictício e ausência de mojibake nas principais áreas visuais.

## Divergências DEMO versus sistema principal

A DEMO permanece deliberadamente independente de alterações recentes do sistema principal. Em particular, a importação contábil utiliza apenas arquivo sintético local, prévia, decisões explícitas e persistência no `localStorage`; não acessa banco, fila, storage ou histórico do backend. A DEMO também não promete XLS/XLSX real: os fluxos demonstrativos aceitam as amostras locais previstas pelos handlers. Nenhuma correção ainda não validada em produção foi incorporada.

## Volume inicial de registros

| Módulo | Registros |
|---|---:|
| Obras | 3 |
| Funcionários | 4 |
| Prefixos / frotas | 4 / 4 |
| Usuários fictícios | 4 |
| Ordens de serviço | 43 |
| Abastecimentos históricos | 16 |
| Entradas de combustível | 1 |
| Produtos, pontos e bicos | 3 / 2 / 2 |
| Terceiros | 1 |
| Lotações / aliases | 3 / 2 |
| Lançamentos contábeis | 45 |

## Validações executadas

- `npm run test:demo`: **21/21 aprovados**, incluindo os 17 testes anteriormente aprovados e os testes das Etapas 03, 04 e 05.
- `npm --prefix frontend run build:demo`: **aprovado**; verificação de artefatos DEMO aprovada em `public` e `dist`.
- `npm run lint`: **aprovado sem erros**. Permanecem avisos preexistentes de hooks React e Fast Refresh, sem falha de lint.
- `git diff --check`: sem erros de whitespace; apenas avisos de normalização LF/CRLF do Git no Windows.
- Smoke HTTP em `/`, `/dashboard`, `/ordens-servico`, `/abastecimentos`, `/manutencao-financeira`, `/contabilidade/importar`, `/lotacoes` e `/relatorios`: todos **HTTP 200**.
- Não foi possível realizar interação em navegador real porque não há Chrome, Edge ou Chromium disponível neste ambiente.

## Disponibilização local e pendências

A DEMO está disponível em `http://127.0.0.1:5174/` para conferência manual. O processo permanece ativo nesta sessão.

Pendências conhecidas: os avisos de lint de hooks devem ser tratados em uma revisão própria; a ausência de navegador impede a validação visual interativa automatizada; exportação Excel real continua fora do escopo da DEMO para evitar dependências adicionais. Endpoints desconhecidos continuam retornando HTTP 501 pelo fallback demonstrativo.

Etapa 05 concluída para validação do solicitante. Aguardando autorização antes de qualquer Etapa 06.
