UPDATE public.players AS player
SET state = jsonb_set(
  COALESCE(player.state, '{}'::jsonb),
  '{profile}',
  jsonb_set(
    COALESCE(player.state->'profile', '{}'::jsonb),
    '{availableGifts}',
    to_jsonb(
      LEAST(
        20,
        COALESCE(
          CASE
            WHEN player.state->'profile'->>'availableGifts' ~ '^[0-9]+$'
            THEN (player.state->'profile'->>'availableGifts')::INTEGER
            ELSE 0
          END,
          0
        ) + inventory.quantity
      )
    ),
    true
  ),
  true
)
FROM public.player_inventory AS inventory
WHERE inventory.player_id = player.id
  AND inventory.item_id = 'gift';

DELETE FROM public.player_inventory
WHERE item_id = 'gift';

UPDATE public.players
SET state = jsonb_set(
  state,
  '{profile,availableGifts}',
  to_jsonb(
    LEAST(
      20,
      GREATEST(
        0,
        CASE
          WHEN state->'profile'->>'availableGifts' ~ '^[0-9]+$'
          THEN (state->'profile'->>'availableGifts')::INTEGER
          ELSE 0
        END
      )
    )
  ),
  true
)
WHERE state ? 'profile'
  AND jsonb_typeof(state->'profile') = 'object';
