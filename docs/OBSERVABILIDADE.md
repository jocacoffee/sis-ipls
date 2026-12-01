# Observabilidade e qualidade do chat de IA

Tudo roda no próprio servidor. Nenhum dado vai para serviço de nuvem.

## Health checks

| Rota | O que testa | Uso |
|---|---|---|
| `GET /health/live` | Só o processo | Healthcheck do Docker/Easypanel |
| `GET /health/ready` | PostgreSQL, IA local, SearXNG, Chromium e LDAP | Monitoramento e diagnóstico |
| `GET /health` | Igual ao `/health/live` | Compatibilidade |

O `/health/ready` testa cada dependência com tempo limite curto (`HEALTH_TIMEOUT_MS`, padrão 2000 ms).
Os testes rodam em paralelo, e o resultado fica guardado por 5 s. Cada dependência recebe um destes
status:

- `ok`: respondeu dentro do tempo;
- `falha`: não respondeu, recusou a conexão ou deu erro;
- `desativado`: não está configurada (sem `LOCAL_AI_ENDPOINT`, `WEB_SEARCH=off`, `AUTH_MODE=dev` ou modo arquivo).

O status geral é `falha`, com HTTP 503, só quando falha uma dependência obrigatória
(`HEALTH_REQUIRED`, padrão `postgres`). Se falhar só uma dependência opcional, o status é
`degradado`, com HTTP 200. As mensagens são genéricas e não mostram endereços internos.

O healthcheck do contêiner usa o `/health/live`. Assim, uma queda da IA local ou do AD não reinicia
o iPLS.

Como cada dependência é testada:

- **PostgreSQL:** `SELECT 1`, com `statement_timeout`.
- **IA local:** `GET {LOCAL_AI_ENDPOINT}/models`.
- **SearXNG:** `GET /healthz`.
- **Chromium:** confere se o executável existe.
- **LDAP:** abre uma conexão TCP com a porta do `LDAP_URL`, sem autenticar.

## Métricas Prometheus

`GET /metrics` exige o cabeçalho `Authorization: Bearer <METRICS_TOKEN>`. Sem `METRICS_TOKEN`, a rota
responde 404. Gere o token com `openssl rand -hex 32`.

```bash
curl -H "Authorization: Bearer $METRICS_TOKEN" https://<dominio>/metrics
```

| Métrica | Rótulos | Conteúdo |
|---|---|---|
| `ipls_http_request_duration_seconds` | method, route, status_class | Latência por rota (padrão do Express, não a URL) |
| `ipls_http_request_errors_total` | method, route, status | Respostas 4xx (exceto 401/404) e 5xx |
| `ipls_chat_duration_seconds` | path | Tempo total do chat. `path`: `agent` (agente), `fallback` (contexto fixo após falha do agente), `context` (contexto fixo direto) |
| `ipls_chat_llm_seconds` | — | Cada chamada ao modelo local feita pelo agente |
| `ipls_chat_tool_rounds` | — | Rodadas de ferramentas por pergunta |
| `ipls_chat_requests_total` | path, result | Perguntas por caminho. Taxa de fallback: `path="fallback"` ÷ total |
| `ipls_chat_checks_total` | status | Verificações automáticas: `aprovada` ou `alerta` |
| `ipls_chat_check_reasons_total` | reason | Motivos de alerta |
| `ipls_chat_feedback_total` | rating | Avaliações 👍 (`up`) e 👎 (`down`) |
| `ipls_sei_sync_runs_total`, `ipls_sei_sync_duration_seconds`, `ipls_sei_sync_documents_total`, `ipls_sei_sync_last_success_timestamp_seconds` | trigger, status, result | Coleta do SEI |
| `ipls_travel_bi_runs_total`, `ipls_travel_bi_duration_seconds`, `ipls_travel_bi_last_success_timestamp_seconds` | trigger, result | Coleta do BI de viagens |
| `ipls_pdf_render_seconds`, `ipls_pdf_renders_total` | result | Geração de PDF pelo Chromium |
| `ipls_login_attempts_total` | result | `ok`, `credenciais`, `bloqueado`, `ad_indisponivel` |
| `ipls_pg_persist_seconds`, `ipls_pg_persist_total`, `ipls_pg_rows_total` | result, op | Gravação no PostgreSQL |
| `ipls_process_*`, `ipls_nodejs_*` | — | Métricas padrão do Node.js |

Os rótulos nunca contêm usuário, pergunta, órgão ou endereço.

Exemplos de consultas:

```promql
# Taxa de alerta das verificações (24 h)
sum(increase(ipls_chat_checks_total{status="alerta"}[24h])) / sum(increase(ipls_chat_checks_total[24h]))
# Taxa de fallback do agente
sum(rate(ipls_chat_requests_total{path="fallback"}[1h])) / sum(rate(ipls_chat_requests_total[1h]))
# p95 do chat
histogram_quantile(0.95, sum by (le) (rate(ipls_chat_duration_seconds_bucket[1h])))
```

## Logs estruturados

