DROP POLICY IF EXISTS deny_public_access ON public.access_points;
CREATE POLICY deny_public_access
  ON public.access_points
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS deny_public_metadata_access ON public.database_metadata;
CREATE POLICY deny_public_metadata_access
  ON public.database_metadata
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
