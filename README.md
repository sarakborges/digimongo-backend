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
o mesmo nível 17 calculado pelo sincronizador do backend. A resposta é uma GeoJSON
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

Todas as operações administrativas exigem ���q�^