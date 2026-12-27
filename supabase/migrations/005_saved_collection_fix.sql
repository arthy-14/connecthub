-- ============================================================================
-- ConnectHub Migration 005: Ensure public.saved_collection / saved_collections
-- compatibility without duplicating base tables or disabling RLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.saved_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 60),
  cover_url TEXT DEFAULT '',
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

ALTER TABLE public.saved_collections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own saved collections" ON public.saved_collections;
CREATE POLICY "Users manage own saved collections"
  ON public.saved_collections FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- If existing code or queries reference singular public.saved_collection and no base table
-- with that name exists yet, expose a RLS-enforcing (security_invoker) updatable view.
DO $$
BEGIN
  IF to_regclass('public.saved_collection') IS NULL THEN
    EXECUTE 'CREATE VIEW public.saved_collection WITH (security_invoker = true) AS SELECT * FROM public.saved_collections';
  END IF;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
