import { Router } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { env } from '../config/env.js';
import { getAdminClient } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { strictActionLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../middleware/validate.js';

const router = Router();

const ALLOWED_BUCKETS = new Set(['avatars', 'covers', 'posts', 'stories', 'reels', 'chat-media']);
const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.uploadMaxFileSizeMb * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ALLOWED_MIME_PREFIXES.some((prefix) => file.mimetype.startsWith(prefix));
    if (!allowed) {
      return cb(new Error('Unsupported file type. Only image, video, and audio uploads are allowed.'));
    }
    return cb(null, true);
  },
});

router.post(
  '/:bucket',
  requireAuth,
  strictActionLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const { bucket } = req.params;
    if (!ALLOWED_BUCKETS.has(bucket)) {
      return res.status(400).json({ error: 'Invalid storage bucket' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'File is required' });
    }

    const ext = (req.file.originalname.split('.').pop() || 'bin').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const objectPath = `${req.user.id}/${filename}`;

    let storageClient = req.supabase;
    let { error } = await storageClient.storage.from(bucket).upload(objectPath, req.file.buffer, {
      contentType: req.file.mimetype,
      upsert: false,
    });

    // If storage.objects RLS or bucket isn't ready yet, retry via authenticated server-side admin client
    if (error && getAdminClient()) {
      storageClient = getAdminClient();
      if (/not found/i.test(error.message || '')) {
        await storageClient.storage.createBucket(bucket, {
          public: bucket !== 'chat-media',
          fileSizeLimit: env.uploadMaxFileSizeMb * 1024 * 1024,
        });
      }
      const retry = await storageClient.storage.from(bucket).upload(objectPath, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false,
      });
      error = retry.error;
    }

    if (error) {
      return res.status(400).json({
        error: `Supabase Storage upload failed for bucket "${bucket}": ${error.message}`,
      });
    }

    if (bucket === 'chat-media') {
      const { data: signedData, error: signErr } = await storageClient.storage
        .from(bucket)
        .createSignedUrl(objectPath, 60 * 60 * 24 * 7);
      if (!signErr && signedData?.signedUrl) {
        return res.status(201).json({ path: objectPath, url: signedData.signedUrl, mimeType: req.file.mimetype });
      }
    }

    const { data: publicData } = storageClient.storage.from(bucket).getPublicUrl(objectPath);
    return res.status(201).json({ path: objectPath, url: publicData.publicUrl, mimeType: req.file.mimetype });
  })
);

export default router;
