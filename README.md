<div align="center">

# OSGestor

### Gestão de manutenção, frotas e custos em um único sistema.

Sistema full stack desenvolvido a partir de uma necessidade real da gestão de manutenção, com ordens de serviço, controle de abastecimentos, relatórios e importação de dados operacionais.

<p>
  <img alt="React" src="https://img.shields.io/badge/Web-React-61DAFB?style=for-the-badge&logo=react&logoColor=20232A" />
  <img alt="TypeScript" src="https://img.shields.io/badge/Linguagem-TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Node.js e Express" src="https://img.shields.io/badge/API-Node.js_%2B_Express-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" />
  <img alt="PostgreSQL 18" src="https://img.shields.io/badge/Dados-PostgreSQL_18-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" />
  <img alt="Docker" src="https://img.shields.io/badge/Infra-Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white" />
  <img alt="Vercel" src="https://img.shields.io/badge/DEMO-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" />
</p>

**[Acessar demonstração pública](https://osgestor-demo.vercel.app/)**

</div>

<!-- TODO(CAPA): após validar a nova DEMO, inserir a captura do dashboard sem dados reais.
Salvar em docs/images/readme/dashboard.webp, idealmente com largura de 1600 px.
Ativar esta linha:
<img width="100%" alt="Dashboard do OSGestor com indicadores de manutenção e filtros por obra" src="./docs/images/readme/dashboard.webp" />
-->

> **Status:** projeto em evolução. A demonstração pública utiliza dados fictícios e está sendo atualizada para acompanhar as funcionalidades mais recentes.

## Como surgiu

**Quanto custou a manutenção de um caminhão enquanto ele esteve alocado em determinada obra?**

No meu trabalho como auxiliar administrativo de manutenção, responder a essa pergunta envolvia consultar ordens de serviço, planilhas e registros de diferentes fontes, separando gastos com peças, mão de obra interna e serviços de terceiros.

O OSGestor surgiu para centralizar essas informações e facilitar o acompanhamento dos custos e das atividades de manutenção. Com os filtros combináveis, é possível partir do custo de uma obra, identificar veículos e consultar as ordens de serviço que compõem os valores.

<table>
  <tr>
    <td align="center"><strong>Ordens de serviço</strong><br />Histórico e acompanhamento</td>
    <td align="center"><strong>Custos</strong><br />Análise por obra e frota</td>
    <td align="center"><strong>Abastecimentos</strong><br />Consumo e movimentações</td>
    <td align="center"><strong>Relatórios</strong><br />Indicadores e exportações</td>
  </tr>
</table>

## Demonstração

A versão pública foi criada para apresentar os fluxos do OSGestor sem expor informações operacionais da empresa.

- Acesso demonstrativo sem cadastro.
- Registros fictícios de obras, frotas, funcionários e ordens de serviço.
- Navegação pelos módulos e exploração dos filtros disponíveis.

A DEMO está em processo de atualização; algumas telas podem ainda não corresponder à versão mais recente do projeto.

<!-- TODO(DEMO): depois da publicação e da validação do isolamento, substituir a observação anterior
por uma descrição do simulador local, das datas dinâmicas e dos fluxos efetivamente disponíveis.
Remover qualquer instrução antiga que dependa de datas fixas ou totais que mudaram. -->

## Produto em ação

### Manutenção e ordens de serviço

O histórico reúne serviços, produtos, responsáveis e informações do veículo ou equipamento, permitindo consultar as atividades realizadas e acompanhar a situação das ordens.

<!-- TODO(GALERIA): quando as DUAS capturas reais abaixo existirem, ativar a tabela inteira.
<table>
  <tr>
    <td width="50%" align="center">
      <img width="100%" alt="Listagem de ordens de serviço com filtros" src="./docs/images/readme/ordens-servico.webp" />
      <br /><strong>Ordens de serviço e filtros</strong>
    </td>
    <td width="50%" align="center">
      <img width="100%" alt="Detalhes de uma ordem de serviço com produtos e serviços" src="./docs/images/readme/detalhes-os.webp" />
      <br /><strong>Detalhamento da manutenção</strong>
    </td>
  </tr>
</table>
-->

### Abastecimentos e relatórios

Os relatórios permitem analisar movimentações de combustível e custos de manutenção em diferentes períodos, com filtros por obra e frota.

<!-- TODO(GALERIA): ativar somente depois de salvar e conferir ambas as imagens.
<table>
  <tr>
    <td width="50%" align="center">
      <img width="100%" alt="Histórico e controle de abastecimentos" src="./docs/images/readme/abastecimentos.webp" />
      <br /><strong>Controle de abastecimentos</strong>
    </td>
    <td width="50%" align="center">
      <img width="100%" alt="Relatório de custos de manutenção por obra e frota" src="./docs/images/readme/relatorio-manutencao.webp" />
      <br /><strong>Relatórios de manutenção</strong>
    </td>
  </tr>
</table>
-->

<!-- TODO(MÓDULOS RECENTES): incluir a seção abaixo somente quando estiverem incorporados e testados
na referência de código e na DEMO publicada. Não apresentar recursos de branches pendentes como disponíveis.

### Importação contábil e lotação de frotas

<table>
  <tr>
    <td width="50%" align="center">
      <img width="100%" alt="Prévia da importação contábil com registros fictícios" src="./docs/images/readme/importacao-contabil.webp" />
      <br /><strong>Importação contábil</strong>
    </td>
    <td width="50%" align="center">
      <img width="100%" alt="Lotação de frotas e equipamentos por obra" src="./docs/images/readme/lotacao-frotas.webp" />
      <br /><strong>Lotação de frotas</strong>
    </td>
  </tr>
</table>
-->

## Funcionalidades

| Área | Recursos |
| --- | --- |
| **Ordens de serviço** | Cadastro e consulta de ordens, acompanhamento de status, produtos, serviços e responsáveis. |
| **Cadastros operacionais** | Gestão de obras, frotas e funcionários. |
| **Controle de custos** | Análise de manutenção com filtros combináveis por período, obra, frota, natureza, categoria e status. |
| **Abastecimentos** | Entradas, movimentações, destinos de combustível, histórico e análise de consumo por veículo ou equipamento. |
| **Importações** | Prévia e tratamento de pendências na importação de planilhas do Poli OS/Vega e do PoliFrota. |
| **Relatórios** | Indicadores de manutenção e abastecimento, gastos por obra e frota e exportações em PDF e Excel. |
| **Controle de acesso** | Perfis de administrador, gestor e operador, com registros de auditoria. |

<!-- TODO: após confirmar a versão atual do sistema e validar a DEMO, complementar a tabela
com importação contábil, manutenção financeira e lotação de frotas, descrevendo apenas os
recursos comprovadamente implementados. -->

### Regras de negócio

O sistema considera diferenças entre veículos que utilizam hodômetro e máquinas que utilizam horímetro.

| Exemplo | Cálculo | Indicador |
| --- | --- | --- |
| Veículo que percorreu 400 km com 100 L | 400 ÷ 100 | 4 km/L |
| Máquina que trabalhou 20 h com 100 L | 100 ÷ 20 | 5 L/h |

Leituras repetidas ou inferiores à anterior são sinalizadas e excluídas da média de consumo. Ordens canceladas não compõem os totais de manutenção.

[Consultar a regra de cálculo no código](src/services/abastecimentos-consumo-frota.service.ts).

## Arquitetura

O sistema principal utiliza uma interface web que consome uma API REST responsável por validar requisições, aplicar regras de negócio e acessar o banco de dados.

```mermaid
flowchart LR
    WEB["Interface web<br/>React + TypeScript"] --> API["API REST<br/>Node.js + Express"]
    API --> SERVICES["Camada de serviços<br/>Regras de negócio"]
    SERVICES --> DB[("PostgreSQL")]
    SERVICES --> IMPORT["Importação<br/>Planilhas"]
    SERVICES --> EXPORT["Exportação<br/>PDF e Excel"]
```

As responsabilidades do backend são organizadas em camadas:

```text
Routes → Controllers → Services → PostgreSQL
```

- O frontend concentra navegação, formulários, filtros e visualizações.
- A API centraliza regras de negócio e operações sobre os registros.
- As migrações SQL versionam a evolução da estrutura do banco.
- A demonstração pública é mantida separadamente do ambiente operacional.

<!-- TODO(ARQUITETURA DEMO): quando a nova DEMO isolada estiver publicada, 
acrescentar um segundo diagrama Mermaid com Vercel, frontend DEMO, simulador local e dados fictícios. -->

## Stack tecnológica

| Camada | Tecnologias |
| --- | --- |
| **Frontend** | React, TypeScript, Vite, React Router, Axios, Recharts |
| **Backend** | Node.js, Express, TypeScript |
| **Banco de dados** | PostgreSQL 18, driver pg, migrações SQL |
| **Importação e exportação** | xlsx, ExcelJS, PDFKit |
| **Infraestrutura** | Docker Compose, Nginx, Vercel (DEMO) |

## Estrutura do projeto

```text
osgestor/
├── frontend/                  # Aplicação web
│   └── src/
│       ├── components/        # Componentes de interface
│       ├── pages/             # Telas e módulos
│       ├── services/          # Serviços de comunicação
│       └── types/             # Tipos TypeScript
├── src/
│   ├── routes/               # Rotas da API
│   ├── controllers/          # Tratamento das requisições
│   ├── services/             # Regras de negócio
│   └── imports/              # Processamento de importações
├── database/
│   └── migrations/           # Evolução versionada do banco
├── test/                     # Testes automatizados
├── docs/                     # Documentação técnica
└── compose.yaml               # Ambiente local com Docker
```

## Como executar

A maneira mais simples de conhecer o projeto é pela [demonstração pública](https://osgestor-demo.vercel.app/).

<details>
<summary><strong>Executar o sistema localmente com Docker Compose e PowerShell</strong></summary>

### Pré-requisitos

- Git
- Docker com Compose v2
- PowerShell 7.1 ou superior

### 1. Preparar o ambiente

```powershell
git clone https://github.com/Izaac-eduardo/osgestor.git
Set-Location osgestor
Copy-Item .env.docker.example .env.docker
```

Em `.env.docker`, defina uma senha exclusiva de teste em `POSTGRES_PASSWORD`. Mantenha `POSTGRES_DB=osgestor_docker_test` e as portas padrão. Não publique esse arquivo.

### 2. Iniciar o banco e aplicar migrações

Execute na raiz do projeto e prossiga somente após a conclusão das migrações.

```powershell
docker compose --env-file .env.docker up -d postgres
$env:DOCKER_MIGRATIONS_CONFIRM = "APPLY_OSGESTOR_DOCKER_TEST"
docker compose --env-file .env.docker --profile manual run --rm --build docker-migrations
Remove-Item Env:DOCKER_MIGRATIONS_CONFIRM
```

### 3. Criar um administrador local

Em um banco novo, execute uma única vez com dados exclusivamente fictícios.

```powershell
$env:DOCKER_ADMIN_CONFIRM = "CREATE_OSGESTOR_DOCKER_ADMIN"
$env:DOCKER_ADMIN_USERNAME = "docker_admin"
$env:DOCKER_ADMIN_EMAIL = "admin@example.invalid"
$env:DOCKER_ADMIN_PASSWORD = Read-Host "Senha temporária" -MaskInput
try {
    docker compose --env-file .env.docker --profile manual run --rm --build docker-admin-bootstrap
} finally {
    Remove-Item Env:DOCKER_ADMIN_PASSWORD, Env:DOCKER_ADMIN_CONFIRM
}
```

### 4. Abrir o sistema

```powershell
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker ps
```

Acesse [localhost:8080](http://localhost:8080/), entre com o administrador criado e altere a senha no primeiro acesso. Verifique a API em [/health](http://localhost:8080/health).

Para encerrar os serviços preservando os volumes:

```powershell
docker compose --env-file .env.docker down
```

Consulte o [guia do ambiente Docker](docs/docker.md) para mais informações.

</details>

## Qualidade e segurança

- TypeScript no frontend e no backend.
- Controles de acesso por perfil e registros de auditoria.
- Regras de validação de dados e tratamento de pendências nas importações.
- Migrações SQL versionadas.
- Testes automatizados para filtros, regras de negócio e integrações.
- Configuração por variáveis de ambiente e separação entre ambientes de desenvolvimento, teste e operação.

### Testes rápidos

Na raiz do repositório, com Node.js 24:

```sh
node --test test/dashboard-periods.test.ts test/number-inputs.test.ts
```

Esses testes podem ser executados sem banco de dados. Os [demais testes](test/) incluem cenários de integração que exigem um ambiente de teste separado.

## Autor

**[Izaac Eduardo Soares](https://github.com/Izaac-eduardo)** — Estudante de Análise e Desenvolvimento de Sistemas.

O OSGestor nasceu da minha experiência como auxiliar administrativo de manutenção e da vontade de desenvolver ferramentas que simplifiquem atividades do dia a dia. Durante o desenvolvimento, utilizei ferramentas de inteligência artificial como apoio na implementação, investigação de problemas e evolução do projeto.
![alt text](image.png)
