import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createUserClient, getAdminClient, hasCustomProvider } from '../config/supabase.js';
import { getProfilesMeta, pickExistingColumns } from '../utils/profilesRepo.js';
import { getAvailableTables, getSchemaDefinitions, resolveSavedCollectionTable } from '../utils/tableResolver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(__dirname, 'assets');
const IMAGES_DIR = path.join(ASSETS_DIR, 'images');

export const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD || 'ConnectHubDemo!2026';

export const DEMO_ACCOUNTS = [
  {
    username: 'sophia.chen',
    full_name: 'Sophia Chen',
    email: 'demo.alex@demo.connecthub.app',
    bio: 'Software engineer, nature photographer & clean UI builder sharing daily workflows.',
    interests: ['Photography', 'Nature', 'Coding', 'Design'],
    is_private: false,
    avatarFile: 'avatar-sophia.jpg',
  },
  {
    username: 'priya.nair',
    full_name: 'Priya Nair',
    email: 'demo.priya@demo.connecthub.app',
    bio: 'Python & ML researcher • Morning forest walks, espresso & clean code.',
    interests: ['Python', 'AI', 'Photography', 'Nature'],
    is_private: false,
    avatarFile: 'avatar-priya.jpg',
  },
  {
    username: 'ananya.rao',
    full_name: 'Ananya Rao',
    email: 'demo.marcus@demo.connecthub.app',
    bio: 'Backend engineer & mountain hiker • Java Streams, wildflowers & alpine trails.',
    interests: ['Java', 'Travel', 'Tech', 'Hiking'],
    is_private: false,
    avatarFile: 'avatar-ananya.jpg',
  },
  {
    username: 'sarah.jenkins',
    full_name: 'Sarah Jenkins',
    email: 'demo.sofia@demo.connecthub.app',
    bio: 'Cloud skies, coastal sunsets & creative storytelling through modern web engineering.',
    interests: ['Travel', 'Photography', 'Design', 'AI'],
    is_private: false,
    avatarFile: 'avatar-sarah.jpg',
  },
  {
    username: 'arjun.mehta',
    full_name: 'Arjun Mehta',
    email: 'demo.liam@demo.connecthub.app',
    bio: 'Focus sprints, golden hour beaches & everyday developer humor.',
    interests: ['Travel', 'Coding', 'Fitness', 'Photography'],
    is_private: false,
    avatarFile: 'avatar-arjun.jpg',
  },
  {
    username: 'maya.lin',
    full_name: 'Maya Lin',
    email: 'demo.zara@demo.connecthub.app',
    bio: 'Product designer & botanical flower photography enthusiast • Building in public.',
    interests: ['Design', 'Art', 'Flowers', 'Photography'],
    is_private: true,
    avatarFile: 'avatar-maya.jpg',
  },
  {
    username: 'noah.brooks',
    full_name: 'Noah Brooks',
    email: 'demo.noah@demo.connecthub.app',
    bio: 'Systems notes, misty mountain peaks & quiet evening cloud gazing.',
    interests: ['Tech', 'Mountains', 'Coding'],
    is_private: false,
    avatarFile: 'avatar-noah.jpg',
  },
];

