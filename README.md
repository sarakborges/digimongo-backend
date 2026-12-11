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

Todas as operações administrativas exigem o cabeçalho `x-admin-api-key`.
Criação, edição e remoção incrementam a versão global dentro da mesma
transação da alteração. IDs com barra, como `node/123`, devem ser enviados
com a barra codificada como `%2F` em chamadas HTTP.

## Sincronização de Access Points com OpenStreetMap

O sincronizador que antes ficava no frontend agora roda neste repositório. Ele consulta o catálogo Geofabrik, baixa os extratos regionais PBF, extrai os objetos OSM relevantes, gera um GeoJSON local em `.cache/pois-import/` e importa os registros no PostgreSQL. Os arquivos de dados não são enviados ao GitHub.

Liste as regiões disponíveis:

```bash
npm run db:sync:access-points -- --list-regions
```

Faça primeiro uma simulação limitada a uma região:

```bash
npm run db:sync:access-points -- --region ID_DA_REGIAO --max-regions 1 --dry-run
```

Para importar de verdade, configure `DATABASE_URL` e `DATABASE_SSL` no `.env` do backend e execute o mesmo comando sem `--dry-run`:

```bash
npm run db:sync:access-points -- --region ID_DA_REGIAO --max-regions 1
```

O estado de cada região fica salvo em `.cache/pois-import/state.json`. Execuções seguintes continuam pelas regiões pendentes; `--reimport-region <id>` força a extração novamente. O importador faz upsert por ID OSM e incrementa a versão global após a transação. Não use substituição global para sincronizar uma região.

Opções adicionais: `--refresh-index` atualiza o catálogo Geofabrik; `--no-import` gera somente o GeoJSON local; `--max-regions <n>` limita a quantidade de extratos processados por execução.

Quando as variáveis `SUPABASE_URL` e `SUPABASE_SECRET_KEY` estiverem configuradas, a sincronização também executa a importação de imagens após gravar os Access Points. Use `--skip-images` para pular essa etapa. O processo automático importa apenas arquivos do Wikimedia Commons explicitamente vinculados pelas tags OSM `wikimedia_commons` ou `image`.

## Imagens dos Access Points

As imagens aprovadas são copiadas para o bucket público `digimongo-access-point-images` do projeto Supabase compartilhado com o Nexus2. O sincronizador cria o bucket se ainda não existir. São aceitas imagens JPEG, PNG e WebP de até 2 MB, com licença CC0, domínio público, CC BY ou CC BY-SA e os metadados de autoria/licença são mantidos no banco. A versão global do banco é incrementada quando uma imagem é atualizada, invalidando o cache local do mapa.

Configure no backend:

- `SUPABASE_URL`: URL do projeto Supabase do Nexus2 (`https://ndluvfaexfdbhwnwooip.supabase.co`), onde está o bucket compartilhado.
- `SUPABASE_SECRET_KEY`: chave secreta de servidor desse mesmo projeto Nexus2. A chave antiga `SUPABASE_SERVICE_ROLE_KEY` também é aceita. Nunca exponha essa chave no frontend.

O PostgreSQL dos Access Points continua separado: `DATABASE_URL` aponta para o banco do Digimongo; somente o Storage de imagens usa o projeto Nexus2.

Para encontrar fotos georreferenciadas próximas, gere um relatório de revisão. A busca usa uma amostra distribuída por categoria, com 20 Access Points e raio padrão de 100 metros:

```bash
npm run db:import:access-point-images -- --review
```

O relatório e o cache ficam em `.cache/access-point-images/`. Continue a amostra com `--offset 20`, aumente a amostra com `--limit 50` ou ajuste o raio com `--radius 150`. O cache de busca expira em 30 dias; use `--refresh` para consultar novamente.

Candidatas encontradas apenas por proximidade **não são associadas automaticamente**. Para aprovar uma imagem, crie um JSON com os pares revisados:

```json
[
  {
    "accessPointId": "node/123",
    "commonsTitle": "File:Nome da imagem.jpg"
  }
]
```

Importe somente as aprovações:

```bash
npm run db:import:access-point-images -- --approved-file .cache/access-point-images/approved.json
```

Use `--dry-run` para validar licenças e metadados sem enviar arquivos. A opção `--retry-skipped` reavalia imagens anteriormente ignoradas. Imagens sem licença permitida, sem crédito exigido ou em formato não suportado não são armazenadas.

## Importação manual de GeoJSON

O importador manual continua disponível para arquivos GeoJSON externos ou já preparados. Ele lê o arquivo sem carregá-lo inteiro na memória. Execute primeiro uma simulação:

```bash
npm run db:import:access-points -- --input .cache/pois-import/pois.geojson --dry-run
```

Para publicar os registros, configure `DATABASE_URL` e `DATABASE_SSL` no
arquivo `.env` e execute:

```bash
npm run db:import:access-points -- --input .cache/pois-import/pois.geojson
```

A importação usa lotes de 250 registros por padrão e pode ajustar o tamanho
com `--batch-size 100`. Registros existentes com o mesmo ID são atualizados.
A versão global é incrementada uma única vez, somente depois que todos os
lotes forem gravados. A operação inteira usa uma transação: se ocorrer uma
falha, as alterações são revertidas.

