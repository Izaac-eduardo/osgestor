# OSGestor

Sistema web para acompanhar **ordens de serviço, custos de manutenção e abastecimentos** de veículos e equipamentos por obra.

**[Explorar a demonstração](https://osgestor-demo.vercel.app/)** · [Acessar o sistema com login](https://osgestor.tech/)

## Como surgiu

**Quanto custou a manutenção de um caminhão enquanto ele esteve em uma obra?** No meu trabalho como auxiliar administrativo de manutenção, responder a essa pergunta envolvia conferir as ordens de serviço da obra e separar os gastos com peças, mão de obra interna e serviços de terceiros.

Criei o OSGestor para reunir essas informações em um só lugar. No relatório de manutenção, posso partir do custo de uma obra, filtrar por veículo e consultar as ordens que compõem o valor.

## Experimente em um minuto

A [demonstração pública](https://osgestor-demo.vercel.app/) abre sem cadastro e usa dados fictícios. Por padrão, o painel mostra os últimos 15 dias. Para explorar um período com registros, use o exemplo abaixo.

1. No **Dashboard**, defina **Data inicial** como `01/10/2026` e **Data final** como `31/10/2026`.
2. Mantenha **Todas as obras** e clique em **Aplicar filtros**. O exemplo reúne **24 ordens de serviço**.
3. Selecione a obra **OB-2401 · Pátio Central** e aplique os filtros novamente. O painel passa a mostrar **3 ordens**. Em **Frotas com maiores gastos**, o veículo **CT32** aparece em primeiro lugar, com **R$ 4.850,00**.

## Funcionalidades

| Área | O que é possível fazer |
| --- | --- |
| Ordens de serviço | Registrar produtos, serviços e responsáveis, acompanhar o status e consultar o histórico de manutenção. |
| Custos | Combinar filtros de período, obra, frota, natureza, categoria e status. As ordens canceladas ficam fora dos totais de manutenção. |
| Abastecimentos | Acompanhar entradas e abastecimentos, identificar o destino do combustível e consultar o consumo por veículo ou equipamento. |
| Importação | Carregar planilhas do Poli OS/Vega e do PoliFrota, conferir a prévia e resolver pendências antes da confirmação. |
| Relatórios | Consultar gastos por obra e veículo, acompanhar o volume semanal de ordens e exportar relatórios em PDF e Excel. |
| Acesso | Controlar permissões por perfil de administrador, gestor ou operador e consultar registros de auditoria. |

### Como o sistema trata as leituras de consumo

Um caminhão que percorreu 400 km com 100 litros fez **4 km/L**. Já uma máquina que trabalhou 20 horas com o mesmo volume consumiu **5 L/h**. O OSGestor usa a diferença entre leituras consecutivas do hodômetro ou do horímetro para calcular cada indicador.

Se a leitura se repetir ou ficar abaixo da anterior, o sistema sinaliza o intervalo e o exclui da média. O relatório permite conferir as leituras de cada intervalo. [Ver a regra de cálculo no código](src/services/abastecimentos-consumo-frota.service.ts).

## Código e tecnologias

| Componente | Tecnologias e responsabilidades |
| --- | --- |
| [Interface](frontend/src/) | React, TypeScript, Vite, React Router, Axios e Recharts para navegação, consultas e gráficos. |
| [API REST](src/routes/) | Node.js, Express e TypeScript. A [camada de serviços](src/services/) concentra as regras de negócio. |
| [Banco de dados](database/migrations/) | PostgreSQL 18, consultas com `pg` e migrações SQL versionadas. |
| [Importação](src/imports/) e exportação | Leitura de planilhas com `xlsx`, geração de arquivos Excel com ExcelJS e de PDFs com PDFKit. |
| [Ambiente local](compose.yaml) | Docker Compose com Nginx servindo a interface e encaminhando as requisições à API. |

## Execução local

<details>
<summary><strong>Preparar um ambiente de teste com Docker Compose e PowerShell</strong></summary>

Use Git, Docker com Compose v2 e PowerShell 7.1 ou superior. A instalação local começa com um banco próprio, separado dos dados da demonstração pública.

### 1. Preparar o projeto

```powershell
git clone https://github.com/Izaac-eduardo/osgestor.git
Set-Location osgestor
Copy-Item .env.docker.example .env.docker
```

Em `.env.docker`, defina uma senha exclusiva de teste em `POSTGRES_PASSWORD`. Mantenha `POSTGRES_DB=osgestor_docker_test` e as portas padrão. Guarde o arquivo apenas na sua máquina.

### 2. Iniciar o banco e aplicar as migrações

O Compose local exige uma etapa manual para criar as tabelas. Execute os comandos na raiz do projeto e só prossiga se as migrações terminarem com sucesso.

```powershell
docker compose --env-file .env.docker up -d postgres
$env:DOCKER_MIGRATIONS_CONFIRM = "APPLY_OSGESTOR_DOCKER_TEST"
docker compose --env-file .env.docker --profile manual run --rm --build docker-migrations
Remove-Item Env:DOCKER_MIGRATIONS_CONFIRM
```

### 3. Criar o primeiro administrador

Execute esta etapa uma única vez no banco novo. Use uma identidade fictícia com o prefixo `docker_`, um e-mail terminado em `.invalid` e uma senha temporária de pelo menos oito caracteres.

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

### 4. Abrir a aplicação

```powershell
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker ps
```

Abra [localhost:8080](http://localhost:8080/), entre com `docker_admin` e altere a senha no primeiro acesso. A rota [`/health`](http://localhost:8080/health) permite verificar se a API responde.

Para encerrar os serviços e manter o volume do banco, execute `docker compose --env-file .env.docker down`. Consulte também o [guia do ambiente Docker](docs/docker.md).

</details>

### Testes rápidos

Com Node.js 24, execute na raiz do repositório os testes dos filtros de data e da formatação de valores monetários e volumes. Esses testes usam apenas arquivos locais e dispensam o banco de dados.

```sh
node --test test/dashboard-periods.test.ts test/number-inputs.test.ts
```

Os [demais testes](test/) incluem cenários de integração que exigem um banco de teste separado ou planilhas específicas.

## Autor

**[Izaac Eduardo Soares](https://github.com/Izaac-eduardo)** · Estudante de Análise e Desenvolvimento de Sistemas

Usei minha experiência na oficina para definir as regras de negócio e os filtros dos relatórios. Durante o desenvolvimento, contei com ferramentas de inteligência artificial para gerar trechos de código, implementar funcionalidades e investigar erros.