const DEMO_REELS = [
  {
    key: 'comedy',
    username: 'arjun.mehta',
    file: 'coding-motivation.webm',
    thumbFile: 'nature-clouds.jpg',
    caption: 'Comedy & Entertainment: POV when your build succeeds on the first try before a live talk 😂💻 #comedy #entertainment #developerlife #funny',
    audio_title: 'Funny Glitch Beat • Trending Audio',
    hashtags: ['comedy', 'entertainment', 'developerlife', 'funny'],
  },
  {
    key: 'tech',
    username: 'ananya.rao',
    file: 'java-programming.webm',
    thumbFile: 'nature-mountains.jpg',
    caption: 'Technology & Coding: Java Streams & real-time WebSocket architecture made clean 🚀 #technology #coding #java #tech',
    audio_title: 'Lo-Fi Code Sprint Mix',
    hashtags: ['technology', 'coding', 'java', 'tech'],
  },
  {
    key: 'lifestyle',
    username: 'priya.nair',
    file: 'python-tips.webm',
    thumbFile: 'nature-flowers.jpg',
    caption: 'Lifestyle: Morning coffee, fresh blooms & balanced mindful focus routine ✨☕ #lifestyle #morningroutine #wellness #productivity',
    audio_title: 'Calm Espresso Jazz',
    hashtags: ['lifestyle', 'morningroutine', 'wellness', 'productivity'],
  },
  {
    key: 'travel',
    username: 'sarah.jenkins',
    file: 'ai-technology.webm',
    thumbFile: 'nature-beach.jpg',
    caption: 'Travel: Golden coast waves & sunset horizon views by the beach 🌅🌊 #travel #wanderlust #beach #explore',
    audio_title: 'Golden Horizon Synth',
    hashtags: ['travel', 'wanderlust', 'beach', 'explore'],
  },
  {
    key: 'creative',
    username: 'sophia.chen',
    file: 'study-motivation.webm',
    thumbFile: 'nature-sunset.jpg',
    caption: 'Creative & Trending: Warm sunset palettes & smooth micro-interactions 🎨⚡ #creative #trending #sunset #design',
    audio_title: 'Neon Pulse Remix',
    hashtags: ['creative', 'trending', 'sunset', 'design'],
  },
];

function readImageBuffer(filename) {
  const fullPath = path.join(IMAGES_DIR, filename);
  if (fs.existsSync(fullPath)) return fs.readFileSync(fullPath);
  return null;
}

async function uploadDemoBuffer(admin, bucket, objectPath, buffer, contentType) {
  await admin.storage.from(bucket).upload(objectPath, buffer, { contentType, upsert: true });
  return admin.storage.from(bucket).getPublicUrl(objectPath).data.publicUrl;
}

async function getActorSessionClient(account, cacheMap) {
  if (hasCustomProvider() || !account?.email) return null;
  if (cacheMap.has(account.username)) return cacheMap.get(account.username);
  const anon = createUserClient(null);
  if (!anon?.auth?.signInWithPassword) return null;
  const { data } = await anon.auth.signInWithPassword({
    email: account.email,
    password: DEMO_PASSWORD,
  });
  const cli = data?.session?.access_token ? createUserClient(data.session.access_token) : null;
  if (cli) cacheMap.set(account.username, cli);
  return cli;
}

/**
 * Idempotently seeds realistic ConnectHub sample profiles and social data.
 * Uses each demo user's own authenticated JWT client when `service_role` lacks table grants,
 * so every demo account restores directly in Supabase Postgres respecting RLS.
 */
