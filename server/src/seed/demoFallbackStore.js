import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAdminClient } from '../config/supabase.js';
import { getProfilesMeta, normalizeProfileRow } from '../utils/profilesRepo.js';
import { DEMO_ACCOUNTS } from './demoSeeder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_FILE = path.join(DATA_DIR, 'demo-store.json');

let memoryStore = null;

function uuid() {
  return crypto.randomUUID();
}

function nowOffset(minutesAgo = 0) {
  return new Date(Date.now() - minutesAgo * 60 * 1000).toISOString();
}

function futureOffset(hoursAhead = 24) {
  return new Date(Date.now() + hoursAhead * 60 * 60 * 1000).toISOString();
}

function createEmptyStore() {
  return {
    version: 2,
    profilesById: {},
    seedMarkerByUser: {},
    followers: [],
    follow_requests: [],
    close_friends: [],
    blocked_users: [],
    posts: [],
    post_likes: [],
    comments: [],
    comment_replies: [],
    stories: [],
    story_views: [],
    reels: [],
    reel_likes: [],
    reel_comments: [],
    saved_collections: [],
    saved_posts: [],
    conversations: [],
    conversation_members: [],
    messages: [],
    message_reactions: [],
    notifications: [],
    calls: [],
    call_participants: [],
    user_settings: [],
    reports: [],
  };
}

function saveStore(store) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, STORE_FILE);
  } catch {
    // Non-fatal in read-only environments
  }
}

export function getDemoStore() {
  if (memoryStore) return memoryStore;
  if (fs.existsSync(STORE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      // Automatically upgrade v1 (old placeholder images/labels) cleanly to v2 real nature photos & names
      if (parsed && parsed.version === 2) {
        memoryStore = { ...createEmptyStore(), ...parsed };
        return memoryStore;
      }
    } catch {
      // Fall back to fresh store
    }
  }
  memoryStore = createEmptyStore();
  return memoryStore;
}

export function persistDemoStore() {
  const store = getDemoStore();
  saveStore(store);
}

/**
 * Resolves sample and registered profiles from Supabase `Profiles`/`profiles` so Auth UIDs
 * stay in sync with clean aesthetic profile photos under /demo-media/avatars.
 */
export async function syncDemoProfilesIntoStore() {
  const store = getDemoStore();
  const usernames = DEMO_ACCOUNTS.map((d) => d.username);

  const admin = getAdminClient();
  if (admin) {
    try {
      const meta = await getProfilesMeta(admin);
      const [{ data: uData }, { data }] = await Promise.all([
        admin.auth.admin.listUsers({ perPage: 200 }),
        admin.from(meta.tableName).select('*').in('username', usernames),
      ]);
      const validAuthIds = new Set((uData?.users || []).map((u) => u.id));
      for (const row of data || []) {
        if (validAuthIds.size > 0 && !validAuthIds.has(row.id)) continue;
        const norm = normalizeProfileRow(row);
        const spec = DEMO_ACCOUNTS.find((a) => a.username === norm.username);
        const existing = store.profilesById[norm.id];
        store.profilesById[norm.id] = {
          ...norm,
          interests: norm.interests?.length ? norm.interests : spec?.interests || [],
          is_private: existing?.is_private ?? (spec ? spec.is_private : norm.is_private),
          website: existing?.website ?? norm.website,
          cover_url: existing?.cover_url ?? norm.cover_url,
          is_verified: norm.username === 'sophia.chen' || norm.username === 'sarah.jenkins',
          is_online: norm.username !== 'noah.brooks',
          avatar_url: norm.avatar_url || (spec ? `/demo-media/avatars/${spec.avatarFile}` : ''),
        };
      }
      // Prune orphaned sample IDs that are no longer in auth.users
      if (validAuthIds.size > 0) {
        for (const [id, prof] of Object.entries(store.profilesById)) {
          if (usernames.includes(prof.username) && !validAuthIds.has(id)) {
            delete store.profilesById[id];
          }
        }
      }
    } catch {
      // Continue with fallback entries below
    }
  }

  for (let i = 0; i < DEMO_ACCOUNTS.length; i++) {
    const spec = DEMO_ACCOUNTS[i];
    const existing = Object.values(store.profilesById).find((p) => p.username === spec.username);
    if (!existing) {
      const fallbackId = `00000000-0000-4000-8000-00000000001${i + 1}`;
      store.profilesById[fallbackId] = {
        id: fallbackId,
        username: spec.username,
        full_name: spec.full_name,
        email: spec.email,
        bio: spec.bio,
        avatar_url: `/demo-media/avatars/${spec.avatarFile}`,
        cover_url: '',
        website: '',
        interests: spec.interests,
        is_private: spec.is_private,
        is_verified: spec.username === 'sophia.chen' || spec.username === 'sarah.jenkins',
        is_suspended: false,
        onboarding_completed: true,
        is_online: spec.username !== 'noah.brooks',
        last_seen_at: new Date().toISOString(),
        created_at: nowOffset(1440),
      };
    }
  }

  saveStore(store);
  return store;
}

