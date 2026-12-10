# Digimongo Backend

API do Digimongo construída com NestJS 12, PostgreSQL e preparada para deploy na Vercel.

## Requisitos

- Node.js 22.12 ou superior na linha 22.x
- PostgreSQL gerenciado ou local
- npm

## Desenvolvimento local

```bash
npm install
cp .env.example .env
npm run db:migrate
npm run start:dev
```

A API fica disponível em `http://localhost:3000/api`. A documentação interativa fica em `http://localhost:3000/docs`.

## Endpoints públicos

| Método | Endpoint | Descrição |
| --- | --- | --- |
| GET | `/api/health` | Verifica API e conexão com o banco |
| GET | `/api/access-points/version` | Retorna a versão global do banco |
| GET | `/api/access-points/cells?cellIds=...` | Retorna os Access Points das células S2 informadas |

O endpoint de células aceita de 1 a 100 tokens S2 por chamada. Os tokens usam o mesmo nível 17 calculado no importador do frontend. A resposta é uma GeoJSON FeatureCollection compatível com a estrutura atual dos POIs do Digimongo.

## Administração manual

A documentação Swagger fica em `/docs`. Use **Authorize** e informe a chave administrativa configurada em `ADMIN_API_KEY`.

| Método | Endpoint | Descrição |
| --- | --- | --- |
| GET | `/api/admin/access-points` | Lista e filtra registros, com paginação |
| GET | `/api/admin/access-points/{id}` | Consulta um registro |
| POST | `/api/admin/access-points` | Cria um Access Point |
| PATCH | `/api/admin/access-points/{id}` | Edita um Access Point |
| DELETE | `/api/admin/access-points/{id}` | Remove um Access Point |

Todas as operações administrativas exigem o cabeçalho `x-admin-api-key`. Criação, edição e remoção incrementam a versão global dentro da mesma transação da alteração. IDs com barra, como `node/123`, devem ser enviados com a barra codificada como `%2F` em chamadas HTTP.

## Deploy na Vercel

A Vercel detecta NestJS automaticamente pelo entrypoint `src/main.ts`. Não é necessário criar um adaptador serverless nem configurar rewrites para a API.

1. Importe este repositório como um projeto na Vercel.
2. Configure as variáveis de ambiente de produção: `DATABASE_URL`, `DATABASE_SSL`, `ADMIN_API_KEY` e `FRONTEND_ORIGIN`.
3. Use uma URL de conexão PostgreSQL com pooler, quando oferecida pelo provedor.
4. Execute as migrations com `npm run db:migrate` antes de usar a API.

O banco PostgreSQL é externo à Function da Vercel. O filesystem da Function não é usado para persistir Access Points.

## Variáveis de ambiente

| Variável | Uso |
| --- | --- |
| `DATABASE_URL` | Connection string PostgreSQL |
| `DATABASE_SSL` | Define `true` para conexões que exigem TLS |
| `ADMIN_API_KEY` | Chave exigida nas operações administrativas |
| `FRONTEND_ORIGIN` | Origem permitida pelo CORS; aceita uma lista separada por vírgulas |
| `PORT` | Porta local; fornecida pela Vercel em produção |

## Banco de dados

A migration inicial está em `src/database/migrations`. Execute `npm run db:migrate` após criar o banco e antes do primeiro uso.

O banco deve ser PostgreSQL gerenciado ou local. A API não mantém dados no filesystem efêmero da Vercel. Qualquer rotina futura de importação em lote também deverá atualizar a versão global ao publicar os dados.
