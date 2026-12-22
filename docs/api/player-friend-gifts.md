# Player friend gifts API

Authenticated endpoints:

- `GET /api/players/friends/:friendId/profile` returns only player ID, display name, the viewer's `availableGifts` profile balance, and the gift status relative to the viewer.
- `POST /api/players/friends/:friendId/gifts` decrements `profile.availableGifts` and creates a pending gift.
- `POST /api/players/friends/:friendId/gifts/open` opens a gift sent by that friend and credits its rewards.

A gift requires an accepted friendship. A sender can have at most one pending gift to the same friend and can send that friend at most one gift per calendar day in the `America/Sao_Paulo` timezone. The reverse direction is independent, so both friends may send each other a gift on the same day. The `profile.availableGifts` decrement, gift creation, gift opening, and reward credit are transactional. Existing gift inventory rows are migrated into the profile balance and removed from `player_inventory`.

The saved reward package is 100 EXP and 10 Digital Energy, plus one Digitama when the recipient has fewer than nine Digitamas. EXP and Digital Energy are still credited when the Digitama collection is at capacity.

The friends list also returns the creation time of any pending gift in either direction. The public profile endpoint returns identity and daily activity streaks, plus the viewer's gift stock/status. It does not return EXP, level progression, inventory contents, Digitama data, or player metrics.