export function getStoreProfile(userId, fallbackUser = null) {
  const store = getDemoStore();
  if (store.profilesById[userId]) return store.profilesById[userId];
  if (fallbackUser) {
    const meta = fallbackUser.user_metadata || {};
    const uname = String(meta.username || fallbackUser.email?.split('@')[0] || `user_${userId.slice(0, 6)}`)
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '')
      .slice(0, 30);
    const created = {
      id: userId,
      username: uname || `user_${userId.slice(0, 6)}`,
      full_name: meta.full_name || uname || 'ConnectHub Member',
      email: fallbackUser.email || '',
      bio: meta.bio || 'ConnectHub member',
      avatar_url: meta.avatar_url || '/demo-media/avatars/avatar-sophia.jpg',
      cover_url: '',
      website: '',
      interests: ['Photography', 'Nature', 'Travel'],
      is_private: false,
      is_verified: false,
      is_suspended: false,
      onboarding_completed: true,
      is_online: true,
      last_seen_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    store.profilesById[userId] = created;
    saveStore(store);
    return created;
  }
  return null;
}

export function findDemoProfileByUsername(username) {
  const store = getDemoStore();
  const target = String(username || '').trim().toLowerCase();
  return Object.values(store.profilesById).find((p) => String(p.username || '').toLowerCase() === target) || null;
}

function getSamplePeers() {
  const store = getDemoStore();
  const byUname = new Map();
  for (const p of Object.values(store.profilesById)) {
    byUname.set(p.username, p);
  }
  return {
    sophia: byUname.get('sophia.chen'),
    priya: byUname.get('priya.nair'),
    ananya: byUname.get('ananya.rao'),
    sarah: byUname.get('sarah.jenkins'),
    arjun: byUname.get('arjun.mehta'),
    maya: byUname.get('maya.lin'),
    noah: byUname.get('noah.brooks'),
  };
}

