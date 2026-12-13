-- The encounter generator uses ON CONFLICT to initialize encounter_data.
-- Keep the backend role limited to updating this single column.
GRANT UPDATE (encounter_data)
ON TABLE public.spawn_instances
TO digimongo_access_points;

DROP POLICY IF EXISTS spawn_instances_api_update
ON public.spawn_instances;

CREATE POLICY spawn_instances_api_update
ON public.spawn_instances
FOR UPDATE
TO digimongo_access_points
USING (true)
WITH CHECK (true);
