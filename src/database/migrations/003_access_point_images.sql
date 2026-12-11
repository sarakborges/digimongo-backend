ALTER TABLE public.access_points
  ADD COLUMN IF NOT EXISTS image_source TEXT,
  ADD COLUMN IF NOT EXISTS image_license TEXT,
  ADD COLUMN IF NOT EXISTS image_license_url TEXT,
  ADD COLUMN IF NOT EXISTS image_attribution TEXT,
  ADD COLUMN IF NOT EXISTS image_page_url TEXT,
  ADD COLUMN IF NOT EXISTS image_storage_path TEXT,
  ADD COLUMN IF NOT EXISTS image_import_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS image_error TEXT,
  ADD COLUMN IF NOT EXISTS image_checked_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'access_points_image_import_status_check'
      AND conrelid = 'public.access_points'::regclass
  ) THEN
    ALTER TABLE public.access_points
      ADD CONSTRAINT access_points_image_import_status_check
      CHECK (
        image_import_status IN ('pending', 'imported', 'skipped', 'failed')
      );
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS access_points_image_import_status_idx
  ON public.access_points (image_import_status)
  WHERE image_import_status IN ('pending', 'failed');