function seedGlobalContentOnce(store) {
  const peers = getSamplePeers();
  if (!peers.priya || !peers.ananya || !peers.sarah || !peers.arjun || !peers.maya || !peers.sophia) return;

  if (store.posts.length === 0) {
    const postSpecs = [
      {
        id: uuid(),
        author: peers.priya,
        caption: 'Morning sunlight filtering through tall forest trees 🌲✨ #nature #trees #morningwalk',
        img: '/demo-media/posts/nature-trees.jpg',
        hashtags: ['nature', 'trees', 'morningwalk'],
        location: 'Redwood Grove',
        likes: [peers.ananya.id, peers.sarah.id],
        minsAgo: 320,
      },
      {
        id: uuid(),
        author: peers.ananya,
        caption: 'Fresh spring wildflowers blooming in golden morning light 🌸🌿 #flowers #nature #spring',
        img: '/demo-media/posts/nature-flowers.jpg',
        hashtags: ['flowers', 'nature', 'spring'],
        location: 'Lalbagh Gardens',
        likes: [peers.priya.id, peers.arjun.id, peers.sarah.id],
        minsAgo: 250,
      },
      {
        id: uuid(),
        author: peers.sarah,
        caption: 'Soft drifting clouds painting quiet skies above the valley ☁️🌤️ #clouds #sky #peaceful',
        img: '/demo-media/posts/nature-clouds.jpg',
        hashtags: ['clouds', 'sky', 'peaceful'],
        location: 'Skyline Overlook',
        likes: [peers.priya.id, peers.maya.id],
        minsAgo: 185,
      },
      {
        id: uuid(),
        author: peers.sophia,
        caption: 'Crisp mountain air at sunrise above the alpine peaks 🏔️✨ #mountains #hiking #naturephotography',
        img: '/demo-media/posts/nature-mountains.jpg',
        hashtags: ['mountains', 'hiking', 'naturephotography'],
        location: 'Cascade Ridge',
        likes: [peers.priya.id, peers.ananya.id],
        minsAgo: 130,
      },
      {
        id: uuid(),
        author: peers.arjun,
        caption: 'Turquoise ocean waves & calm sandy beaches under afternoon light 🌊🏖️ #beach #ocean #travel',
        img: '/demo-media/posts/nature-beach.jpg',
        hashtags: ['beach', 'ocean', 'travel'],
        location: 'Clearwater Cove',
        likes: [peers.ananya.id, peers.sarah.id, peers.maya.id],
        minsAgo: 80,
      },
      {
        id: uuid(),
        author: peers.sarah,
        caption: 'Warm golden sunset over calm horizon waters 🌅✨ #sunset #evening #nature',
        img: '/demo-media/posts/nature-sunset.jpg',
        hashtags: ['sunset', 'evening', 'nature'],
        location: 'Pacific Horizon',
        likes: [peers.priya.id, peers.maya.id, peers.arjun.id],
        minsAgo: 45,
      },
    ];

    for (const p of postSpecs) {
      store.posts.push({
        id: p.id,
        user_id: p.author.id,
        caption: p.caption,
        media_urls: [{ url: p.img, type: 'image' }],
        hashtags: p.hashtags,
        location: p.location,
        likes_count: p.likes.length,
        comments_count: 2,
        shares_count: 3,
        views_count: 145,
        comments_disabled: false,
        is_archived: false,
        created_at: nowOffset(p.minsAgo),
      });
      for (const uid of p.likes) {
        store.post_likes.push({ id: uuid(), post_id: p.id, user_id: uid, created_at: nowOffset(p.minsAgo - 5) });
      }
      store.comments.push(
        {
          id: uuid(),
          post_id: p.id,
          user_id: peers.sarah.id,
          content: 'Love this view! Saved to my favorites.',
          created_at: nowOffset(p.minsAgo - 8),
        },
        {
          id: uuid(),
          post_id: p.id,
          user_id: peers.ananya.id,
          content: 'Incredible natural colors 🔥',
          created_at: nowOffset(p.minsAgo - 4),
        }
      );
    }
  }

  if (store.reels.length === 0) {
    const reelSpecs = [
      {
        author: peers.arjun,
        video_url: '/demo-media/reels/coding-motivation.webm',
        thumbnail_url: '/demo-media/thumbs/comedy-thumb.png',
        caption: 'Comedy & Entertainment: POV your code compiles with zero errors on the first try 😂💻 #comedy #entertainment #developerlife #funny',
        audio_title: 'Funny Glitch Beat • Trending Audio',
        hashtags: ['comedy', 'entertainment', 'developerlife', 'funny'],
        views: 4280,
        likes: [peers.priya.id, peers.ananya.id, peers.sarah.id],
      },
      {
        author: peers.ananya,
        video_url: '/demo-media/reels/java-programming.webm',
        thumbnail_url: '/demo-media/thumbs/tech-thumb.png',
        caption: 'Technology & Coding: Real-time WebSocket signaling & clean backend architecture 🚀 #technology #coding #java #tech',
        audio_title: 'Lo-Fi Code Sprint Mix',
        hashtags: ['technology', 'coding', 'java', 'tech'],
        views: 3190,
        likes: [peers.priya.id, peers.sophia.id],
      },
      {
        author: peers.priya,
        video_url: '/demo-media/reels/python-tips.webm',
        thumbnail_url: '/demo-media/thumbs/lifestyle-thumb.png',
        caption: 'Lifestyle: Morning coffee, fresh blooms & balanced focus routine ✨☕ #lifestyle #morningroutine #wellness #productivity',
        audio_title: 'Calm Espresso Jazz',
        hashtags: ['lifestyle', 'morningroutine', 'wellness', 'productivity'],
        views: 2740,
        likes: [peers.sarah.id, peers.arjun.id],
      },
      {
        author: peers.sarah,
        video_url: '/demo-media/reels/ai-technology.webm',
        thumbnail_url: '/demo-media/thumbs/travel-thumb.png',
        caption: 'Travel: Golden coast waves & sunset horizon views by the beach 🌅🌊 #travel #wanderlust #beach #explore',
        audio_title: 'Golden Horizon Synth',
        hashtags: ['travel', 'wanderlust', 'beach', 'explore'],
        views: 5120,
        likes: [peers.priya.id, peers.ananya.id, peers.maya.id],
      },
      {
        author: peers.maya,
        video_url: '/demo-media/reels/study-motivation.webm',
        thumbnail_url: '/demo-media/thumbs/creative-thumb.png',
        caption: 'Creative & Trending: Sunset color palettes & smooth UI micro-interactions 🎨⚡ #creative #trending #sunset #design',
        audio_title: 'Neon Pulse Remix',
        hashtags: ['creative', 'trending', 'sunset', 'design'],
        views: 6410,
        likes: [peers.sophia.id, peers.sarah.id, peers.arjun.id],
      },
    ];

    for (let i = 0; i < reelSpecs.length; i++) {
      const r = reelSpecs[i];
      const reelId = uuid();
      store.reels.push({
        id: reelId,
        user_id: r.author.id,
        video_url: r.video_url,
        thumbnail_url: r.thumbnail_url,
        caption: r.caption,
        audio_title: r.audio_title,
        hashtags: r.hashtags,
        duration_seconds: 3,
        views_count: r.views,
        likes_count: r.likes.length,
        comments_count: 1,
        shares_count: 12 + i * 4,
        created_at: nowOffset(180 - i * 25),
      });
      for (const uid of r.likes) {
        store.reel_likes.push({ id: uuid(), reel_id: reelId, user_id: uid, created_at: nowOffset(120) });
      }
      store.reel_comments.push({
        id: uuid(),
        reel_id: reelId,
        user_id: peers.priya.id,
        content: 'Awesome reel! Replaying this 🔥',
        created_at: nowOffset(90 - i * 10),
      });
    }
  }

  const nowIso = new Date().toISOString();
  const hasActiveStories = store.stories.some((s) => s.expires_at > nowIso);
  if (!hasActiveStories) {
    // Prune expired sample stories before refreshing active 24h nature stories
    store.stories = store.stories.filter((s) => s.expires_at > nowIso);
    const storySpecs = [
      { author: peers.priya, img: '/demo-media/stories/story-trees.jpg', caption: 'Morning trail walk beneath tall evergreens 🌲✨', minsAgo: 45 },
      { author: peers.ananya, img: '/demo-media/stories/story-flowers.jpg', caption: 'Wildflower meadow after morning rain 🌸', minsAgo: 40 },
      { author: peers.sarah, img: '/demo-media/stories/story-clouds.jpg', caption: 'Golden clouds rolling across calm skies ☁️', minsAgo: 30 },
      { author: peers.arjun, img: '/demo-media/stories/story-beach.jpg', caption: 'Turquoise breeze down at the beach 🌊', minsAgo: 20 },
      { author: peers.sophia, img: '/demo-media/stories/story-sunset.jpg', caption: 'Watching twilight fade into sunset skies 🌅', minsAgo: 10 },
    ];
    for (const s of storySpecs) {
      const sid = uuid();
      store.stories.push({
        id: sid,
        user_id: s.author.id,
        media_url: s.img,
        media_type: 'image',
        caption: s.caption,
        close_friends_only: false,
        views_count: 3,
        expires_at: futureOffset(24),
        created_at: nowOffset(s.minsAgo),
      });
      store.story_views.push({
        id: uuid(),
        story_id: sid,
        viewer_id: peers.sarah.id,
        reaction: '🔥',
        viewed_at: nowOffset(s.minsAgo - 2),
      });
    }
  }
}

