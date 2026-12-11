GRANT SELECT, INSERT, UPDATE ON TABLE public.players TO digimongo_access_points;
CREATE POLICY players_api_access ON public.players FOR ALL TO digimongo_access_points USING (true) WITH CHECK (true);
CREATE POLICY players_deny_public_access ON public.players FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT ON TABLE public.spawn_points TO digimongo_access_points;
CREATE POLICY spawn_points_api_read ON public.spawn_points FOR SELECT TO digimongo_access_points USING (true);
CREATE POLICY spawn_points_deny_public_access ON public.spawn_points FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT ON TABLE public.spawn_areas TO digimongo_access_points;
CREATE POLICY spawn_areas_api_read ON public.spawn_areas FOR SELECT TO digimongo_access_points USING (true);
CREATE POLICY spawn_areas_deny_public_access ON public.spawn_areas FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT ON TABLE public.spawn_profiles TO digimongo_access_points;
CREATE POLICY spawn_profiles_api_read ON public.spawn_profiles FOR SELECT TO digimongo_access_points USING (true);
CREATE POLICY spawn_profiles_deny_public_access ON public.spawn_profiles FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT ON TABLE public.spawn_pools TO digimongo_access_points;
CREATE POLICY spawn_pools_api_read ON public.spawn_pools FOR SELECT TO digimongo_access_points USING (true);
CREATE POLICY spawn_pools_deny_public_access ON public.spawn_pools FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT ON TABLE public.spawn_modifiers TO digimongo_access_points;
CREATE POLICY spawn_modifiers_api_read ON public.spawn_modifiers FOR SELECT TO digimongo_access_points USING (true);
CREATE POLICY spawn_modifiers_deny_public_access ON public.spawn_modifiers FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT, INSERT, DELETE ON TABLE public.spawn_instances TO digimongo_access_points;
CREATE POLICY spawn_instances_api_read ON public.spawn_instances FOR SELECT TO digimongo_access_points USING (true);
CREATE POLICY spawn_instances_api_insert ON public.spawn_instances FOR INSERT TO digimongo_access_points WITH CHECK (true);
CREATE POLICY spawn_instances_api_delete ON public.spawn_instances FOR DELETE TO digimongo_access_points USING (true);
CREATE POLICY spawn_instances_deny_public_access ON public.spawn_instances FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
