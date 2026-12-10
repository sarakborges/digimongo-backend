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

## Decisões de dados

- Os Access Points são indexados por célula S2 de nível 17, igual ao importador atual do Digimongo.
- O cliente consulta a versão global em `GET /api/access-points/version`.
- Os registros são obtidos por célula em `GET /api/access-points/cells?cellIds=...`.
- Toda alteração administrativa incrementa a versão global na mesma transação da alteração.
- Operações de leitura são públicas; operações de escrita exigem o cabeçalho `x-admin-api-key`.
- Nenhum arquivo de dados geográficos é armazenado no repositório ou no filesystem da Function.

## Banco de dados

A migration inicial está em `src/database/migrations`. Execute `npm run db:migrate` após criar o banco e antes do primeiro uso.

O endpoint de documentação Swagger em `/docs` permite inspecionar e executar as operações administrativas. Use o botão **Authorize** para informar a chave administrativa.