/**
 * Ensures the given authenticated user has sample social interactions initialized
 * cleanly without duplicates or any "Demo" labels.
 */
export async function ensureDemoGraphForUser(userId, authUser = null) {
  const store = await syncDemoProfilesIntoStore();
  getStoreProfile(userId, authUser);
  seedGlobalContentOnce(store);

  if (store.seedMarkerByUser[userId]) {
    return store;
  }

  const peers = getSamplePeers();
  const orderedPeers = [peers.priya, peers.ananya, peers.sarah, peers.arjun, peers.maya, peers.noah].filter(
    (p) => p && p.id !== userId
  );

  if (peers.sophia && peers.sophia.id !== userId) {
    orderedPeers.push(peers.sophia);
  }

  const followerPeers = orderedPeers.slice(0, 5);
  for (const fp of followerPeers) {
    const exists = store.followers.some((f) => f.follower_id === fp.id && f.following_id === userId);
    if (!exists) {
      store.followers.push({ id: uuid(), follower_id: fp.id, following_id: userId, created_at: nowOffset(400) });
    }
  }

  const followingPeers = orderedPeers.slice(0, 6);
  for (const tg of followingPeers) {
    const exists = store.followers.some((f) => f.follower_id === userId && f.following_id === tg.id);
    if (!exists) {
      store.followers.push({ id: uuid(), follower_id: userId, following_id: tg.id, created_at: nowOffset(350) });
    }
  }

  const reqCandidates = [peers.noah, peers.maya].filter((p) => p && p.id !== userId);
  for (const rq of reqCandidates) {
    const exists = store.follow_requests.some((r) => r.requester_id === rq.id && r.target_id === userId);
    if (!exists) {
      store.follow_requests.push({
        id: uuid(),
        requester_id: rq.id,
        target_id: userId,
        status: 'pending',
        created_at: nowOffset(35),
      });
    }
  }

  const ananyaStory = store.stories.find((s) => s.user_id === peers.ananya?.id);
  if (ananyaStory && !store.story_views.some((v) => v.story_id === ananyaStory.id && v.viewer_id === userId)) {
    store.story_views.push({
      id: uuid(),
      story_id: ananyaStory.id,
      viewer_id: userId,
      reaction: '🔥',
      viewed_at: nowOffset(15),
    });
  }

  const chatScripts = [
    {
      peer: orderedPeers[0],
      unread: true,
      msgs: [
        [false, 'Hey! Did you check the morning forest light photos I just posted?'],
        [true, 'Yes! The trees and sunlight looked super clear.'],
        [false, 'Thank you! Are we still doing our afternoon coding sprint?'],
        [true, 'Definitely — saved the location note in my collection too.'],
        [false, 'Awesome, ping me when you hop online! ☕'],
      ],
    },
    {
      peer: orderedPeers[1],
      unread: true,
      msgs: [
        [false, 'Just pushed the real-time chat and Express API updates.'],
        [true, 'Nice work! Everything feels snappy right now.'],
        [false, 'Yep, WebRTC signaling is connected cleanly over localhost:5000.'],
        [true, 'Great! Let us test a quick audio call right before our presentation.'],
        [false, 'Ready anytime — hit the call button in chat when you want to test! 📞'],
      ],
    },
    {
      peer: orderedPeers[2],
      unread: false,
      msgs: [
        [true, 'Loved your cloudscape & beach sunset story from this weekend!'],
        [false, 'Thank you! The waves at sunset were unforgettable.'],
        [true, 'Did you share that coastal clip in vertical Reels format too?'],
        [false, 'Yes! Posted it under #travel — check out the Reels tab.'],
        [true, 'Already liked and bookmarked it!'],
      ],
    },
    {
      peer: orderedPeers[3],
      unread: false,
      msgs: [
        [false, 'Haha did you see my comedy reel about zero compile errors? 😂'],
        [true, 'Too relatable 😂 happens right before every live presentation!'],
        [false, 'Heading down to the beach for a quick sunset walk now.'],
        [true, 'Enjoy the ocean breeze — catch you on the feed!'],
        [false, 'See you soon! 🌊'],
      ],
    },
    {
      peer: orderedPeers[4],
      unread: false,
      msgs: [
        [false, 'Shared new botanical flower photos and updated UI frames!'],
        [true, 'Story circles and profile cards look crisp on mobile too!'],
        [false, 'Glad you liked it! Feel free to test private account follow requests.'],
        [true, 'Testing follow requests and Accept/Reject flow next.'],
        [false, 'Awesome — talk soon! ✨'],
      ],
    },
  ];

  let firstConvId = null;
  for (let cIdx = 0; cIdx < chatScripts.length; cIdx++) {
    const script = chatScripts[cIdx];
    if (!script.peer) continue;

    const myConvIds = store.conversation_members.filter((m) => m.user_id === userId).map((m) => m.conversation_id);
    const existingShared = store.conversation_members.find(
      (m) => m.user_id === script.peer.id && myConvIds.includes(m.conversation_id)
    );
    if (existingShared) {
      if (!firstConvId) firstConvId = existingShared.conversation_id;
      continue;
    }

    const convId = uuid();
    if (!firstConvId) firstConvId = convId;

    const lastText = script.msgs[script.msgs.length - 1][1];
    const lastTime = nowOffset(5 + cIdx * 12);

    store.conversations.push({
      id: convId,
      is_group: false,
      name: '',
      avatar_url: '',
      created_by: userId,
      last_message_preview: lastText.slice(0, 120),
      last_message_at: lastTime,
      created_at: nowOffset(120 + cIdx * 15),
    });

    const userReadAt = script.unread ? nowOffset(60 + cIdx * 12) : nowOffset(1);
    store.conversation_members.push(
      { id: uuid(), conversation_id: convId, user_id: userId, role: 'admin', last_read_at: userReadAt },
      { id: uuid(), conversation_id: convId, user_id: script.peer.id, role: 'member', last_read_at: nowOffset(1) }
    );

    script.msgs.forEach(([fromUser, content], mIdx) => {
      const senderId = fromUser ? userId : script.peer.id;
      const minsAgo = 45 + cIdx * 12 - mIdx * 8;
      store.messages.push({
        id: uuid(),
        conversation_id: convId,
        sender_id: senderId,
        message_type: 'text',
        content,
        media_url: '',
        media_duration_seconds: 0,
        reply_to_id: null,
        delivered_to: [userId, script.peer.id],
        seen_by: script.unread && !fromUser && mIdx >= 3 ? [senderId] : [userId, script.peer.id],
        is_deleted: false,
        created_at: nowOffset(minsAgo),
      });
    });
  }

  const samplePostId = store.posts[0]?.id || null;
  const sampleStoryId = store.stories.find((s) => s.user_id === userId)?.id || store.stories[0]?.id || null;

  const incomingCallId = uuid();
  store.calls.push(
    {
      id: incomingCallId,
      conversation_id: firstConvId,
      caller_id: peers.ananya?.id || orderedPeers[1]?.id,
      call_type: 'video',
      status: 'ringing',
      started_at: nowOffset(6),
      duration_seconds: 0,
      created_at: nowOffset(6),
    },
    {
      id: uuid(),
      conversation_id: firstConvId,
      caller_id: peers.priya?.id || orderedPeers[0]?.id,
      call_type: 'audio',
      status: 'missed',
      started_at: nowOffset(75),
      ended_at: nowOffset(74),
      duration_seconds: 0,
      created_at: nowOffset(75),
    }
  );
  store.call_participants.push(
    { call_id: incomingCallId, user_id: peers.ananya?.id || orderedPeers[1]?.id, status: 'joined' },
    { call_id: incomingCallId, user_id: userId, status: 'invited' }
  );

  const notifSpecs = [
    { actor: peers.sarah, type: 'follow', entity_type: 'profile', entity_id: peers.sarah?.id, msg: 'started following you', minsAgo: 42, read: false },
    { actor: peers.noah, type: 'follow_request', entity_type: 'follow_request', entity_id: reqCandidates[0]?.id, msg: 'sent you a follow request', minsAgo: 35, read: false },
    ...(reqCandidates[1]
      ? [{ actor: reqCandidates[1], type: 'follow_request', entity_type: 'follow_request', entity_id: reqCandidates[1].id, msg: 'sent you a follow request', minsAgo: 30, read: false }]
      : []),
    { actor: peers.priya, type: 'follow_accept', entity_type: 'profile', entity_id: peers.priya?.id, msg: 'accepted your follow request', minsAgo: 26, read: true },
    { actor: peers.priya, type: 'like', entity_type: 'post', entity_id: samplePostId, msg: 'liked your post', minsAgo: 20, read: false },
    { actor: peers.ananya, type: 'comment', entity_type: 'post', entity_id: samplePostId, msg: 'commented: "Incredible natural colors 🔥"', minsAgo: 15, read: false },
    { actor: peers.priya, type: 'story_reaction', entity_type: 'story', entity_id: sampleStoryId, msg: 'reacted ❤️ to your story', minsAgo: 12, read: true },
    { actor: peers.arjun, type: 'message', entity_type: 'conversation', entity_id: firstConvId, msg: 'sent you a new message', minsAgo: 8, read: false },
    {
      actor: peers.ananya,
      type: 'call',
      entity_type: 'call',
      entity_id: incomingCallId,
      msg: `Incoming video call from @${peers.ananya?.username || 'ananya.rao'}`,
      minsAgo: 6,
      read: false,
    },
  ];

  for (const n of notifSpecs) {
    if (!n.actor) continue;
    store.notifications.push({
      id: uuid(),
      recipient_id: userId,
      actor_id: n.actor.id,
      type: n.type,
      entity_type: n.entity_type,
      entity_id: n.entity_id,
      message: n.msg,
      is_read: n.read,
      created_at: nowOffset(n.minsAgo),
    });
  }

  const colId = uuid();
  store.saved_collections.push({
    id: colId,
    user_id: userId,
    name: 'Nature Favorites',
    cover_url: '',
    is_private: true,
    created_at: nowOffset(50),
  });
  if (store.posts[0]) {
    store.saved_posts.push({ id: uuid(), user_id: userId, post_id: store.posts[0].id, reel_id: null, collection_id: colId, created_at: nowOffset(45) });
  }
  if (store.reels[0]) {
    store.saved_posts.push({ id: uuid(), user_id: userId, post_id: null, reel_id: store.reels[0].id, collection_id: colId, created_at: nowOffset(40) });
  }

  store.seedMarkerByUser[userId] = true;
  saveStore(store);
  return store;
}