O servidor grava uma linha JSON por evento, no stdout (avisos e erros vão para o stderr):

```json
{"ts":"2026-12-01T12:00:00.000Z","level":"info","component":"chat","msg":"Resposta do chat","requestId":"…","path":"agent","ms":8421,"check":"aprovada"}
```

- Campos fixos: `ts`, `level`, `component` e `msg`. O `requestId` aparece nos eventos de uma
  requisição. Ele vem do cabeçalho `X-Request-Id` ou do id da pergunta do chat; sem nenhum dos dois,
  o servidor gera um novo e devolve no cabeçalho `X-Request-Id`.
- Componentes: `http` (uma linha por requisição de `/api`, `/mcp`, `/health` e `/metrics`, com rota,
  status e `ms`), `chat`, `agente`, `sei`, `viagens-bi`, `pdf`, `auth`, `storage`, `mcp`, `ia` e `servidor`.
- Nunca entram no log: senha, token, chave do SEI, cookie, conteúdo de PDF ou HTML. Campos com esses
  nomes viram `[omitido]`, e textos longos são cortados. O login aparece só em hash.
- `LOG_LEVEL`: `debug`, `info` (padrão), `warn` ou `error`. No nível `debug` entram também as
  consultas de progresso do chat, os health checks e as pilhas de erro.
- `LOG_FORMAT=pretty`: texto legível, só para desenvolvimento.

## Verificações automáticas das respostas do chat

Cada resposta passa por verificações feitas pelo servidor, sem chamar outra IA
(`src/server/agent/answerChecks.ts`):

| Motivo | Quando |
|---|---|
| `numero_sem_fonte` | Um número da resposta não aparece nos resultados das ferramentas usadas |
| `sem_ferramenta` | A resposta traz números, mas nenhuma ferramenta foi usada |
| `orgao_divergente` | A resposta cita um órgão que não foi consultado nem perguntado |
| `ano_divergente` | A resposta cita um ano que não foi consultado nem perguntado |
| `vazamento_ferramenta` | Aparece uma pseudo-chamada de ferramenta no texto (`<tool_call>`, `<function=`, `nome(...)`) |
| `vazamento_raciocinio` | Aparece um marcador `<think>` |
| `resposta_vazia` | A resposta está vazia ou curta demais |
| `resposta_cortada` | O modelo atingiu o limite de tokens, ou a resposta termina no meio da frase ou com um bloco aberto |

Como os números são conferidos:

- Aceita arredondamento pela precisão exibida, formato pt-BR ou JSON, `%`, "mil", "milhões",
  troca de kg por t e contas simples entre dois valores consultados (soma, diferença, razão e
  variação percentual).
- Ficam de fora:
  - contagens pequenas (até 31) e anos;
  - números de normas, processos, datas e códigos de indicador;
  - links e fórmulas;
  - números que o próprio usuário escreveu;
  - linhas que se declaram estimativa ("estimativa", "cerca de", "≈").
- No chat com contexto fixo (sem ferramentas), a conferência de números não se aplica. As
  demais verificações continuam.

Com alerta, a resposta aparece normalmente, com um aviso discreto: "Confira os números". O aviso
abre a lista de motivos. A resposta nunca é bloqueada.

## Registro das interações e avaliação 👍/👎

Cada pergunta respondida a um usuário logado fica registrada na coleção `chatInteractions`, gravada
na tabela `ipls.app_records`, como as demais coleções. O registro guarda:

- `requestId`;
- o usuário, só em hash (HMAC com `CHAT_LOG_SALT` ou, sem ela, o `SESSION_SECRET`);
- órgão, ano, pergunta e resposta;
- caminho (agente, fallback ou contexto fixo) e modelo;
- ferramentas usadas, com o tempo de cada uma;
- tempos: total, do LLM e rodadas de ferramentas;
- resultado das verificações;
- avaliação do usuário.

- Abaixo de cada resposta há os botões 👍/👎. O 👎 aceita um motivo opcional. A rota é
  `POST /api/chat/feedback`, com login, e só quem perguntou pode avaliar a própria resposta.
- Retenção: `CHAT_LOG_DAYS` (padrão 90). A limpeza roda ao subir o servidor e a cada 6 horas.
- `CHAT_LOG=off` desliga o registro. As verificações e as métricas continuam.
- Só o administrador consulta os registros (`/api/admin/*`). O `npm run db:export` nunca leva esses
  registros para o `data/database.json`.

## Tela "Saúde do sistema"

Aparece só para o administrador, no menu lateral, e mostra:

- o estado de cada dependência (o mesmo do `/health/ready`);
- as últimas execuções da coleta do SEI, gravadas no banco, e do BI de viagens, guardadas em memória
  desde a última reinicialização;
- a taxa de alertas, de fallback e de 👎 do chat por semana, nas últimas 12 semanas;
- a lista de respostas para revisão, com os filtros "com alerta", "com 👎" e "todas". Cada item
  mostra a pergunta, a resposta, os motivos, as ferramentas e os tempos.