export async function seedConnectHubDemoData(customAdminClient = null) {
  const admin = customAdminClient || getAdminClient();
  if (!admin) {
    throw new Error('Server Supabase secret/service-role key is required to seed sample data.');
  }

  const summary = {
    profilesSeeded: 0,
    followersSeeded: 0,
    followRequestsSeeded: 0,
    postsSeeded: 0,
    reelsSeeded: 0,
    storiesSeeded: 0,
    conversationsSeeded: 0,
    messagesSeeded: 0,
    callsSeeded: 0,
    notificationsSeeded: 0,
    savedCollectionsSeeded: 0,
    savedPostsSeeded: 0,
    skippedMissingTables: [],
  };

  const schemaDefs = await getSchemaDefinitions();
  const actorClients = new Map();

  const { data: userListData } = await admin.auth.admin.listUsers({ perPage: 200 });
  const existingByEmail = new Map((userListData?.users || []).map((u) => [String(u.email || '').toLowerCase(), u]));

  // Obtain an authenticated client first so table probes succeed even if service_role lacks grants yet
  let firstUserClient = null;
  for (const acc of DEMO_ACCOUNTS) {
    let authUser = existingByEmail.get(acc.email.toLowerCase());
    if (!authUser) {
      const created = await admin.auth.admin.createUser({
        email: acc.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: { username: acc.username, full_name: acc.full_name },
      });
      if (created.error) {
        throw new Error(`Failed creating sample user ${acc.username}: ${created.error.message}`);
      }
      authUser = created.data.user;
    } else if (admin.auth?.admin?.updateUserById) {
      await admin.auth.admin
        .updateUserById(authUser.id, {
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: { username: acc.username, full_name: acc.full_name },
        })
        .catch(() => {});
    }

    const cli = await getActorSessionClient(acc, actorClients);
    if (cli && !firstUserClient) firstUserClient = cli;
  }

  const probeClient = firstUserClient || admin;
  const availableTables = await getAvailableTables(probeClient);
  const tables = new Set([...schemaDefs, ...availableTables]);
  const profilesMeta = await getProfilesMeta(probeClient);
  const adminHasLowerSocialAccess = !(await admin.from('posts').select('id').limit(1)).error;
  const adminHasProfilesAccess = !(await admin.from(profilesMeta.tableName).select('id').limit(1)).error;

  const usersByUsername = new Map();

  for (const acc of DEMO_ACCOUNTS) {
    const { data: refreshedList } =
      existingByEmail.has(acc.email.toLowerCase())
        ? { data: { users: Array.from(existingByEmail.values()) } }
        : await admin.auth.admin.listUsers({ perPage: 200 });
    const authUser = (refreshedList?.users || []).find(
      (u) => String(u.email || '').toLowerCase() === acc.email.toLowerCase()
    );
    if (!authUser) continue;

    const actorCli = (await getActorSessionClient(acc, actorClients)) || admin;
    const avatarBuf = readImageBuffer(acc.avatarFile) || Buffer.from([]);
    const avatarUrl = await uploadDemoBuffer(admin, 'avatars', `profiles/${acc.avatarFile}`, avatarBuf, 'image/jpeg');

    const rowPayload = pickExistingColumns(
      {
        id: authUser.id,
        username: acc.username,
        full_name: acc.full_name,
        email: acc.email,
        bio: acc.bio,
        avatar_url: avatarUrl,
        interests: acc.interests,
        is_private: acc.is_private,
        is_verified: acc.username === 'sophia.chen' || acc.username === 'sarah.jenkins',
        onboarding_completed: true,
        is_online: acc.username !== 'noah.brooks',
      },
      profilesMeta
    );

    const writer = adminHasProfilesAccess ? admin : actorCli;
    const { error: profErr } = await writer.from(profilesMeta.tableName).upsert(rowPayload, { onConflict: 'id' });
    if (profErr) {
      throw new Error(`Failed upserting profile ${acc.username}: ${profErr.message}`);
    }
    if (adminHasLowerSocialAccess) {
      await admin
        .from(profilesMeta.tableName)
        .delete()
        .ilike('username', acc.username)
        .neq('id', authUser.id)
        .then(() => {})
        .catch(() => {});
    }
    usersByUsername.set(acc.username, { ...acc, id: authUser.id, avatar_url: avatarUrl, client: actorCli });
    summary.profilesSeeded++;
  }

  const sophia = usersByUsername.get('sophia.chen');
  const priya = usersByUsername.get('priya.nair');
  const ananya = usersByUsername.get('ananya.rao');
  const sarah = usersByUsername.get('sarah.jenkins');
  const arjun = usersByUsername.get('arjun.mehta');
  const maya = usersByUsername.get('maya.lin');
  const noah = usersByUsername.get('noah.brooks');

  const checkTable = (name) => {
    const exists = tables.has(name);
    if (!exists && !summary.skippedMissingTables.includes(name)) {
      summary.skippedMissingTables.push(name);
    }
    return exists;
  };

  const clientFor = (_table, actor) => {
    if (adminHasLowerSocialAccess) return admin;
    return actor?.client || firstUserClient || admin;
  };

  if (checkTable('followers')) {
    const followPairs = [
      [priya, sophia],
      [ananya, sophia],
      [sarah, sophia],
      [arjun, sophia],
      [maya, sophia],
      [sophia, priya],
      [sophia, ananya],
      [sophia, sarah],
      [sophia, arjun],
      [sophia, noah],
      [priya, sarah],
      [ananya, priya],
      [sarah, ananya],
    ];
    for (const [follower, following] of followPairs) {
      if (!follower || !following) continue;
      const db = clientFor('followers', follower);
      const { data: existing } = await db
        .from('followers')
        .select('id')
        .eq('follower_id', follower.id)
        .eq('following_id', following.id)
        .maybeSingle();
      if (!existing) {
        const { error: insErr } = await db
          .from('followers')
          .insert({ follower_id: follower.id, following_id: following.id });
        if (!insErr) summary.followersSeeded++;
      }
    }
  }

  if (checkTable('follow_requests')) {
    const reqPairs = [
      [noah, sophia, 'pending'],
      [arjun, maya, 'pending'],
    ];
    for (const [requester, target, status] of reqPairs) {
      if (!requester || !target) continue;
      const db = clientFor('follow_requests', requester);
      const { data: existing } = await db
        .from('follow_requests')
        .select('id')
        .eq('requester_id', requester.id)
        .eq('target_id', target.id)
        .maybeSingle();
      if (!existing) {
        const { error: insErr } = await db
          .from('follow_requests')
          .insert({ requester_id: requester.id, target_id: target.id, status });
        if (!insErr) summary.followRequestsSeeded++;
      }
    }
  }

  const seededPosts = [];
  if (checkTable('posts')) {
    const postSpecs = [
      {
        author: sophia,
        caption: 'Crisp sunrise light over quiet alpine mountains 🏔️✨ #mountains #sunrise #nature #landscape',
        hashtags: ['mountains', 'sunrise', 'nature', 'landscape'],
        location: 'Cascade Ridge',
        imageFile: 'nature-mountains.jpg',
      },
      {
        author: priya,
        caption: 'Morning sunlight filtering through ancient forest trees 🌲✨ #forest #trees #nature #morningwalk',
        hashtags: ['forest', 'trees', 'nature', 'morningwalk'],
        location: 'Redwood Grove',
        imageFile: 'nature-trees.jpg',
      },
      {
        author: ananya,
        caption: 'Fresh spring wildflowers blooming along mountain trails 🌸🌿 #flowers #nature #botanical #wildflowers',
        hashtags: ['flowers', 'nature', 'botanical', 'wildflowers'],
        location: 'Lalbagh Botanical Garden',
        imageFile: 'nature-flowers.jpg',
      },
      {
        author: sarah,
        caption: 'Soft drifting clouds painting peaceful patterns across the sky ☁️🌤️ #clouds #sky #peaceful #landscape',
        hashtags: ['clouds', 'sky', 'peaceful', 'landscape'],
        location: 'Cloudline Overlook',
        imageFile: 'nature-clouds.jpg',
      },
      {
        author: arjun,
        caption: 'Turquoise waves meeting golden sunset skies at the beach 🌅🌊 #beach #sunset #ocean #nature',
        hashtags: ['beach', 'sunset', 'ocean', 'nature'],
        location: 'Pacific Coastline',
        imageFile: 'nature-beach.jpg',
      },
      {
        author: sophia,
        caption: 'Warm amber sunset reflections glowing over calm evening waters 🌇✨ #sunset #goldenhour #nature #horizon',
        hashtags: ['sunset', 'goldenhour', 'nature', 'horizon'],
        location: 'Sunset Cove',
        imageFile: 'nature-sunset.jpg',
      },
      {
        author: priya,
        caption: 'Deep green pine canopy & cool forest mist along the waterfall trail 🌲💧 #forest #waterfall #nature #hiking',
        hashtags: ['forest', 'waterfall', 'nature', 'hiking'],
        location: 'Emerald Falls Trail',
        imageFile: 'story-trees.jpg',
      },
      {
        author: ananya,
        caption: 'Dewdrops resting on bright botanical petals after light rain 🌸💧 #flowers #naturephotography #spring',
        hashtags: ['flowers', 'naturephotography', 'spring'],
        location: 'Botanical Meadow',
        imageFile: 'story-flowers.jpg',
      },
      {
        author: sarah,
        caption: 'Crystal coastal shoreline breeze where ocean waves meet golden sand 🌊🏖️ #beach #coast #travel #nature',
        hashtags: ['beach', 'coast', 'travel', 'nature'],
        location: 'Turquoise Bay',
        imageFile: 'story-beach.jpg',
      },
      {
        author: arjun,
        caption: 'Dusk clouds lit in violet & fiery orange above the ridge 🌅☁️ #sunset #clouds #sky #landscape',
        hashtags: ['sunset', 'clouds', 'sky', 'landscape'],
        location: 'Ridge Overlook',
        imageFile: 'story-sunset.jpg',
      },
    ];

    for (const spec of postSpecs) {
      if (!spec.author) continue;
      const authorDb = clientFor('posts', spec.author);
      const { data: existing } = await authorDb
        .from('posts')
        .select('*')
        .eq('user_id', spec.author.id)
        .eq('caption', spec.caption)
        .maybeSingle();

      if (existing) {
        if (checkTable('post_likes')) {
          for (const liker of [sophia, priya].filter(Boolean)) {
            const lDb = clientFor('post_likes', liker);
            const { data: exLike } = await lDb
              .from('post_likes')
              .select('id')
              .eq('post_id', existing.id)
              .eq('user_id', liker.id)
              .maybeSingle();
            if (!exLike) {
              await lDb.from('post_likes').insert({ post_id: existing.id, user_id: liker.id });
            }
          }
        }
        seededPosts.push(existing);
        continue;
      }

      const imgBuf = readImageBuffer(spec.imageFile) || Buffer.from([]);
      const imgUrl = await uploadDemoBuffer(admin, 'posts', `nature/${spec.imageFile}`, imgBuf, 'image/jpeg');

      const { data: inserted } = await authorDb
        .from('posts')
        .insert({
          user_id: spec.author.id,
          caption: spec.caption,
          media_urls: [{ url: imgUrl, type: 'image' }],
          hashtags: spec.hashtags,
          location: spec.location,
        })
        .select('*')
        .single();

      if (inserted) {
        seededPosts.push(inserted);
        summary.postsSeeded++;
        if (checkTable('post_likes')) {
          if (sophia) {
            await clientFor('post_likes', sophia)
              .from('post_likes')
              .upsert({ post_id: inserted.id, user_id: sophia.id }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
          }
          if (priya) {
            await clientFor('post_likes', priya)
              .from('post_likes')
              .upsert({ post_id: inserted.id, user_id: priya.id }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
          }
        }
        if (checkTable('comments') && sarah) {
          await clientFor('comments', sarah).from('comments').insert({
            post_id: inserted.id,
            user_id: sarah.id,
            content: 'Gorgeous shot! The natural light looks unreal ✨',
          });
        }
      }
    }
  }

  const seededReels = [];
  if (checkTable('reels')) {
    for (const rSpec of DEMO_REELS) {
      const author = usersByUsername.get(rSpec.username);
      if (!author) continue;
      const authorDb = clientFor('reels', author);
      const { data: existing } = await authorDb
        .from('reels')
        .select('*')
        .eq('user_id', author.id)
        .eq('caption', rSpec.caption)
        .maybeSingle();

      if (existing) {
        if (checkTable('reel_likes')) {
          for (const liker of [sophia, arjun].filter(Boolean)) {
            const lDb = clientFor('reel_likes', liker);
            const { data: exLike } = await lDb
              .from('reel_likes')
              .select('id')
              .eq('reel_id', existing.id)
              .eq('user_id', liker.id)
              .maybeSingle();
            if (!exLike) {
              await lDb.from('reel_likes').insert({ reel_id: existing.id, user_id: liker.id });
            }
          }
        }
        seededReels.push(existing);
        continue;
      }

      const videoPath = path.join(ASSETS_DIR, rSpec.file);
      const videoBuf = fs.existsSync(videoPath) ? fs.readFileSync(videoPath) : null;
      if (!videoBuf) continue;

      const thumbBuf = readImageBuffer(rSpec.thumbFile) || Buffer.from([]);
      const [videoUrl, thumbUrl] = await Promise.all([
        uploadDemoBuffer(admin, 'reels', `featured/${rSpec.file}`, videoBuf, 'video/webm'),
        uploadDemoBuffer(admin, 'reels', `featured/${rSpec.thumbFile}`, thumbBuf, 'image/jpeg'),
      ]);

      const { data: inserted } = await authorDb
        .from('reels')
        .insert({
          user_id: author.id,
          video_url: videoUrl,
          thumbnail_url: thumbUrl,
          caption: rSpec.caption,
          audio_title: rSpec.audio_title,
          hashtags: rSpec.hashtags,
          duration_seconds: 3,
          views_count: 140 + seededReels.length * 45,
        })
        .select('*')
        .single();

      if (inserted) {
        seededReels.push(inserted);
        summary.reelsSeeded++;
        if (checkTable('reel_likes')) {
          if (sophia) {
            await clientFor('reel_likes', sophia)
              .from('reel_likes')
              .upsert({ reel_id: inserted.id, user_id: sophia.id }, { onConflict: 'reel_id,user_id', ignoreDuplicates: true });
          }
          if (arjun) {
            await clientFor('reel_likes', arjun)
              .from('reel_likes')
              .upsert({ reel_id: inserted.id, user_id: arjun.id }, { onConflict: 'reel_id,user_id', ignoreDuplicates: true });
          }
        }
        if (checkTable('reel_comments') && priya) {
          await clientFor('reel_comments', priya).from('reel_comments').insert({
            reel_id: inserted.id,
            user_id: priya.id,
            content: 'Love this clip! Replaying it 🔥',
          });
        }
      }
    }
  }

  const seededStories = [];
  if (checkTable('stories')) {
    const storySpecs = [
      { author: priya, caption: 'Morning forest trail beneath tall pines 🌲', viewedByMain: false, imageFile: 'story-trees.jpg' },
      { author: ananya, caption: 'Blossoms blooming after the rain 🌸', viewedByMain: true, reaction: '🔥', imageFile: 'story-flowers.jpg' },
      { author: sarah, caption: 'Golden clouds over calm valleys ☁️', viewedByMain: false, imageFile: 'story-clouds.jpg' },
      { author: arjun, caption: 'Crystal shoreline breeze at the beach 🌊', viewedByMain: false, imageFile: 'story-beach.jpg' },
      { author: sophia, caption: 'Evening sunset skies fading to gold 🌅', viewedByMain: false, imageFile: 'story-sunset.jpg' },
    ];

    for (const s of storySpecs) {
      if (!s.author) continue;
      const authorDb = clientFor('stories', s.author);
      const { data: existing } = await authorDb
        .from('stories')
        .select('*')
        .eq('user_id', s.author.id)
        .eq('caption', s.caption)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (existing) {
        seededStories.push(existing);
        continue;
      }

      const imgBuf = readImageBuffer(s.imageFile) || Buffer.from([]);
      const mediaUrl = await uploadDemoBuffer(admin, 'stories', `nature/${s.imageFile}`, imgBuf, 'image/jpeg');

      const { data: inserted } = await authorDb
        .from('stories')
        .insert({
          user_id: s.author.id,
          media_url: mediaUrl,
          media_type: 'image',
          caption: s.caption,
          close_friends_only: false,
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        })
        .select('*')
        .single();

      if (inserted) {
        seededStories.push(inserted);
        summary.storiesSeeded++;
        if (checkTable('story_views')) {
          if (s.viewedByMain && sophia) {
            await clientFor('story_views', sophia).from('story_views').upsert(
              { story_id: inserted.id, viewer_id: sophia.id, reaction: s.reaction || null },
              { onConflict: 'story_id,viewer_id' }
            );
          }
          if (s.author.id === sophia?.id && priya) {
            await clientFor('story_views', priya).from('story_views').upsert(
              { story_id: inserted.id, viewer_id: priya.id, reaction: '❤️' },
              { onConflict: 'story_id,viewer_id' }
            );
          }
        }
      }
    }
  }

  const convPeers = [
    {
      peer: priya,
      msgs: [
        [false, 'Hey Sophia! Did you see the forest sunlight photos from this morning?'],
        [true, 'Yes! The lighting through the trees came out super crisp.'],
        [false, 'Thank you! Want to grab coffee after the sprint review?'],
        [true, 'Definitely — saved your post in my nature collection too.'],
        [false, 'Awesome, message me whenever you head out! ☕'],
      ],
    },
    {
      peer: ananya,
      msgs: [
        [false, 'Just pushed the backend API & WebRTC signaling updates.'],
        [true, 'Nice work! Latency feels instant right now.'],
        [false, 'Right? Let us test a quick voice call later tonight.'],
        [true, 'Sounds great — tap the call button whenever you are ready.'],
        [false, 'Will do! Caught some mountain trail views on my hike too 🏔️'],
      ],
    },
    {
      peer: sarah,
      msgs: [
        [true, 'Loved your cloudscape and beach sunset stories today!'],
        [false, 'Thank you! The golden hour colors stayed bright for twenty minutes.'],
        [true, 'Did you share that coastal clip to Reels as well?'],
        [false, 'Yes, just uploaded under #travel — check out the Reels tab!'],
        [true, 'Already liked and bookmarked it 🌅'],
      ],
    },
    {
      peer: arjun,
      msgs: [
        [false, 'Haha did you see my comedy reel about zero build errors? 😂'],
        [true, 'Too relatable 😂 happens every single time before a presentation!'],
        [false, 'Right?! Heading down to the beach for a quick sunset walk now.'],
        [true, 'Enjoy the ocean breeze — catch you later on the feed!'],
        [false, 'See you soon 🌊'],
      ],
    },
    {
      peer: maya,
      msgs: [
        [false, 'Shared new wildflower macro shots and UI layout frames!'],
        [true, 'They look super clean — love how the story rings match the dark palette.'],
        [false, 'Appreciate it! Did you test private account follow requests too?'],
        [true, 'Yep, everything updates counts and notifications right away.'],
        [false, 'Amazing! Catch up soon ✨'],
      ],
    },
  ];

  let firstConvId = null;
  if (sophia && checkTable('conversations') && checkTable('conversation_members') && checkTable('messages')) {
    const sophiaDb = clientFor('conversations', sophia);
    for (let i = 0; i < convPeers.length; i++) {
      const { peer, msgs } = convPeers[i];
      if (!peer) continue;
      const { data: myConvs } = await sophiaDb
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', sophia.id);

      const myConvIds = (myConvs || []).map((c) => c.conversation_id);
      let existingConvId = null;
      if (myConvIds.length > 0) {
        const { data: shared } = await sophiaDb
          .from('conversation_members')
          .select('conversation_id')
          .eq('user_id', peer.id)
          .in('conversation_id', myConvIds);
        const sharedIds = (shared || []).map((r) => r.conversation_id);
        if (sharedIds.length > 0) {
          const { data: directConv } = await sophiaDb
            .from('conversations')
            .select('id')
            .in('id', sharedIds)
            .eq('is_group', false)
            .maybeSingle();
          existingConvId = directConv?.id || null;
        }
      }

      if (existingConvId) {
        if (!firstConvId) firstConvId = existingConvId;
        continue;
      }

      const { data: conv } = await sophiaDb
        .from('conversations')
        .insert({
          is_group: false,
          name: '',
          created_by: sophia.id,
        })
        .select('*')
        .single();

      if (!conv) continue;
      if (!firstConvId) firstConvId = conv.id;
      summary.conversationsSeeded++;

      const readTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      await sophiaDb.from('conversation_members').insert([
        { conversation_id: conv.id, user_id: sophia.id, role: 'admin', last_read_at: readTime },
        { conversation_id: conv.id, user_id: peer.id, role: 'member', last_read_at: new Date().toISOString() },
      ]);

      for (let idx = 0; idx < msgs.length; idx++) {
        const [fromMain, content] = msgs[idx];
        const sender = fromMain ? sophia : peer;
        const senderDb = clientFor('messages', sender);
        const { error: msgErr } = await senderDb.from('messages').insert({
          conversation_id: conv.id,
          sender_id: sender.id,
          message_type: 'text',
          content,
          delivered_to: [sophia.id, peer.id],
          seen_by: fromMain ? [sophia.id, peer.id] : [peer.id],
          created_at: new Date(Date.now() - (50 - idx * 8 - i * 2) * 60 * 1000).toISOString(),
        });
        if (!msgErr) summary.messagesSeeded++;
      }
    }
  }

  let incomingCallId = null;
  if (sophia && ananya && priya && checkTable('calls') && checkTable('call_participants')) {
    const ananyaDb = clientFor('calls', ananya);
    const { data: existingCalls, error: callsProbeErr } = await ananyaDb
      .from('calls')
      .select('id, status')
      .eq('caller_id', ananya.id)
      .limit(2);
    if (!callsProbeErr && (!existingCalls || existingCalls.length === 0)) {
      const { data: ringingCall } = await ananyaDb
        .from('calls')
        .insert({
          conversation_id: firstConvId,
          caller_id: ananya.id,
          call_type: 'video',
          status: 'ringing',
        })
        .select('*')
        .single();

      if (ringingCall) {
        incomingCallId = ringingCall.id;
        await ananyaDb.from('call_participants').insert([
          { call_id: ringingCall.id, user_id: ananya.id, status: 'joined' },
          { call_id: ringingCall.id, user_id: sophia.id, status: 'invited' },
        ]);
        summary.callsSeeded++;
      }

      const priyaDb = clientFor('calls', priya);
      const { data: missedCall } = await priyaDb
        .from('calls')
        .insert({
          conversation_id: firstConvId,
          caller_id: priya.id,
          call_type: 'audio',
          status: 'missed',
          ended_at: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
        })
        .select('*')
        .single();

      if (missedCall) {
        await priyaDb.from('call_participants').insert([
          { call_id: missedCall.id, user_id: priya.id, status: 'joined' },
          { call_id: missedCall.id, user_id: sophia.id, status: 'invited' },
        ]);
        summary.callsSeeded++;
      }
    }
  }

  if (sophia && checkTable('notifications')) {
    const sophiaDb = clientFor('notifications', sophia);
    const { count: existingNotifCount } = await sophiaDb
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('recipient_id', sophia.id);

    if (!existingNotifCount || existingNotifCount === 0) {
      const notifRows = [
        [sarah, 'follow', 'profile', sarah?.id, 'started following you'],
        [noah, 'follow_request', 'profile', noah?.id, 'sent you a follow request'],
        [priya, 'like', 'post', seededPosts[0]?.id || null, 'liked your mountain sunrise photo'],
        [ananya, 'comment', 'post', seededPosts[0]?.id || null, 'commented: "Gorgeous alpine light!"'],
        [priya, 'story_reaction', 'story', seededStories[4]?.id || null, 'reacted ❤️ to your sunset story'],
        [arjun, 'message', 'conversation', firstConvId, 'sent you a new message'],
        [ananya, 'call', 'call', incomingCallId, 'Incoming video call from @ananya.rao'],
      ];
      for (const [actor, type, entity_type, entity_id, message] of notifRows) {
        if (!actor) continue;
        const actorDb = clientFor('notifications', actor);
        const { error: notifErr } = await actorDb.from('notifications').insert({
          recipient_id: sophia.id,
          actor_id: actor.id,
          type,
          entity_type,
          entity_id,
          message,
        });
        if (!notifErr) summary.notificationsSeeded++;
      }
    }
  }

  if (sophia) {
    const sophiaDb = clientFor('saved_collections', sophia);
    const collectionTable = await resolveSavedCollectionTable(sophiaDb);
    if (checkTable(collectionTable) && checkTable('saved_posts')) {
      let { data: col } = await sophiaDb
        .from(collectionTable)
        .select('*')
        .eq('user_id', sophia.id)
        .eq('name', 'Nature Favorites')
        .maybeSingle();

      if (!col) {
        const colRes = await sophiaDb
          .from(collectionTable)
          .insert({ user_id: sophia.id, name: 'Nature Favorites', is_private: true })
          .select('*')
          .single();
        col = colRes.data;
        if (col) summary.savedCollectionsSeeded++;
      }

      if (col && seededPosts[1]) {
        const { data: existingSavedPost } = await sophiaDb
          .from('saved_posts')
          .select('id')
          .eq('user_id', sophia.id)
          .eq('post_id', seededPosts[1].id)
          .maybeSingle();
        if (!existingSavedPost) {
          const { error: spErr } = await sophiaDb.from('saved_posts').insert({
            user_id: sophia.id,
            post_id: seededPosts[1].id,
            collection_id: col.id,
          });
          if (!spErr) summary.savedPostsSeeded++;
        }
      }

      if (col && seededReels[0]) {
        const { data: existingSavedReel } = await sophiaDb
          .from('saved_posts')
          .select('id')
          .eq('user_id', sophia.id)
          .eq('reel_id', seededReels[0].id)
          .maybeSingle();
        if (!existingSavedReel) {
          const { error: srErr } = await sophiaDb.from('saved_posts').insert({
            user_id: sophia.id,
            reel_id: seededReels[0].id,
            collection_id: col.id,
          });
          if (!srErr) summary.savedPostsSeeded++;
        }
      }
    }
  }

  return summary;
}
