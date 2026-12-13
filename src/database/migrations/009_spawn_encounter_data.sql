ALTER TABLE public.spawn_instances
  ADD COLUMN IF NOT EXISTS encounter_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.spawn_instances
  ADD CONSTRAINT spawn_instances_encounter_data_object_check
  CHECK (jsonb_typeof(encounter_data) = 'object');