Use `--replace` somente quando o arquivo contiver o conjunto completo que
deve substituir o banco atual. Essa opção remove os registros existentes e
importa o conteúdo do arquivo na mesma transação.

Antes de importar conjuntos grandes, verifique o tamanho do banco disponível
no plano do PostgreSQL. Um arquivo mundial pode ultrapassar a quota gratuita.

## Deploy na Vercel

A Vercel detecta NestJS automaticamente pelo entrypoint `src/main.ts`.
Não é necessário criar um adaptador serverless nem configurar rewrites para a
API.

1. Importe este repositório como um projeto na Vercel.
2. Configure `DATABASE_URL`, `DATABASE_SSL`, `ADMIN_API_KEY`,
   `FRONTEND_ORIGIN`, `SUPABASE_URL` e `SUPABASE_SECRET_KEY` nas variáveis de
   ambiente de produção. Para `SUPABASE_URL` e `SUPABASE_SECRET_KEY`, use o
   projeto Nexus2 que hospeda o bucket compartilhado; mantenha `DATABASE_URL`
   apontando para o PostgreSQL do Digimongo.
3. Use uma URL de conexão PostgreSQL com pooler, quando oferecida pelo provedor.
4. Execute as migrations com `npm run db:migrate` antes de usar a API.

O banco PostgreSQL é externo à Function da Vercel. O filesystem da Function
não é usado para persistir Access Points.

## Variáveis de ambiente

- `DATABASE_URL`: connection string PostgreSQL.
- `DATABASE_SSL`: defina `true` para conexões que exigem TLS.
- `ADMIN_API_KEY`: chave exigida nas operações administrativas.
- `FRONTEND_ORIGIN`: origens permitidas pelo CORS, separadas por vírgulas.
- `SUPABASE_URL`: URL do projeto Supabase do Nexus2 usado pelo Storage.
- `SUPABASE_SECRET_KEY`: chave secreta usada somente no backend para enviar imagens.
- `SUPABASE_SERVICE_ROLE_KEY`: alternativa legada à chave secreta nova.
- `PORT`: porta local; fornecida pela Vercel em produção.

## Banco de dados

A migration inicial está em `src/database/migrations`. Execute
`npm run db:migrate` após criar o banco e antes do primeiro uso.

O banco deve ser PostgreSQL gerenciado ou local. A API não mantém dados no
filesystem efêmero da Vercel.


## Gameplay e dados do jogador

O backend também mantém os encontros naturais e o estado de cada jogador:

- `GET /api/spawns/nearby?latitude=...&longitude=...&radiusMeters=150`: retorna encontros ativos dentro do raio solicitado.
- `POST /api/players/session`: cria ou restaura uma sessão anônima enviando um token aleatório e o estado local legado, se existir.
- `GET /api/players/state`: carrega os dados do jogador. Requer `Authorization: Bearer <token>`.
- `PATCH /api/players/state`: persiste as seções alteradas do jogador. Requer o mesmo Bearer token.

O token identifica uma instalação anônima e não é uma conta recuperável. O cliente deve manter somente esse token no `localStorage`; perfil, coleção, Digitamas e estado de encontros são mantidos no PostgreSQL. O backend grava somente o hash SHA-256 do token.

## Importar o mundo de spawns

Após executar as migrations:

```bash
npm run db:import:spawns
```

O importador baixa o manifesto e os arquivos JSON/GeoJSON versionados no repositório `sarakborges/digimongo`, e importa pontos, habitats, nests, perfis, pools e modificadores em uma transação. Por padrão, usa a branch `main`; selecione outra revisão com `--ref <branch-ou-tag>`.

A importação faz upsert. Use `--replace` somente quando desejar substituir todo o dataset e apagar as instâncias geradas. O backend consulta o banco e devolve apenas encontros ativos próximos; não transfere os arquivos geográficos ao frontend.


## Gameplay e dados do jogador

- `GET /api/spawns/nearby?latitude=...&longitude=...&radiusMeters=150`: retorna encontros ativos dentro do raio solicitado.
- `POST /api/players/session`: cria ou restaura uma sessão anônima enviando um token aleatório e o estado local legado, se existir.
- `GET /api/players/state`: carrega os dados do jogador. Requer `Authorization: Bearer <token>`.
- `PATCH /api/players/state`: persiste as seções alteradas do jogador. Requer o mesmo Bearer token.

O token identifica uma instalação anônima e não é uma conta recuperável. O cliente deve manter somente esse token no `localStorage`; perfil, coleção, Digitamas e estado individual de spawn são mantidos no PostgreSQL. O backend grava somente o hash SHA-256 do token.

## Importar o mundo de spawns

Após executar as migrations:

```bash
npm run db:import:spawns
```

O importador baixa o manifesto e os arquivos JSON/GeoJSON da revisão de origem fixada no script e importa pontos, habitats, nests, perfis, pools e modificadores em uma transação. Se for necessário trocar a fonte, use `--ref <branch-ou-tag-ou-commit>`.

A importação faz upsert. Use `--replace` somente quando desejar substituir todo o dataset e apagar as instâncias geradas. O backend consulta o banco e devolve apenas encontros ativos próximos; não transfere os arquivos geográficos ao frontend.
