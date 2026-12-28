# Isolamento da versão DEMO

## Decisões

- Esta worktree publica somente o frontend demonstrativo. A aplicação Vite exige `--mode demo` em desenvolvimento, build e preview; qualquer outro modo encerra a execução antes de iniciar.
- O build falha para qualquer variável `VITE_*` não vazia (Vite expõe esse prefixo ao navegador) e para variáveis conhecidas de API, backend ou banco. `VITE_API_URL` e equivalentes não são usados como fallback.
- O cliente Axios do frontend instala o `demoAdapter` como único transporte, sem `baseURL`, cookies ou URLs absolutas. Endpoints ainda não simulados retornam erro local explícito (501), sem tentativa de rede.
- Autenticação e operações da interface continuam usando o cliente local; a identidade visitante e os dados vêm das fixtures DEMO, com persistência somente no armazenamento do navegador.
- O servidor de desenvolvimento/preview escuta apenas em `127.0.0.1`; não há proxy de backend.
- `build:demo` verifica os arquivos públicos antes e os arquivos gerados depois do build. O verificador aceita somente extensões de recursos web e rejeita arquivos de ambiente, banco, planilhas, documentos, arquivos compactados, symlinks e extensões desconhecidas. `.vercelignore` também impede o envio de categorias sensíveis comuns.
- A configuração `vercel.json` fixa a raiz de publicação no frontend quando este diretório é selecionado como root do projeto Vercel, executa `build:demo` e publica `dist`.

## Atualização funcional (Etapa 02)

- A interface foi atualizada com base na referência funcional confirmada `e41888b`, incluindo dashboard, ordens de serviço, cadastros, abastecimentos, importação de OS, importação contábil, manutenção financeira, lotação de frotas e relatórios.
- Os novos fluxos financeiros, importações e lotações são implementados por handlers locais e persistem apenas no armazenamento DEMO do navegador. As fixtures e amostras usam entidades fictícias e datas relativas ao dia atual.
- As telas de importação aceitam somente as amostras sintéticas geradas localmente; arquivos externos são recusados explicitamente. Lançamentos em revisão exigem as mesmas decisões/revisões do fluxo demonstrativo antes da confirmação.
- Contratos ainda não implementados pelo simulador falham com erro local `501`; não há fallback para API real nem resposta de sucesso genérica.
- Relatórios exportam CSV/PDF localmente. A exportação PDF de uma página indica explicitamente quando o conteúdo excede seu limite; CSV permanece disponível para o conteúdo completo.

## Operação e validação

Na raiz do repositório:

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
npm run test:demo
npm.cmd --prefix frontend run build:demo
```

O Vercel deve usar `frontend` como Root Directory e não deve substituir o build command nem fornecer variáveis `VITE_*`, credenciais ou URLs de API/banco. O build protegido falha se essas configurações forem adicionadas acidentalmente.

## Limites e riscos restantes

- O scanner de build cobre `frontend/public` e o resultado `frontend/dist`, não o conteúdo do projeto Vercel inteiro nem configurações externas armazenadas no painel. A revisão de Root Directory, variáveis do projeto e integrações de deploy continua necessária.
- `.vercelignore` é uma defesa adicional, não substitui revisão de arquivos; a verificação allowlist do build é a barreira principal para conteúdo publicado.
- Um novo mecanismo de rede introduzido fora do cliente Axios deve ser acompanhado pela regra de teste de canais de rede.
- O simulador implementa os fluxos demonstrativos cobertos pelos testes, mas não substitui o backend e ainda rejeita formatos/dados externos; contratos adicionais devem ser implementados localmente antes de serem usados pela DEMO.
- A auditoria do frontend DEMO reportou zero vulnerabilidades. A auditoria do pacote raiz/backend reportou nove entradas vulneráveis (incluindo dependências transitivas); elas não integram o bundle estático Vercel. `body-parser`, `multer` e `qs` afetam rotas de parsing/upload do backend; `xlsx`, `exceljs`/`unzipper` e `uuid` afetam processamento de planilhas/arquivos; `cross-spawn` afeta execução de processos no Windows; `brace-expansion` afeta padrões de arquivos. Corrigir as versões transitivas compatíveis, substituir `xlsx` por uma implementação mantida e avaliar atualização/substituição de `exceljs` — sem aplicar automaticamente a sugestão de downgrade do audit — antes de expor o backend ou ferramentas a entradas não confiáveis.
- A Etapa 02 não executa migrations nem altera dados fora do navegador. Deploy, revisão da configuração externa da Vercel e validação visual no ambiente publicado permanecem fora deste trabalho.
