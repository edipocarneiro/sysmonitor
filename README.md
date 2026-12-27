# SysMonitor

Plataforma de observabilidade para acompanhar aplicações e servidores, detectar falhas e investigar incidentes. A interface permite comparar fontes no mesmo intervalo e distinguir uma falha registrada de uma lacuna de coleta.

**Java 21 · Spring Boot · Next.js · TypeScript · Go · PostgreSQL · ClickHouse · Redis**

Esta edição pública é uma demonstração independente. Começa com uma organização vazia e um administrador local. Os dados de testes são fictícios. A publicação de novas versões é manual.

## Por onde começar a avaliação

| Pergunta | Onde explorar |
| --- | --- |
| Como uma falha vira incidente? | [Verificações e workers](backend/src/main/java/com/monitorplatform/core/monitoring) e [operações](backend/src/main/java/com/monitorplatform/core/operations) |
| Como comparar serviços no tempo? | [Investigação](frontend/src/components/investigation-board.tsx) e [tratamento das séries](frontend/src/lib/investigation.ts) |
| Como separar dados transacionais e telemetria? | [Migrações PostgreSQL e ClickHouse](backend/src/main/resources/db) |
| Como o servidor envia métricas? | [Agente Go](agent/internal/agent) e [inventário](backend/src/main/java/com/monitorplatform/core/inventory) |
| Como verificar o comportamento da interface? | [Testes Playwright](frontend/e2e) com dados simulados e cenários de acessibilidade |

## Arquitetura

~~~mermaid
flowchart LR
  Browser[Navegador] --> Web[Next.js]
  Web -->|/api| API[Spring Boot]
  Agent[Agente Go opcional] --> API
  API --> Redis[Redis / sessões]
  API --> PG[PostgreSQL / configuração e incidentes]
  API --> CH[ClickHouse / séries e eventos]
  Worker[Worker Java] --> PG
  Worker --> CH
  Worker --> Targets[Serviços HTTP e TCP]
~~~

A API e o worker usam o mesmo código Java em processos separados. O worker executa verificações em segundo plano. O PostgreSQL mantém usuários, organizações e regras. O ClickHouse guarda o histórico de leituras para investigação. O navegador usa o proxy do Next.js para chamar a API na mesma origem.

## Instalação local

Use Git, Docker com Compose v2 ou superior e Python 3.9+ para gerar a configuração. No Windows, inicie o Docker Desktop em modo de contêineres Linux. A primeira compilação precisa de internet para baixar imagens, dependências e fontes. O modo Docker dispensa Java, Go e Node instalados no host.

### 1. Obtenha o projeto

~~~sh
git clone https://github.com/edipocarneiro/sysmonitor.git
cd sysmonitor
docker compose version
~~~

### 2. Crie os segredos locais

~~~sh
python3 init_demo.py
~~~

No Windows, use **py -3 init_demo.py**. O script usa apenas a biblioteca padrão, lê [.env.example](.env.example) e cria um arquivo local **.env**. Gera senhas independentes para PostgreSQL, ClickHouse e administrador, além da chave de 32 bytes usada para cifrar os segredos de alertas. Ele recusa sobrescrever um arquivo existente.

Guarde o arquivo em local privado. Não o envie ao Git nem compartilhe sua saída. Preserve a chave e as senhas dos bancos enquanto os volumes existirem.

### 3. Inicie os serviços

Na raiz do projeto, execute os comandos abaixo. Mantenha o mesmo diretório para os demais comandos Docker.

~~~sh
docker compose --env-file .env -f deploy/docker-compose.yml config --quiet
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker-compose.yml ps
~~~

O Compose inicia PostgreSQL, Redis, ClickHouse, backend, monitor-worker e frontend. As migrações rodam durante a inicialização. Aguarde a [prontidão da API](http://localhost:8080/actuator/health/readiness) indicar **UP**.

### 4. Entre no painel

1. Abra [localhost:3000/login](http://localhost:3000/login).
2. Use o e-mail **admin@example.test** e a senha gerada na variável **APP_BOOTSTRAP_ADMIN_PASSWORD** do seu arquivo local.
3. Troque a senha quando solicitado e entre na organização **Demo**.
4. No arquivo local, defina **APP_BOOTSTRAP_ENABLED=false** e deixe **APP_BOOTSTRAP_ADMIN_PASSWORD=** vazio. Aplique a mudança com o comando abaixo. O usuário criado permanece no banco.

~~~sh
docker compose --env-file .env -f deploy/docker-compose.yml up -d --no-deps backend
~~~

### 5. Produza a primeira leitura

Cadastre um sistema e um ambiente de demonstração. Crie um heartbeat para representar uma tarefa agendada e guarde o token exibido. Para enviar uma leitura, execute o exemplo abaixo com Python no terminal interativo. O token será solicitado sem eco e não entrará no histórico de comandos.

~~~python
from getpass import getpass
from urllib.request import Request, urlopen

request = Request("http://localhost:8080/api/v1/heartbeat", method="POST",
                  headers={"X-Heartbeat-Token": getpass("Token do heartbeat: ")})
with urlopen(request, timeout=5) as response:
    print(response.status)
~~~

A resposta esperada é **202**. Confira a última leitura no painel. Em Investigação, selecione a janela de 15 minutos, escolha a fonte e percorra a linha do tempo. Intervalos sem coleta aparecem separados dos intervalos com falha. Para comparar duas fontes, repita com outro heartbeat e fixe os dois na visão Plantão.

O agente Go é opcional e requer um endpoint HTTPS e credencial própria. Nenhum servidor externo precisa ser conectado para avaliar a aplicação. Alertas externos exigem configuração separada.

## Diagnóstico e encerramento

~~~sh
docker compose --env-file .env -f deploy/docker-compose.yml logs --tail 80 backend monitor-worker frontend
docker compose --env-file .env -f deploy/docker-compose.yml down
~~~

O segundo comando para a aplicação e preserva os volumes. Para voltar, execute novamente o comando de inicialização. Revise os logs antes de compartilhá-los.

- **Porta ocupada** — libere 3000 e 8080 antes da inicialização.
- **Login indisponível** — aguarde a prontidão da API. Em um banco existente, a senha inicial não redefine a senha do administrador.
- **Sem leituras** — confira o worker, a organização, o ambiente selecionado e a janela de tempo.
- **Falha na compilação de fontes** — verifique a conectividade do Docker com o Google Fonts.

## Verificações de desenvolvimento

Os comandos abaixo são independentes e partem da raiz. Use Java 21+, Node.js 22 e Go 1.23+ para os respectivos módulos. No Windows, use mvnw.cmd no lugar de ./mvnw.

~~~sh
cd backend
./mvnw -Dtest=AlertServiceTests,EventQueryServiceTests test
cd ../frontend
npm ci
npm run typecheck
npm run lint
npm test -- investigation
npx playwright install chromium
npm run test:e2e -- --project=mobile-chromium -g investigation
cd ../agent
go test ./internal/agent -run TestLoadConfig
go vet ./...
~~~

## Limites da demonstração

A configuração local usa HTTP em loopback e cookies de desenvolvimento. Os bancos não publicam portas no host. Não exponha esse Compose à internet. Use apenas alvos de monitoramento autorizados e dados fictícios. Uma implantação real exige revisão de TLS, gestão de segredos, isolamento de rede, retenção e recuperação de dados.

O fluxo manual [Local demo](.github/workflows/demo.yml) monta o ambiente em Linux com configuração descartável, confere os seis serviços, a prontidão, a página de login e o proxy da API.
