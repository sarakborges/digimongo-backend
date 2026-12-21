# Player friend gifts API

Authenticated endpoints:

- `GET /api/players/friends/:friendId/profile` returns only player ID, display name, the viewer's gift stock, and the gift status relative to the viewer.
- `POST /api/players/friends/:friendId/gifts` consumes one `gift` inventory item and creates a pending gift.
- `POST /api/players/friends/:friendId/gifts/open` opens a gift sent by that friend and credits its rewards.

A gift requires an accepted friendship. The sender cannot create another pending gift for the same pair, and the pair has a one-gift-per-day limit based on the `America/Sao_Paulo` calendar day. The inventory decrement, gift creation, gift opening, and reward credit are transactional.

The saved reward package is 100 EXP and 10 Digital Energy, plus one Digitama when the recipient has fewer than nine Digitamas. EXP and Digital Energy are still credited when the Digitama collection is at capacity.

The public profile endpoint returns identity and daily activity streaks, plus the viewer's gift stock/status. It does not return EXP, level progression, inventory contents, Digitama data, or player metrics.
