# Shared game catalogs

The frontend repository is the canonical source for static game catalogs:
`src/GameData/Catalogs`.

The backend does not keep editable copies of Digimon species, attacks, items, or
item categories. Before building the backend or starting its development
server, `scripts/sync-shared-catalogs.mjs` downloads the canonical JSON files
from the frontend repository and writes generated files to
`src/catalogs/shared`. That generated directory is ignored by Git.

The backend pins the source commit through `DIGIMONGO_CATALOGS_REF` in the
synchronization script. Update that commit after the corresponding frontend
catalog change has been committed. A build fails when the source cannot be
retrieved or catalog records are inconsistent. The species catalog may include
forms that are available only through evolution; wild and nest pools remain an
explicit subset of species that can spawn naturally.

Static metadata is bundled into the frontend and loaded by the backend at
build time. It is not fetched from an API during gameplay. This includes the
canonical Field and Field-specific Digitama catalogs. The inventory API
returns only player-specific quantities; the frontend combines those values
with its local item catalog. The available gift balance is stored in
`players.state.profile.availableGifts`, not in `player_inventory`.
