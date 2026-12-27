-- ============================================================================
-- ConnectHub Migration 003: Supabase Storage Buckets & Policies
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('covers', 'covers', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('posts', 'posts', true, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']),
  ('stories', 'stories', true, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']),
  ('reels', 'reels', true, 52428800, ARRAY['video/mp4', 'video/webm', 'image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read for public social media buckets
DROP POLICY IF EXISTS "Public social media readable" ON storage.objects;
CREATE POLICY "Public social media readable"
  ON storage.objects FOR SELECT
  USING (bucket_id IN ('avatars', 'covers', 'posts', 'stories', 'reels'));

-- Authenticated users can upload into their own <uid>/ folder
DROP POLICY IF EXISTS "Authenticated users upload own social media" ON storage.objects;
CREATE POLICY "Authenticated users upload own social media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND bucket_id IN ('avatars', 'covers', 'posts', 'stories', 'reels')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users can delete their own uploaded objects
DROP POLICY IF EXISTS "Users manage own uploaded social media" ON storage.objects;
CREATE POLICY "Users manage own uploaded social media"
  ON storage.objects FOR DELETE
  USING (
    auth.role() = 'authenticated'
    AND bucket_id IN ('avatars', 'covers', 'posts', 'stories', 'reels', 'chat-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Private chat media: authenticated upload into own folder, readable by authenticated users via signed URLs
DROP POLICY IF EXISTS "Authenticated users upload chat media" ON storage.objects;
CREATE POLICY "Authenticated users upload chat media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Authenticated users read chat media" ON storage.objects;
CREATE POLICY "Authenticated users read chat media"
  ON storage.objects FOR SELECT
  USING (
    auth.role() = 'authenticated'
    AND bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
