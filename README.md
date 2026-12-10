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

A API fica disponível em `http://localhost:3000/api`.
A documentação interativa fica em `http://localhost:3000/docs`.

## Endpoints públicos

- `GET /api/health`: verifica a API e a conexão com o banco.
- `GET /api/access-points/version`: retorna a versão global do banco.
- `GET /api/access-points/cells?cellIds=...`: retorna Access Points das células S2.

O endpoint de células aceita de 1 a 100 tokens S2 por chamada. Os tokens usam
o mesmo nível 17 calculado no importador do frontend. A resposta é uma GeoJSON
FeatureCollection compatível com a estrutura atual dos POIs do Digimongo,
incluindo a atribuição e licença do OpenStreetMap.

## Administração manual

A documentação Swagger fica em `/docs`. Use **Authorize** e informe a chave
administrativa configurada em `ADMIN_API_KEY`.

- `GET /api/admin/access-points`: lista e filtra registros, com paginação.
- `GET /api/admin/access-points/{id}`: consulta um registro.
- `POST /api/admin/access-points`: cria um Access Point.
- `PATCH /api/admin/access-points/{id}`: edita um Access Point.
- `DELETE /api/admin/access-points/{id}`: remove um Access Point.

Todas as operações administrativas exigem o cabeçalho `x-admin-api-key`.
Criação, edição e remoção incrementam a versão global dentro da mesma
transação da alteração. IDs com barra, como `node/123`, devem ser enviados
com a barra codificada como `%2F` em chamadas HTTP.

## Deploy na Vercel

A Vercel detecta NestJS automaticamente pelo entrypoint `src/main.ts`.
Não é necessário criar um adaptador serverless nem configurar rewrites para a
API.

1. Importe este repositório como um projeto na Vercel.
2. Configure `DATABASE_URL`, `DATABASE_SSL`, `ADMIN_API_KEY` e
   `FRONTEND_ORIGIN` nas variáveis de ambiente de produção.
3. Use uma URL de conexão PostgreSQL com pooler, quando oferecida pelo provedor.
4. Execute as migrations com `npm run db:migrate` antes de usar a API.

O banco PostgreSQL é externo à Function da Vercel. O filesystem da Function
não é usado para persistir Access Points.

## Variáveis de ambiente

- `DATABASE_URL`: connection string PostgreSQL.
- `DATABASE_SSL`: defina `true` para conexões que exigem TLS.
- `ADMIN_API_KEY`: chave exigida nas operações administrativas.
- `FRONTEND_ORIGIN`: origens permitidas pelo CORS, separadas por vírgulas.
- `PORT`: porta local; fornecida pela Vercel em produção.

## Banco de dados

A migration inicial está em `src/database/migrations`. Execute
`npm run db:migrate` após criar o banco e antes do primeiro uso.

O banco deve ser PostgreSQL gerenciado ou local. A API não mantém dados no
filesystem efêmero da Vercel. Qualquer rotina futura de importação em lote
também deverá atualizar a versão global ao publicar os dados.
