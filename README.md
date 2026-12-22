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

O sincronizador consulta diretamente o OpenStreetMap para o município de Porto Alegre
(relação administrativa OSM `242397`). As consultas à Overpass API são divididas em
áreas menores; os resultados são filtrados pelo limite municipal e gravados
diretamente no PostgreSQL. Nenhum GeoJSON é gerado. As respostas brutas da Overpass
API ficam em `.cache/pois-import/overpass/` para permitir retomar execuções.

Configure `DATABASE_URL` e, quando necessário, `DATABASE_SSL` no `.env` do backend.
Simule a importação antes de gravar:

```bash
npm run db:sync:access-points -- --dry-run
```

Para importar:

```bash
npm run db:sync:access-points
```

Use `--refresh` para ignorar o cache das consultas Overpass, `--batch-size <n>`
para ajustar os lotes e `--skip-images` para pular a etapa de imagens. A opção
`--replace` remove todos os Access Points atuais antes da gravação dos registros
de Porto Alegre; é destrutiva e deve ser usada somente quando a tabela inteira
precisar ser substituída pelo conjunto municipal.

## Imagens dos Access Points

As imagens encontradas são armazenadas no bucket público
`digimongo-access-point-images` do Supabase. Configure `SUPABASE_URL` e uma chave
de servidor de Storage no `.env` (`SUPABASE_STORAGE_SECRET_KEY`,
`SUPABASE_SECRET_KEY` ou `SUPABASE_SERVICE_ROLE_KEY`). Nunca exponha essas chaves
no frontend.

O importador preserva metadados de autoria e licença disponíveis no Wikimedia
Commons, mas não exige uma licença específica como condição para encontrar ou
associar uma imagem. A mesma imagem pode ser reutilizada em mais de um Access Point.
Formatos aceitos: JPEG, PNG e WebP, com limite de 2 MB.

Para descobrir e importar automaticamente imagens próximas de todos os Access
Points sem imagem:

```bash
npm run db:import:access-point-images -- --discover
```

Para gerar um relatório de revisão:

```bash
npm run db:import:access-point-images -- --review
```

A busca usa raio padrão de 200 metros e percorre todos os registros elegíveis.
Use `--limit <n>` e `--offset <n>` para processar uma parte, `--radius <metros>`
para ajustar o raio e `--refresh` para ignorar o cache. Os arquivos de cache e
relatório ficam em `.cache/access-point-images/`.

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

## Sincronização de mundo em tempo real

O mapa usa uma conexão WebSocket autenticada em `/api/realtime` para presença e atualização dos encontros:

1. O cliente abre a conexão e envia `{ "type": "authenticate", "accessToken": "..." }`.
2. Após autenticar, envia `{ "type": "position", "latitude": ..., "longitude": ... }` a cada 5 segundos.
3. O backend persiste presença quando se passam 15 segundos ou quando o jogador se desloca pelo menos 40 metros (intervalo mínimo de 5 segundos).
4. O backend compara as regiões S2 de Access Points (nível 17) e Dungeons (nível 14) com o snapshot em cache da conexão e atualiza as coleções quando a região muda.
5. Os spawns são atualizados após deslocamento mínimo de 600 metros e intervalo de 10 segundos, ou quando o snapshot chega a 60 segundos de idade.
6. Quando qualquer coleção muda, o backend envia um único `world.snapshot` contendo `accessPoints`, `dungeons` e `spawns`. As coleções não alteradas são reutilizadas do cache da sessão.

Access Points e Dungeons são obtidos em uma única consulta ao catálogo do PostgreSQL. O backend deriva as dungeons deterministicamente dos Access Points por célula S2 de nível 14: seleciona deterministicamente um conjunto de âncoras reais que cobre todos os Access Points daquela célula em um raio máximo de 200 metros. A seleção usa desempate por hash estável e não depende da ordem dos registros nem da região vizinha carregada pelo jogador. Células sem Access Points não recebem coordenadas artificiais. O resultado é enviado como parte do `world.snapshot`; nenhuma tabela, arquivo ou dataset GeoJSON de dungeons é gerado. A conexão não substitui os endpoints transacionais: coleta de Access Points, captura, descarte e alterações de jogador continuam usando HTTP autenticado, com suas validações e chaves de idempotência. Não há mais requests REST separados para carregar os três catálogos.

A Vercel encerra conexões WebSocket ao atingir a duração máxima da Function. O cliente reconecta com backoff e envia a posição atual ao autenticar novamente. A presença e os encontros permanecem no PostgreSQL; nenhum estado durável depende da memória do processo.

## Gameplay e dados do jogador

O backend mantém os encontros naturais e o estado individual de cada jogador:

- `GET /api/spawns/nearby?latitude=...&longitude=...&radiusMeters=...`: retorna encontros ativos próximos.
- `POST /api/players/session`: cria ou restaura uma sessão anônima e importa o estado local legado no primeiro acesso.
- `GET /api/players/state`: carrega os dados persistidos. Requer `Authorization: Bearer <token>`.
- `PATCH /api/players/state`: atualiza as seções do estado do jogador. Requer o mesmo Bearer token.

O token identifica uma instalação anônima e não representa uma conta recuperável. O frontend mantém somente esse token no `localStorage`; perfil, coleção, Digitamas e estado individual de spawn ficam no PostgreSQL. O backend armazena somente o hash SHA-256 do token.

## Atualizar somente os pools de spawns

Para publicar alterações na composição dos pools sem reimportar spawn points,
habitats ou nests, use o importador específico:

```bash
npm run db:import:spawn-pools -- --ref main
```

O comando lê `public/data/spawns/pools.json` do repositório do frontend e
atualiza somente as linhas correspondentes em `spawn_pools`. Uma versão
inferior ou igual à versão já gravada não sobrescreve o pool atual.

## Importar o mundo de spawns

Após executar as migrations, gere o dataset municipal e importe-o:

```bash
npm run db:generate:spawns
npm run db:import:spawns -- --input-dir .cache/spawns-import/porto-alegre/dataset
```

O gerador usa Nominatim e Overpass do OpenStreetMap para produzir spawn points, habitats e nests de Porto Alegre. O cache fica em `.cache/spawns-import/porto-alegre/`; execute novamente para retomar tiles concluídos, use `--max-tiles 3` para limitar uma execução ou `--refresh` para refazer a coleta. Os arquivos de configuração de perfis, pools e modificadores são copiados da revisão de origem fixada no script.

Também é possível importar diretamente o dataset versionado originalmente no frontend, sem gerar novamente a região:

```bash
npm run db:import:spawns
```

O importador aceita `--input-dir <diretório>` para ler arquivos locais ou `--ref <branch-ou-tag-ou-commit>` para selecionar uma revisão remota. A importação padrão faz upsert; use `--replace` somente quando desejar substituir o dataset inteiro e apagar as instâncias geradas. A API consulta o PostgreSQL e devolve somente encontros ativos próximos; o frontend não transfere arquivos geográficos.
