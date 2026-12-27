import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(__dirname, 'assets');
const IMAGES_DIR = path.join(ASSETS_DIR, 'images');
const UPLOADS_DIR = path.resolve(__dirname, '../../data/uploads');

const router = Router();

const IMAGE_ALIASES = {
  // Clean aesthetic profile photos (1 distinct photo per account)
  'avatar-sophia.jpg': 'avatar-sophia.jpg',
  'avatar-priya.jpg': 'avatar-priya.jpg',
  'avatar-ananya.jpg': 'avatar-ananya.jpg',
  'avatar-sarah.jpg': 'avatar-sarah.jpg',
  'avatar-arjun.jpg': 'avatar-arjun.jpg',
  'avatar-maya.jpg': 'avatar-maya.jpg',
  'avatar-noah.jpg': 'avatar-noah.jpg',
  'sophia.chen.png': 'avatar-sophia.jpg',
  'priya.nair.png': 'avatar-priya.jpg',
  'ananya.rao.png': 'avatar-ananya.jpg',
  'sarah.jenkins.png': 'avatar-sarah.jpg',
  'arjun.mehta.png': 'avatar-arjun.jpg',
  'maya.lin.png': 'avatar-maya.jpg',
  'noah.brooks.png': 'avatar-noah.jpg',
  'demo_alex.png': 'avatar-sophia.jpg',
  'demo_priya.png': 'avatar-priya.jpg',
  'demo_marcus.png': 'avatar-ananya.jpg',
  'demo_sofia.png': 'avatar-sarah.jpg',
  'demo_liam.png': 'avatar-arjun.jpg',
  'demo_zara.png': 'avatar-maya.jpg',
  'demo_noah.png': 'avatar-noah.jpg',

  // Realistic nature post images
  'nature-trees.jpg': 'nature-trees.jpg',
  'nature-flowers.jpg': 'nature-flowers.jpg',
  'nature-clouds.jpg': 'nature-clouds.jpg',
  'nature-mountains.jpg': 'nature-mountains.jpg',
  'nature-beach.jpg': 'nature-beach.jpg',
  'nature-sunset.jpg': 'nature-sunset.jpg',
  'post_1.png': 'nature-trees.jpg',
  'post_2.png': 'nature-flowers.jpg',
  'post_3.png': 'nature-clouds.jpg',
  'post_4.png': 'nature-mountains.jpg',
  'post_5.png': 'nature-beach.jpg',
  'post_6.png': 'nature-sunset.jpg',

  // Realistic nature story images
  'story-trees.jpg': 'story-trees.jpg',
  'story-flowers.jpg': 'story-flowers.jpg',
  'story-clouds.jpg': 'story-clouds.jpg',
  'story-beach.jpg': 'story-beach.jpg',
  'story-sunset.jpg': 'story-sunset.jpg',
  'story_1.png': 'story-trees.jpg',
  'story_2.png': 'story-flowers.jpg',
  'story_3.png': 'story-clouds.jpg',
  'story_4.png': 'story-beach.jpg',
  'story_5.png': 'story-sunset.jpg',

  // Reel cover posters
  'comedy-thumb.png': 'nature-clouds.jpg',
  'tech-thumb.png': 'nature-mountains.jpg',
  'lifestyle-thumb.png': 'nature-flowers.jpg',
  'travel-thumb.png': 'nature-beach.jpg',
  'creative-thumb.png': 'nature-sunset.jpg',
};

function sendImageFile(res, requestedName, fallbackName) {
  const safeName = path.basename(requestedName || '');
  const resolved = IMAGE_ALIASES[safeName] || (fs.existsSync(path.join(IMAGES_DIR, safeName)) ? safeName : fallbackName);
  const filePath = path.join(IMAGES_DIR, resolved);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Image asset not found' });
  }
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(filePath);
}

router.get('/avatars/:name', (req, res) => {
  return sendImageFile(res, req.params.name, 'avatar-sophia.jpg');
});

router.get('/posts/:name', (req, res) => {
  return sendImageFile(res, req.params.name, 'nature-mountains.jpg');
});

router.get('/stories/:name', (req, res) => {
  return sendImageFile(res, req.params.name, 'story-sunset.jpg');
});

router.get('/thumbs/:name', (req, res) => {
  return sendImageFile(res, req.params.name, 'nature-clouds.jpg');
});

router.get('/reels/:file', (req, res) => {
  const safeFile = path.basename(req.params.file);
  const filePath = path.join(ASSETS_DIR, safeFile);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Reel video asset not found' });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Content-Type', 'video/webm');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=86400');

  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    const start = match ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || start > end) {
      return res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', end - start + 1);
    return fs.createReadStream(filePath, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', fileSize);
  return fs.createReadStream(filePath).pipe(res);
});

router.get('/uploads/:name', (req, res) => {
  const safeName = path.basename(req.params.name);
  const target = path.join(UPLOADS_DIR, safeName);
  if (!fs.existsSync(target)) {
    return res.status(404).json({ error: 'Uploaded file not found' });
  }
  return res.sendFile(target);
});

export default router;
