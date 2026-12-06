import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { removeMediaObject, storeMediaObject, streamMediaObject } from './serverStorage';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 15 * 60 * 1000; // 15-minute access token
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30-day persistent refresh session
const REFRESH_COOKIE_NAME = 'chatx_refresh';
const AUTHORIZED_FOUNDER_EMAIL = (process.env.FOUNDER_EMAIL || 'mittalkumar466@gmail.com').trim().toLowerCase();
const CHATX_UPI_ID = (process.env.CHATX_UPI_ID || 'abhishek1262@fam').trim();
const CHATX_UPI_RECEIVER = (process.env.CHATX_UPI_RECEIVER || 'CHATX Owner').trim();

const FIREBASE_CONFIG_PATH = path.resolve(process.cwd(), 'firebase-applet-config.json');
let FIREBASE_PROJECT_ID = '';
try {
  if (fs.existsSync(FIREBASE_CONFIG_PATH)) {
    const rawFb = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8')) as { projectId?: string };
    if (typeof rawFb?.projectId === 'string' && rawFb.projectId !== 'remixed-project-id') {
      FIREBASE_PROJECT_ID = rawFb.projectId.trim();
    }
  }
} catch {
  FIREBASE_PROJECT_ID = '';
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const AVATARS_DIR = path.resolve(DATA_DIR, 'avatars');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(AVATARS_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'chatx.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    chatx_id TEXT UNIQUE NOT NULL,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    recovery_hash TEXT NOT NULL,
    avatar_url TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    show_online_status INTEGER NOT NULL DEFAULT 1,
    friend_request_policy TEXT NOT NULL DEFAULT 'everyone',
    public_key_jwk TEXT,
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS friend_requests (
    id TEXT PRIMARY KEY,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(sender_id, receiver_id)
  );

  CREATE TABLE IF NOT EXISTS friendships (
    id TEXT PRIMARY KEY,
    user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(user_a, user_b)
  );

  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY(blocker_id, blocked_id)
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    disappearing_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_a, user_b)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'text',
    content TEXT NOT NULL DEFAULT '',
    media_url TEXT,
    media_name TEXT,
    media_mime TEXT,
    media_size INTEGER,
    reply_to_id TEXT,
    forwarded_from TEXT,
    is_encrypted INTEGER NOT NULL DEFAULT 0,
    iv TEXT,
    ciphertext TEXT,
    expires_at TEXT,
    read_at TEXT,
    deleted_for_all INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS message_hidden (
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY(message_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    prev_token_hash TEXT,
    prev_grace_until TEXT,
    remember_me INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    status TEXT NOT NULL,
    auto_renew INTEGER NOT NULL DEFAULT 1,
    current_period_start TEXT NOT NULL,
    current_period_end TEXT NOT NULL,
    cancelled_at TEXT,
    last_payment_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    amount_paise INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    gateway_provider TEXT NOT NULL DEFAULT 'razorpay',
    gateway_order_id TEXT UNIQUE NOT NULL,
    gateway_payment_id TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending',
    verified_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS founder_grants (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    granted_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    granted_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    file_id TEXT UNIQUE NOT NULL,
    uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    quality TEXT NOT NULL DEFAULT 'standard',
    width INTEGER,
    height INTEGER,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS verification_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    review_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    details TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at TEXT NOT NULL,
    resend_available_at TEXT NOT NULL,
    consumed_at TEXT,
    invalidated_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS otp_rate_events (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_reset_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    contact_hash TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at TEXT NOT NULL,
    resend_available_at TEXT NOT NULL,
    consumed_at TEXT,
    invalidated_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    otp_id TEXT REFERENCES password_reset_otps(id) ON DELETE SET NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    invalidated_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversation_pins (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    pinned_at TEXT NOT NULL,
    PRIMARY KEY (user_id, conversation_id)
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'update',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS announcement_reads (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    read_at TEXT NOT NULL,
    PRIMARY KEY (user_id, announcement_id)
  );

  CREATE TABLE IF NOT EXISTS challenge_completions (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_key TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (user_id, challenge_key)
  );

  CREATE TABLE IF NOT EXISTS social_posts (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    media_url TEXT NOT NULL,
    media_name TEXT,
    media_mime TEXT,
    media_size INTEGER,
    media_width INTEGER,
    media_height INTEGER,
    caption TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'public',
    shares_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS social_post_likes (
    post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS social_post_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS social_stories (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    media_url TEXT NOT NULL,
    media_type TEXT NOT NULL DEFAULT 'image',
    media_mime TEXT,
    media_size INTEGER,
    duration_seconds INTEGER NOT NULL DEFAULT 5,
    caption TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'public',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS social_story_views (
    story_id TEXT NOT NULL REFERENCES social_stories(id) ON DELETE CASCADE,
    viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    viewed_at TEXT NOT NULL,
    PRIMARY KEY (story_id, viewer_id)
  );

  CREATE TABLE IF NOT EXISTS social_reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_friend_requests_receiver ON friend_requests(receiver_id, status);
  CREATE INDEX IF NOT EXISTS idx_friendships_a ON friendships(user_a);
  CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships(user_b);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_subscriptions_status_end ON subscriptions(status, current_period_end);
  CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_media_files_uploader ON media_files(uploader_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON verification_requests(status, created_at);
  CREATE INDEX IF NOT EXISTS idx_verification_requests_user ON verification_requests(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_email_otps_user_created ON email_otps(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_email_otps_email_created ON email_otps(email, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_otp_rate_scope ON otp_rate_events(action, scope_key, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_pw_reset_otps_user ON password_reset_otps(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_pw_reset_otps_contact ON password_reset_otps(contact_hash, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_pw_reset_tokens_user ON password_reset_tokens(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_conversation_pins_user ON conversation_pins(user_id, pinned_at DESC);
  CREATE INDEX IF NOT EXISTS idx_announcements_created ON announcements(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_social_posts_created ON social_posts(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_social_posts_author_created ON social_posts(author_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_social_comments_post_created ON social_post_comments(post_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_social_stories_expires ON social_stories(expires_at);
  CREATE INDEX IF NOT EXISTS idx_social_stories_author_expires ON social_stories(author_id, expires_at DESC);
  CREATE INDEX IF NOT EXISTS idx_social_reports_reporter ON social_reports(reporter_id, created_at DESC);
`);

const existingUserCols = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
if (!existingUserCols.includes('profile_theme')) {
  db.exec("ALTER TABLE users ADD COLUMN profile_theme TEXT NOT NULL DEFAULT 'default'");
}
if (!existingUserCols.includes('is_founder')) {
  db.exec('ALTER TABLE users ADD COLUMN is_founder INTEGER NOT NULL DEFAULT 0');
}
if (!existingUserCols.includes('role')) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
}
if (!existingUserCols.includes('account_status')) {
  db.exec("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'");
}
if (!existingUserCols.includes('email_verified')) {
  // Existing users remain verified so accounts and sessions are never disrupted
  db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
}
if (!existingUserCols.includes('email_verified_at')) {
  db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');
  db.exec('UPDATE users SET email_verified_at = created_at WHERE email_verified = 1 AND email_verified_at IS NULL');
}
if (!existingUserCols.includes('phone')) {
  db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
}
if (!existingUserCols.includes('friends_list_visibility')) {
  db.exec("ALTER TABLE users ADD COLUMN friends_list_visibility TEXT NOT NULL DEFAULT 'everyone'");
}
if (!existingUserCols.includes('account_privacy')) {
  db.exec("ALTER TABLE users ADD COLUMN account_privacy TEXT NOT NULL DEFAULT 'public'");
}
if (!existingUserCols.includes('firebase_uid')) {
  db.exec('ALTER TABLE users ADD COLUMN firebase_uid TEXT');
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON users(phone) WHERE phone IS NOT NULL');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid_unique ON users(firebase_uid) WHERE firebase_uid IS NOT NULL');
const existingMsgCols = (db.prepare('PRAGMA table_info(messages)').all() as { name: string }[]).map((c) => c.name);
if (!existingMsgCols.includes('media_quality')) {
  db.exec('ALTER TABLE messages ADD COLUMN media_quality TEXT');
}
if (!existingMsgCols.includes('media_width')) {
  db.exec('ALTER TABLE messages ADD COLUMN media_width INTEGER');
}
if (!existingMsgCols.includes('media_height')) {
  db.exec('ALTER TABLE messages ADD COLUMN media_height INTEGER');
}
const existingPaymentCols = (db.prepare('PRAGMA table_info(payment_orders)').all() as { name: string }[]).map(
  (c) => c.name
);
if (!existingPaymentCols.includes('order_reference')) {
  db.exec("ALTER TABLE payment_orders ADD COLUMN order_reference TEXT NOT NULL DEFAULT ''");
}
if (!existingPaymentCols.includes('payment_method')) {
  db.exec("ALTER TABLE payment_orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'upi'");
}
if (!existingPaymentCols.includes('upi_id')) {
  db.exec("ALTER TABLE payment_orders ADD COLUMN upi_id TEXT NOT NULL DEFAULT ''");
}
if (!existingPaymentCols.includes('receiver_name')) {
  db.exec("ALTER TABLE payment_orders ADD COLUMN receiver_name TEXT NOT NULL DEFAULT 'CHATX Owner'");
}
if (!existingPaymentCols.includes('reviewed_by')) {
  db.exec('ALTER TABLE payment_orders ADD COLUMN reviewed_by TEXT');
}
if (!existingPaymentCols.includes('review_note')) {
  db.exec("ALTER TABLE payment_orders ADD COLUMN review_note TEXT NOT NULL DEFAULT ''");
}
db.exec(
  `UPDATE payment_orders
   SET order_reference = 'CXV-' || UPPER(SUBSTR(REPLACE(id, '-', ''), 1, 10))
   WHERE order_reference IS NULL OR order_reference = ''`
);
db.exec(
  `UPDATE payment_orders
   SET upi_id = CASE WHEN upi_id = '' THEN '${CHATX_UPI_ID.replace(/'/g, "''")}' ELSE upi_id END,
       receiver_name = CASE WHEN receiver_name = '' THEN '${CHATX_UPI_RECEIVER.replace(/'/g, "''")}' ELSE receiver_name END`
);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_orders_ref ON payment_orders(order_reference)');
// Enforce single authorized Owner (super_admin) & Founder identity in database on boot without altering any user data
db.prepare(
  `UPDATE users
   SET is_founder = CASE WHEN LOWER(email) = ? THEN 1 ELSE 0 END,
       role = CASE WHEN LOWER(email) = ? THEN 'super_admin' ELSE 'user' END,
       account_status = CASE WHEN LOWER(email) = ? THEN 'active' ELSE COALESCE(account_status, 'active') END`
).run(AUTHORIZED_FOUNDER_EMAIL, AUTHORIZED_FOUNDER_EMAIL, AUTHORIZED_FOUNDER_EMAIL);

const ALLOWED_PROFILE_THEMES = ['default', 'royal_sapphire', 'amethyst_aurora', 'midnight_gold', 'cyber_iris'] as const;

const PREMIUM_PLANS = {
  monthly: {
    id: 'monthly' as const,
    name: 'Monthly Verification',
    priceInr: 49,
    amountPaise: 4900,
    durationDays: 30,
    billingLabel: '₹49 / month',
  },
  yearly: {
    id: 'yearly' as const,
    name: 'Yearly Verification',
    priceInr: 399,
    amountPaise: 39900,
    durationDays: 365,
    billingLabel: '₹399 / year',
    savingsNote: 'Save 32%',
  },
};

const DEFAULT_CHATX_AVATAR = '/src/assets/images/chatx_emblem_1796319413633.jpg';

const DEFAULT_AVATARS = [
  DEFAULT_CHATX_AVATAR,
  '/src/assets/images/avatar_aurora_1796319414634.jpg',
  '/src/assets/images/avatar_prism_1796319414427.jpg',
  '/src/assets/images/avatar_wave_1796319413738.jpg',
  '/src/assets/images/avatar_monolith_1796319415652.jpg',
];

const ALLOWED_AVATAR_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function matchesAvatarSignature(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mime === 'image/webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mime === 'image/gif') {
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  return false;
}

function matchesVideoSignature(buf: Buffer, mime: string): boolean {
  if (mime === 'video/mp4') {
    return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mime === 'video/webm') {
    return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

function deleteOldCustomAvatar(avatarUrl: string | null | undefined) {
  if (!avatarUrl || !avatarUrl.startsWith('/api/avatars/')) return;
  const fileId = avatarUrl.slice('/api/avatars/'.length);
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(fileId)) return;
  const resolved = path.resolve(AVATARS_DIR, fileId);
  if (resolved.startsWith(AVATARS_DIR + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore cleanup errors
    }
  }
}

const ALLOWED_MEDIA_MIMES: Record<string, { ext: string; category: 'image' | 'video' | 'voice' | 'file' }> = {
  'image/jpeg': { ext: 'jpg', category: 'image' },
  'image/png': { ext: 'png', category: 'image' },
  'image/webp': { ext: 'webp', category: 'image' },
  'image/gif': { ext: 'gif', category: 'image' },
  'video/mp4': { ext: 'mp4', category: 'video' },
  'video/webm': { ext: 'webm', category: 'video' },
  'audio/webm': { ext: 'webm', category: 'voice' },
  'audio/ogg': { ext: 'ogg', category: 'voice' },
  'audio/mp4': { ext: 'm4a', category: 'voice' },
  'audio/mpeg': { ext: 'mp3', category: 'voice' },
  'application/pdf': { ext: 'pdf', category: 'file' },
  'text/plain': { ext: 'txt', category: 'file' },
  'application/zip': { ext: 'zip', category: 'file' },
  'application/json': { ext: 'json', category: 'file' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', category: 'file' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: 'xlsx', category: 'file' },
};

type UserRow = {
  id: string;
  chatx_id: string;
  username: string;
  display_name: string;
  email: string;
  password_hash: string;
  recovery_hash: string;
  avatar_url: string;
  bio: string;
  show_online_status: number;
  friend_request_policy: string;
  friends_list_visibility?: string;
  account_privacy?: string;
  public_key_jwk: string | null;
  profile_theme: string;
  is_founder: number;
  role: string;
  account_status: string;
  email_verified: number;
  email_verified_at: string | null;
  phone: string | null;
  firebase_uid?: string | null;
  last_seen_at: string;
  created_at: string;
};

type SubscriptionRow = {
  id: string;
  user_id: string;
  plan: 'monthly' | 'yearly';
  status: 'active' | 'expired' | 'cancelled';
  auto_renew: number;
  current_period_start: string;
  current_period_end: string;
  cancelled_at: string | null;
  last_payment_id: string | null;
  created_at: string;
  updated_at: string;
};

type AuthenticatedRequest = Request & { userId?: string; emailVerified?: boolean; rawBody?: Buffer };

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(secret: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const derived = crypto.scryptSync(secret, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function createToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, exp: Date.now() + TOKEN_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    if (!parsed.sub || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}

function generateChatxId(): string {
  for (let i = 0; i < 20; i++) {
    const digits = crypto.randomInt(100000, 999999);
    const candidate = `CX-${digits}`;
    const exists = db.prepare('SELECT 1 FROM users WHERE chatx_id = ?').get(candidate);
    if (!exists) return candidate;
  }
  return `CX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function generateRecoveryKey(): string {
  const bytes = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `${bytes.slice(0, 4)}-${bytes.slice(4, 8)}-${bytes.slice(8, 12)}-${bytes.slice(12, 16)}`;
}

function pairUsers(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function areFriends(a: string, b: string): boolean {
  const [ua, ub] = pairUsers(a, b);
  return Boolean(db.prepare('SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ?').get(ua, ub));
}

function isBlockedEither(a: string, b: string): boolean {
  return Boolean(
    db
      .prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(a, b, b, a)
  );
}

function hasBlocked(blockerId: string, blockedId: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blockerId, blockedId)
  );
}

const activeSockets = new Map<string, Set<WebSocket>>();

function isUserOnline(userId: string): boolean {
  const set = activeSockets.get(userId);
  if (!set) return false;
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

function sendToUser(userId: string, event: Record<string, unknown>) {
  const set = activeSockets.get(userId);
  if (!set) return;
  const serialized = JSON.stringify(event);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToAllConnected(event: Record<string, unknown>) {
  const serialized = JSON.stringify(event);
  for (const set of activeSockets.values()) {
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }
}

function getFriendIds(userId: string): string[] {
  const rows = db
    .prepare('SELECT user_a, user_b FROM friendships WHERE user_a = ? OR user_b = ?')
    .all(userId, userId) as { user_a: string; user_b: string }[];
  return rows.map((r) => (r.user_a === userId ? r.user_b : r.user_a));
}

function getFriendsListVisibility(row: Pick<UserRow, 'friends_list_visibility'>): 'everyone' | 'friends' | 'nobody' {
  const val = row.friends_list_visibility;
  if (val === 'friends' || val === 'nobody') return val;
  return 'everyone';
}

function getAccountPrivacy(row: Pick<UserRow, 'account_privacy'>): 'public' | 'private' {
  return row.account_privacy === 'private' ? 'private' : 'public';
}

function canViewSocialItem(viewerId: string, authorRow: UserRow, visibility: string): boolean {
  if (viewerId === authorRow.id) return true;
  if (!authorRow.email_verified) return false;
  if (authorRow.account_status === 'suspended' && !isOwnerSuperAdmin(authorRow)) return false;
  if (isBlockedEither(viewerId, authorRow.id)) return false;
  const isFriend = areFriends(viewerId, authorRow.id);
  if (getAccountPrivacy(authorRow) === 'private' && !isFriend) return false;
  if (visibility === 'friends' && !isFriend) return false;
  return true;
}

function canViewUserFriendsList(viewerId: string, target: UserRow, isFriend: boolean): boolean {
  if (viewerId === target.id) return true;
  if (isBlockedEither(viewerId, target.id)) return false;
  const visibility = getFriendsListVisibility(target);
  if (visibility === 'everyone') return true;
  if (visibility === 'friends') return isFriend;
  return false;
}

function getVisibleFriendRows(targetUserId: string, viewerId: string): UserRow[] {
  const friendIds = getFriendIds(targetUserId);
  const rows: UserRow[] = [];
  const stmt = db.prepare('SELECT * FROM users WHERE id = ?');
  for (const fid of friendIds) {
    if (isBlockedEither(targetUserId, fid)) continue;
    if (viewerId !== targetUserId && isBlockedEither(viewerId, fid)) continue;
    const row = stmt.get(fid) as UserRow | undefined;
    if (!row || !row.email_verified) continue;
    if (row.account_status === 'suspended' && !isOwnerSuperAdmin(row)) continue;
    rows.push(row);
  }
  return rows;
}

function broadcastPresenceToFriends(userId: string) {
  const user = db.prepare('SELECT id, show_online_status, last_seen_at FROM users WHERE id = ?').get(userId) as
    | { id: string; show_online_status: number; last_seen_at: string }
    | undefined;
  if (!user) return;
  const online = user.show_online_status ? isUserOnline(userId) : false;
  const lastSeen = user.show_online_status ? user.last_seen_at : null;
  const friends = getFriendIds(userId);
  for (const fid of friends) {
    if (!isBlockedEither(userId, fid)) {
      sendToUser(fid, {
        type: 'presence:update',
        userId,
        isOnline: online,
        lastSeenAt: lastSeen,
      });
    }
  }
}

function isFounderRow(row: Pick<UserRow, 'is_founder' | 'email'>): boolean {
  return Boolean(row.is_founder) && row.email.trim().toLowerCase() === AUTHORIZED_FOUNDER_EMAIL;
}

function isOwnerSuperAdmin(row: Pick<UserRow, 'is_founder' | 'email' | 'role'>): boolean {
  return row.role === 'super_admin' && isFounderRow(row);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || req.ip || '').slice(0, 64);
}

function recordAdminAudit(
  actorId: string,
  action: string,
  targetUserId: string | null,
  details: string,
  req?: Request
) {
  db.prepare(
    `INSERT INTO admin_audit_logs (id, actor_id, action, target_user_id, details, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    actorId,
    action.slice(0, 80),
    targetUserId,
    details.slice(0, 500),
    req ? getClientIp(req) : '',
    new Date().toISOString()
  );
}

function serializeSubscription(sub: SubscriptionRow | undefined | null) {
  if (!sub) return null;
  return {
    id: sub.id,
    plan: sub.plan,
    status: sub.status,
    autoRenew: Boolean(sub.auto_renew),
    currentPeriodStart: sub.current_period_start,
    currentPeriodEnd: sub.current_period_end,
    cancelledAt: sub.cancelled_at,
  };
}

function getVerificationState(row: UserRow) {
  const nowIso = new Date().toISOString();
  const isFounder = isFounderRow(row);
  const grantRow = db
    .prepare('SELECT user_id, granted_by, note, granted_at FROM founder_grants WHERE user_id = ?')
    .get(row.id) as { user_id: string; granted_by: string; note: string; granted_at: string } | undefined;

  let subRow = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(row.id) as SubscriptionRow | undefined;

  // Enforce expiration inline on read if an active paid subscription passed its period end
  if (subRow && subRow.status === 'active' && subRow.current_period_end <= nowIso) {
    db.prepare("UPDATE subscriptions SET status = 'expired', auto_renew = 0, updated_at = ? WHERE id = ?").run(
      nowIso,
      subRow.id
    );
    if (!isFounder && !grantRow && row.profile_theme !== 'default') {
      db.prepare("UPDATE users SET profile_theme = 'default' WHERE id = ?").run(row.id);
      row.profile_theme = 'default';
    }
    subRow = { ...subRow, status: 'expired', auto_renew: 0, updated_at: nowIso };
  }

  const hasActivePaidSub = Boolean(subRow && subRow.status === 'active' && subRow.current_period_end > nowIso);
  const accessSource: 'founder' | 'founder_grant' | 'paid' | 'none' = isFounder
    ? 'founder'
    : grantRow
    ? 'founder_grant'
    : hasActivePaidSub
    ? 'paid'
    : 'none';
  const isVerified = accessSource !== 'none';
  const safeTheme =
    isVerified && ALLOWED_PROFILE_THEMES.includes(row.profile_theme as (typeof ALLOWED_PROFILE_THEMES)[number])
      ? row.profile_theme
      : 'default';

  return {
    isFounder,
    isVerified,
    accessSource,
    profileTheme: safeTheme,
    subscription: serializeSubscription(subRow),
    founderGrant: grantRow ?? null,
  };
}

function broadcastProfileToFriends(user: UserRow) {
  const v = getVerificationState(user);
  const friends = getFriendIds(user.id);
  for (const fid of friends) {
    if (!isBlockedEither(user.id, fid)) {
      sendToUser(fid, {
        type: 'profile:update',
        userId: user.id,
        avatarUrl: user.avatar_url,
        displayName: user.display_name,
        username: user.username,
        bio: user.bio,
        isFounder: v.isFounder,
        isVerified: v.isVerified,
        profileTheme: v.profileTheme,
      });
    }
  }
}

function notifySelfProfileUpdate(user: UserRow) {
  sendToUser(user.id, {
    type: 'self:profile_update',
    user: sanitizeSelfUser(user),
  });
}

function sanitizeSelfUser(row: UserRow) {
  const v = getVerificationState(row);
  const superAdmin = isOwnerSuperAdmin(row);
  return {
    id: row.id,
    chatxId: row.chatx_id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    phone: row.phone ?? null,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    showOnlineStatus: Boolean(row.show_online_status),
    friendRequestPolicy: row.friend_request_policy as 'everyone' | 'nobody',
    friendsListVisibility: getFriendsListVisibility(row),
    accountPrivacy: getAccountPrivacy(row),
    publicKeyJwk: row.public_key_jwk,
    role: superAdmin ? ('super_admin' as const) : ('user' as const),
    accountStatus: !superAdmin && row.account_status === 'suspended' ? ('suspended' as const) : ('active' as const),
    emailVerified: Boolean(row.email_verified),
    emailVerifiedAt: row.email_verified_at ?? null,
    isFounder: v.isFounder,
    isVerified: v.isVerified,
    accessSource: v.accessSource,
    profileTheme: v.profileTheme,
    subscription: v.subscription,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

function sanitizePublicUser(row: UserRow, viewerId: string) {
  const canSeePresence = Boolean(row.show_online_status) && !isBlockedEither(row.id, viewerId);
  const v = getVerificationState(row);
  return {
    id: row.id,
    chatxId: row.chatx_id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    publicKeyJwk: row.public_key_jwk,
    isFounder: v.isFounder,
    isVerified: v.isVerified,
    profileTheme: v.profileTheme,
    isOnline: canSeePresence ? isUserOnline(row.id) : false,
    lastSeenAt: canSeePresence ? row.last_seen_at : null,
  };
}

function purgeExpiredMessages() {
  const now = new Date().toISOString();
  const expired = db
    .prepare('SELECT id, conversation_id FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?')
    .all(now) as { id: string; conversation_id: string }[];
  if (expired.length === 0) return;
  const delStmt = db.prepare('DELETE FROM messages WHERE id = ?');
  const convStmt = db.prepare('SELECT user_a, user_b FROM conversations WHERE id = ?');
  for (const msg of expired) {
    delStmt.run(msg.id);
    const conv = convStmt.get(msg.conversation_id) as { user_a: string; user_b: string } | undefined;
    if (conv) {
      sendToUser(conv.user_a, { type: 'message:expired', conversationId: msg.conversation_id, messageId: msg.id });
      sendToUser(conv.user_b, { type: 'message:expired', conversationId: msg.conversation_id, messageId: msg.id });
    }
  }
}

function purgeExpiredSessions() {
  const now = new Date().toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
}

function purgeExpiredSubscriptions() {
  const now = new Date().toISOString();
  const expiredSubs = db
    .prepare("SELECT id, user_id FROM subscriptions WHERE status = 'active' AND current_period_end <= ?")
    .all(now) as { id: string; user_id: string }[];
  if (expiredSubs.length === 0) return;

  for (const s of expiredSubs) {
    db.prepare("UPDATE subscriptions SET status = 'expired', auto_renew = 0, updated_at = ? WHERE id = ?").run(now, s.id);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id) as UserRow | undefined;
    if (!userRow) continue;
    const hasGrant = Boolean(db.prepare('SELECT 1 FROM founder_grants WHERE user_id = ?').get(userRow.id));
    if (!isFounderRow(userRow) && !hasGrant && userRow.profile_theme !== 'default') {
      db.prepare("UPDATE users SET profile_theme = 'default' WHERE id = ?").run(userRow.id);
      userRow.profile_theme = 'default';
    }
    broadcastProfileToFriends(userRow);
    notifySelfProfileUpdate(userRow);
  }
}

function purgeExpiredOtpArtifacts() {
  const rateCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const otpCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM otp_rate_events WHERE created_at <= ?').run(rateCutoff);
  db.prepare('DELETE FROM email_otps WHERE created_at <= ?').run(otpCutoff);
  db.prepare('DELETE FROM password_reset_otps WHERE created_at <= ?').run(otpCutoff);
  db.prepare('DELETE FROM password_reset_tokens WHERE created_at <= ?').run(otpCutoff);
}

function cleanupUnreferencedMediaUrl(mediaUrl: string | null | undefined) {
  if (!mediaUrl || !mediaUrl.startsWith('/api/media/')) return;
  const fileId = mediaUrl.slice('/api/media/'.length);
  if (!/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(fileId)) return;
  const msgRef = db.prepare('SELECT 1 FROM messages WHERE media_url = ? LIMIT 1').get(mediaUrl);
  const postRef = db.prepare('SELECT 1 FROM social_posts WHERE media_url = ? LIMIT 1').get(mediaUrl);
  const storyRef = db.prepare('SELECT 1 FROM social_stories WHERE media_url = ? LIMIT 1').get(mediaUrl);
  if (msgRef || postRef || storyRef) return;
  db.prepare('DELETE FROM media_files WHERE file_id = ?').run(fileId);
  void removeMediaObject(UPLOADS_DIR, fileId);
}

function purgeExpiredStories() {
  const now = new Date().toISOString();
  const expired = db
    .prepare('SELECT id, media_url FROM social_stories WHERE expires_at <= ?')
    .all(now) as { id: string; media_url: string }[];
  if (expired.length === 0) return;
  const delStmt = db.prepare('DELETE FROM social_stories WHERE id = ?');
  for (const s of expired) {
    delStmt.run(s.id);
    cleanupUnreferencedMediaUrl(s.media_url);
  }
}

function getUserStoryFlags(targetAuthor: UserRow, viewerId: string): { hasActiveStory: boolean; hasUnviewedStory: boolean } {
  const now = new Date().toISOString();
  const rows = db
    .prepare('SELECT id, visibility FROM social_stories WHERE author_id = ? AND expires_at > ?')
    .all(targetAuthor.id, now) as { id: string; visibility: string }[];
  const visible = rows.filter((r) => canViewSocialItem(viewerId, targetAuthor, r.visibility));
  if (visible.length === 0) {
    return { hasActiveStory: false, hasUnviewedStory: false };
  }
  const viewStmt = db.prepare('SELECT 1 FROM social_story_views WHERE story_id = ? AND viewer_id = ?');
  const hasUnviewedStory =
    targetAuthor.id === viewerId
      ? false
      : visible.some((s) => !viewStmt.get(s.id, viewerId));
  return { hasActiveStory: true, hasUnviewedStory };
}

type SocialPostRow = {
  id: string;
  author_id: string;
  media_url: string;
  media_name: string | null;
  media_mime: string | null;
  media_size: number | null;
  media_width: number | null;
  media_height: number | null;
  caption: string;
  visibility: string;
  shares_count: number;
  created_at: string;
};

type SocialStoryRow = {
  id: string;
  author_id: string;
  media_url: string;
  media_type: 'image' | 'video';
  media_mime: string | null;
  media_size: number | null;
  duration_seconds: number;
  caption: string;
  visibility: string;
  created_at: string;
  expires_at: string;
};

function serializeSocialPost(row: SocialPostRow, authorRow: UserRow, viewerId: string, viewerIsAdmin = false) {
  const likesCount = (db.prepare('SELECT COUNT(*) AS cnt FROM social_post_likes WHERE post_id = ?').get(row.id) as { cnt: number }).cnt;
  const commentsCount = (db.prepare('SELECT COUNT(*) AS cnt FROM social_post_comments WHERE post_id = ?').get(row.id) as { cnt: number }).cnt;
  const isLikedByMe = Boolean(
    db.prepare('SELECT 1 FROM social_post_likes WHERE post_id = ? AND user_id = ?').get(row.id, viewerId)
  );
  const storyFlags = getUserStoryFlags(authorRow, viewerId);
  return {
    id: row.id,
    authorId: row.author_id,
    author: {
      ...sanitizePublicUser(authorRow, viewerId),
      hasActiveStory: storyFlags.hasActiveStory,
      hasUnviewedStory: storyFlags.hasUnviewedStory,
    },
    mediaUrl: row.media_url,
    mediaName: row.media_name,
    mediaMime: row.media_mime,
    mediaSize: row.media_size,
    mediaWidth: row.media_width,
    mediaHeight: row.media_height,
    caption: row.caption,
    visibility: (row.visibility === 'friends' ? 'friends' : 'public') as 'public' | 'friends',
    likesCount,
    commentsCount,
    sharesCount: row.shares_count,
    isLikedByMe,
    canDelete: row.author_id === viewerId || viewerIsAdmin,
    createdAt: row.created_at,
  };
}

function serializeSocialStory(row: SocialStoryRow, viewerId: string, viewerIsAdmin = false) {
  const isOwner = row.author_id === viewerId;
  const isViewedByMe = isOwner
    ? true
    : Boolean(db.prepare('SELECT 1 FROM social_story_views WHERE story_id = ? AND viewer_id = ?').get(row.id, viewerId));
  const viewsCount = isOwner
    ? (db.prepare('SELECT COUNT(*) AS cnt FROM social_story_views WHERE story_id = ?').get(row.id) as { cnt: number }).cnt
    : null;
  return {
    id: row.id,
    authorId: row.author_id,
    mediaUrl: row.media_url,
    mediaType: (row.media_type === 'video' ? 'video' : 'image') as 'image' | 'video',
    mediaMime: row.media_mime,
    mediaSize: row.media_size,
    durationSeconds: row.duration_seconds,
    caption: row.caption,
    visibility: (row.visibility === 'friends' ? 'friends' : 'public') as 'public' | 'friends',
    isViewedByMe,
    viewsCount,
    canDelete: isOwner || viewerIsAdmin,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

setInterval(() => {
  purgeExpiredMessages();
  purgeExpiredSessions();
  purgeExpiredSubscriptions();
  purgeExpiredOtpArtifacts();
  purgeExpiredStories();
}, 15000);

function serializeMessage(row: Record<string, unknown>) {
  let replyPreview: Record<string, unknown> | null = null;
  if (row.reply_to_id) {
    const replyRow = db
      .prepare('SELECT id, sender_id, type, content, media_name, media_quality, deleted_for_all FROM messages WHERE id = ?')
      .get(row.reply_to_id) as
      | {
          id: string;
          sender_id: string;
          type: string;
          content: string;
          media_name: string | null;
          media_quality: string | null;
          deleted_for_all: number;
        }
      | undefined;
    if (replyRow) {
      replyPreview = {
        id: replyRow.id,
        senderId: replyRow.sender_id,
        type: replyRow.type,
        content: replyRow.deleted_for_all ? 'Message deleted' : replyRow.content,
        mediaName: replyRow.deleted_for_all ? null : replyRow.media_name,
        mediaQuality: replyRow.deleted_for_all ? null : replyRow.media_quality,
        deletedForAll: Boolean(replyRow.deleted_for_all),
      };
    }
  }
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    type: row.type,
    content: row.deleted_for_all ? '' : row.content,
    mediaUrl: row.deleted_for_all ? null : row.media_url,
    mediaName: row.deleted_for_all ? null : row.media_name,
    mediaMime: row.deleted_for_all ? null : row.media_mime,
    mediaSize: row.deleted_for_all ? null : row.media_size,
    mediaQuality: row.deleted_for_all ? null : (row.media_quality ?? null),
    mediaWidth: row.deleted_for_all ? null : (row.media_width ?? null),
    mediaHeight: row.deleted_for_all ? null : (row.media_height ?? null),
    replyToId: row.reply_to_id,
    replyPreview,
    forwardedFrom: row.forwarded_from,
    isEncrypted: Boolean(row.is_encrypted),
    iv: row.deleted_for_all ? null : row.iv,
    ciphertext: row.deleted_for_all ? null : row.ciphertext,
    expiresAt: row.expires_at,
    readAt: row.read_at,
    deletedForAll: Boolean(row.deleted_for_all),
    createdAt: row.created_at,
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '16mb',
    verify: (req, _res, buf) => {
      (req as AuthenticatedRequest).rawBody = buf;
    },
  })
);

function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return req.secure || forwardedProto === 'https';
}

function setRefreshCookie(req: Request, res: Response, rawToken: string, rememberMe: boolean) {
  const isHttps = isHttpsRequest(req);
  const attrs = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/api/auth',
    'HttpOnly',
    ...(rememberMe ? [`Max-Age=${Math.floor(REFRESH_TTL_MS / 1000)}`] : []),
    ...(isHttps ? ['SameSite=None', 'Secure', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearRefreshCookie(req: Request, res: Response) {
  const isHttps = isHttpsRequest(req);
  const attrs = [
    `${REFRESH_COOKIE_NAME}=`,
    'Path=/api/auth',
    'HttpOnly',
    'Max-Age=0',
    ...(isHttps ? ['SameSite=None', 'Secure', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function createPersistentSession(req: Request, res: Response, userId: string, rememberMe: boolean) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashRefreshToken(rawToken);
  const now = new Date();
  const ttlMs = rememberMe ? REFRESH_TTL_MS : 24 * 60 * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  const nowIso = now.toISOString();
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, remember_me, expires_at, created_at, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), userId, tokenHash, rememberMe ? 1 : 0, expiresAt, nowIso, nowIso);
  setRefreshCookie(req, res, rawToken, rememberMe);
}

function verifyCookieCsrf(req: Request): boolean {
  const origin = req.get('origin');
  const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return Boolean(expectedHost) && originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return req.get('x-requested-with') === 'CHATX-Client';
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const userId = verifyToken(token);
  if (!userId) {
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }
  const userRow = db
    .prepare('SELECT id, email, role, is_founder, account_status, email_verified FROM users WHERE id = ?')
    .get(userId) as
    | Pick<UserRow, 'id' | 'email' | 'role' | 'is_founder' | 'account_status' | 'email_verified'>
    | undefined;
  if (!userRow) {
    res.status(401).json({ error: 'Account no longer exists.' });
    return;
  }
  if (!isOwnerSuperAdmin(userRow) && userRow.account_status === 'suspended') {
    res.status(403).json({ error: 'This account has been suspended by the CHATX Owner.' });
    return;
  }
  req.userId = userId;
  req.emailVerified = Boolean(userRow.email_verified);
  next();
}

function requireVerifiedEmail(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.emailVerified) {
    res.status(403).json({
      error: 'Please verify your email address before accessing CHATX features.',
      code: 'EMAIL_NOT_VERIFIED',
    });
    return;
  }
  next();
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const userId = req.userId;
  if (!userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!user || !isOwnerSuperAdmin(user)) {
    res.status(403).json({ error: 'Owner super_admin authorization required.' });
    return;
  }
  if (!user.email_verified) {
    res.status(403).json({ error: 'Email verification is required.', code: 'EMAIL_NOT_VERIFIED' });
    return;
  }
  next();
}

function getRazorpayCredentials() {
  return {
    keyId: (process.env.RAZORPAY_KEY_ID || '').trim(),
    keySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
    webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    apiBase: 'https://api.razorpay.com/v1',
  };
}

async function razorpayApiRequest(
  method: 'GET' | 'POST',
  endpoint: string,
  body?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { keyId, keySecret, apiBase } = getRazorpayCredentials();
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch(`${apiBase}${endpoint}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errObj = data?.error as { description?: string } | undefined;
    throw new Error(errObj?.description || `Payment gateway error (${res.status})`);
  }
  return data;
}

function verifyHmacHex(payload: string | Buffer, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const actualBuf = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expected.toLowerCase(), 'utf8');
  return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function generateOrderReference(): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CXV-${datePart}-${randPart}`;
}

function buildUpiPaymentUri(opts: { upiId: string; receiverName: string; amountInr: number; orderReference: string }): string {
  const params = new URLSearchParams({
    pa: opts.upiId,
    pn: opts.receiverName,
    tr: opts.orderReference,
    tn: `CHATX Verification ${opts.orderReference}`,
    am: opts.amountInr.toFixed(2),
    cu: 'INR',
  });
  return `upi://pay?${params.toString()}`;
}

function mapPaymentStatusLabel(status: string): 'Pending' | 'Successful' | 'Failed' {
  if (status === 'verified') return 'Successful';
  if (status === 'failed') return 'Failed';
  return 'Pending';
}

type PaymentOrderRow = {
  id: string;
  user_id: string;
  order_reference: string;
  plan: 'monthly' | 'yearly';
  amount_paise: number;
  currency: string;
  payment_method: string;
  upi_id: string;
  receiver_name: string;
  gateway_provider: string;
  gateway_order_id: string;
  gateway_payment_id: string | null;
  status: 'pending' | 'verified' | 'failed';
  review_note: string;
  created_at: string;
  verified_at: string | null;
};

function serializePaymentOrder(p: PaymentOrderRow) {
  const amountInr = p.amount_paise / 100;
  const upiId = p.upi_id || CHATX_UPI_ID;
  const receiverName = p.receiver_name || CHATX_UPI_RECEIVER;
  return {
    id: p.id,
    orderReference: p.order_reference,
    plan: p.plan,
    amountInr,
    currency: p.currency,
    paymentMethod: p.payment_method || 'upi',
    upiId,
    receiverName,
    gatewayProvider: p.gateway_provider,
    gatewayOrderId: p.gateway_order_id,
    gatewayPaymentId: p.gateway_payment_id,
    status: p.status,
    statusLabel: mapPaymentStatusLabel(p.status),
    upiUri:
      p.status === 'pending' && p.gateway_provider === 'upi_direct'
        ? buildUpiPaymentUri({ upiId, receiverName, amountInr, orderReference: p.order_reference })
        : null,
    reviewNote: p.review_note || '',
    createdAt: p.created_at,
    verifiedAt: p.verified_at,
  };
}

const activateVerifiedSubscriptionTx = db.transaction(
  (
    orderId: string,
    userId: string,
    planId: 'monthly' | 'yearly',
    gatewayPaymentId: string,
    reviewedBy: string | null = null,
    reviewNote = ''
  ) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const resOrder = db
      .prepare(
        `UPDATE payment_orders
         SET status = 'verified', gateway_payment_id = ?, reviewed_by = COALESCE(?, reviewed_by),
             review_note = CASE WHEN ? != '' THEN ? ELSE review_note END, verified_at = ?
         WHERE id = ? AND status = 'pending'`
      )
      .run(gatewayPaymentId, reviewedBy, reviewNote, reviewNote, nowIso, orderId);

    if (resOrder.changes !== 1) {
      throw new Error('Payment order was already processed.');
    }

    const plan = PREMIUM_PLANS[planId];
    const existing = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(userId) as SubscriptionRow | undefined;
    const baseMs =
      existing && existing.status === 'active' && existing.current_period_end > nowIso
        ? new Date(existing.current_period_end).getTime()
        : now.getTime();
    const periodStart =
      existing && existing.status === 'active' && existing.current_period_end > nowIso
        ? existing.current_period_start
        : nowIso;
    const periodEnd = new Date(baseMs + plan.durationDays * 24 * 60 * 60 * 1000).toISOString();

    if (existing) {
      db.prepare(
        `UPDATE subscriptions
         SET plan = ?, status = 'active', auto_renew = 1, current_period_start = ?, current_period_end = ?, cancelled_at = NULL, last_payment_id = ?, updated_at = ?
         WHERE user_id = ?`
      ).run(planId, periodStart, periodEnd, gatewayPaymentId, nowIso, userId);
    } else {
      db.prepare(
        `INSERT INTO subscriptions (id, user_id, plan, status, auto_renew, current_period_start, current_period_end, cancelled_at, last_payment_id, created_at, updated_at)
         VALUES (?, ?, ?, 'active', 1, ?, ?, NULL, ?, ?, ?)`
      ).run(crypto.randomUUID(), userId, planId, periodStart, periodEnd, gatewayPaymentId, nowIso, nowIso);
    }
  }
);

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const OTP_MAX_ATTEMPTS = 5;

type EmailOtpRow = {
  id: string;
  user_id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  resend_available_at: string;
  consumed_at: string | null;
  invalidated_at: string | null;
  created_at: string;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return email;
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] ?? '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(Math.max(local.length - 2, 2), 6))}@${domain}`;
}

const RESEND_DEV_SENDER = 'CHATX Security <onboarding@resend.dev>';

function getEmailProviderConfig() {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!resendApiKey) return null;
  return {
    kind: 'resend' as const,
    apiKey: resendApiKey,
    from: RESEND_DEV_SENDER,
  };
}

function isEmailServiceConfigured(): boolean {
  return getEmailProviderConfig() !== null;
}

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedFirebaseCerts: Record<string, string> = {};
let cachedFirebaseCertsExpiresAt = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedFirebaseCertsExpiresAt > now && Object.keys(cachedFirebaseCerts).length > 0) {
    return cachedFirebaseCerts;
  }

  const resp = await fetch(FIREBASE_CERTS_URL, { method: 'GET' });
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase verification certificates (${resp.status}).`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedFirebaseCerts = certs;
  cachedFirebaseCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email: string; emailVerified: boolean }> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase authentication is not configured on the server.');
  }
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase authentication token.');
  }
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase authentication token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid Firebase authentication token encoding.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Firebase signing certificate not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!signatureValid) {
    throw new Error('Firebase authentication token signature is invalid.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== expectedIssuer) {
    throw new Error('Firebase token does not belong to this CHATX project.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Firebase token is missing a valid user ID.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase authentication session expired. Please refresh verification and try again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 120) {
    throw new Error('Firebase token issue timestamp is invalid.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 120) {
    throw new Error('Firebase token auth timestamp is invalid.');
  }
  const cleanEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!cleanEmail) {
    throw new Error('Firebase token does not include an email address.');
  }

  return {
    uid: payload.sub,
    email: cleanEmail,
    emailVerified: payload.email_verified === true,
  };
}

async function deliverEmailMessage(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ id?: string }> {
  const cfg = getEmailProviderConfig();
  if (!cfg) {
    throw new Error('Resend email service is not configured on the server.');
  }

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: cfg.from,
      to: [params.to],
      subject: params.subject,
      text: params.text,
      html: params.html,
    }),
  });

  const payload = (await resp.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
  if (!resp.ok) {
    const rawMsg = typeof payload?.message === 'string' ? payload.message : `Resend returned status ${resp.status}.`;
    if (/only send testing emails to your own email address/i.test(rawMsg)) {
      throw new Error(
        `${rawMsg} (Development sender onboarding@resend.dev can only deliver to your Resend account email until a custom domain is verified.)`
      );
    }
    throw new Error(rawMsg);
  }
  return { id: payload?.id };
}

async function sendOtpEmail(toEmail: string, displayName: string, otpCode: string): Promise<void> {
  const safeName = escapeHtml(displayName || 'there');
  const subject = `Your CHATX Verification Code: ${otpCode}`;
  const textBody = [
    `Hi ${displayName || 'there'},`,
    '',
    `Your CHATX 6-digit email verification code is: ${otpCode}`,
    '',
    'This code expires in 5 minutes and allows up to 5 verification attempts.',
    'If you did not create a CHATX account, you can safely ignore this email.',
    '',
    '— CHATX Security',
  ].join('\n');

  const htmlBody = `
    <div style="background:#07070A;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#F4F4F7;">
      <div style="max-width:480px;margin:0 auto;background:#101016;border:1px solid rgba(139,92,246,0.28);border-radius:20px;padding:28px;">
        <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#A78BFA;font-weight:700;">CHATX Email Verification</div>
        <h1 style="font-size:22px;margin:10px 0 8px;color:#FFFFFF;">Confirm your email address</h1>
        <p style="font-size:14px;line-height:1.6;color:#A1A1AA;margin:0 0 22px;">
          Hi ${safeName}, enter the 6-digit verification code below to activate your CHATX account.
        </p>
        <div style="background:#07070A;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:18px;text-align:center;margin-bottom:20px;">
          <span style="font-family:'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#C4B5FD;">${otpCode}</span>
        </div>
        <p style="font-size:12px;line-height:1.6;color:#A1A1AA;margin:0;">
          • Expires automatically in <strong style="color:#E4E4E7;">5 minutes</strong>.<br/>
          • Maximum <strong style="color:#E4E4E7;">5 incorrect attempts</strong> allowed.<br/>
          • If you didn’t request this code, you can ignore this message.
        </p>
      </div>
    </div>
  `.trim();

  await deliverEmailMessage({
    to: toEmail,
    subject,
    text: textBody,
    html: htmlBody,
  });
}

function checkOtpRateWindow(action: 'send' | 'verify' | 'register', scopeKey: string, windowMs: number, maxCount: number): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const sinceIso = new Date(Date.now() - windowMs).toISOString();
  const rows = db
    .prepare(
      `SELECT created_at FROM otp_rate_events
       WHERE action = ? AND scope_key = ? AND created_at > ?
       ORDER BY created_at ASC`
    )
    .all(action, scopeKey, sinceIso) as { created_at: string }[];

  if (rows.length >= maxCount) {
    const oldestMs = new Date(rows[0].created_at).getTime();
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestMs + windowMs - Date.now()) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function recordOtpRateEvent(action: 'send' | 'verify' | 'register', scopeKeys: string[]) {
  const nowIso = new Date().toISOString();
  const stmt = db.prepare('INSERT INTO otp_rate_events (id, action, scope_key, created_at) VALUES (?, ?, ?, ?)');
  for (const key of scopeKeys) {
    stmt.run(crypto.randomUUID(), action, key, nowIso);
  }
}

function serializeOtpStatus(row: EmailOtpRow | undefined, email: string) {
  if (!row) {
    return {
      emailMasked: maskEmailAddress(email),
      expiresAt: null,
      resendAvailableAt: null,
      attemptsUsed: 0,
      attemptsRemaining: OTP_MAX_ATTEMPTS,
      maxAttempts: OTP_MAX_ATTEMPTS,
      lockedByAttempts: false,
      expired: true,
    };
  }
  const nowIso = new Date().toISOString();
  const lockedByAttempts = row.attempts >= row.max_attempts;
  const expired = Boolean(row.consumed_at) || Boolean(row.invalidated_at) || row.expires_at <= nowIso;
  return {
    emailMasked: maskEmailAddress(email),
    expiresAt: row.expires_at,
    resendAvailableAt: row.resend_available_at,
    attemptsUsed: row.attempts,
    attemptsRemaining: Math.max(0, row.max_attempts - row.attempts),
    maxAttempts: row.max_attempts,
    lockedByAttempts,
    expired,
  };
}

function createEmailOtpChallenge(userId: string, email: string): { row: EmailOtpRow; otpCode: string } {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + OTP_TTL_MS).toISOString();
  const resendAvailableAt = new Date(now + OTP_RESEND_COOLDOWN_MS).toISOString();
  const otpCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const otpHash = hashSecret(otpCode);
  const id = crypto.randomUUID();

  db.transaction(() => {
    db.prepare(
      'UPDATE email_otps SET invalidated_at = ? WHERE user_id = ? AND consumed_at IS NULL AND invalidated_at IS NULL'
    ).run(nowIso, userId);

    db.prepare(
      `INSERT INTO email_otps (id, user_id, email, otp_hash, attempts, max_attempts, expires_at, resend_available_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(id, userId, email, otpHash, OTP_MAX_ATTEMPTS, expiresAt, resendAvailableAt, nowIso);
  })();

  const row = db.prepare('SELECT * FROM email_otps WHERE id = ?').get(id) as EmailOtpRow;
  return { row, otpCode };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'chatx' });
});

// Auth: Pre-check registration fields & SQLite uniqueness before creating Firebase verification user
app.post('/api/auth/register/precheck', (req, res) => {
  const { displayName, username, email, phone, password } = req.body ?? {};
  const cleanDisplay = typeof displayName === 'string' ? displayName.trim() : '';
  const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const rawPhone = typeof phone === 'string' ? phone.trim() : '';
  const cleanPhone = rawPhone ? normalizePhoneNumber(rawPhone) : null;
  const rawPassword = typeof password === 'string' ? password : '';

  if (cleanDisplay.length < 1 || cleanDisplay.length > 40) {
    res.status(400).json({ error: 'Display name must be between 1 and 40 characters.' });
    return;
  }
  if (!/^[a-z0-9_.]{3,24}$/.test(cleanUser)) {
    res.status(400).json({ error: 'Username must be 3–24 characters using letters, numbers, underscores, or dots.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 120) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (rawPhone && !cleanPhone) {
    res.status(400).json({ error: 'Phone number must include country code in international format (e.g. +919876543210).' });
    return;
  }
  if (rawPassword.length < 8 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  const clientIp = getClientIp(req);
  const ipRegLimit = checkOtpRateWindow('register', `ip:${clientIp}`, 15 * 60 * 1000, 10);
  if (!ipRegLimit.allowed) {
    res.status(429).json({
      error: `Too many registration attempts from this network. Please try again in ${ipRegLimit.retryAfterSeconds}s.`,
      retryAfterSeconds: ipRegLimit.retryAfterSeconds,
    });
    return;
  }

  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(cleanUser)) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(cleanEmail)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  if (cleanPhone && db.prepare('SELECT 1 FROM users WHERE phone = ?').get(cleanPhone)) {
    res.status(409).json({ error: 'That phone number is already linked to another account.' });
    return;
  }

  res.json({ ok: true });
});

// Auth: Register (uses Firebase Auth email verification link — no custom domain required; preserves SQLite IDs & hashes)
app.post('/api/auth/register', async (req, res) => {
  try {
    const {
      displayName,
      username,
      email,
      phone,
      password,
      avatarUrl,
      publicKeyJwk,
      rememberMe,
      firebaseIdToken,
    } = req.body ?? {};
    const cleanDisplay = typeof displayName === 'string' ? displayName.trim() : '';
    const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPhone = typeof phone === 'string' ? phone.trim() : '';
    const cleanPhone = rawPhone ? normalizePhoneNumber(rawPhone) : null;
    const rawPassword = typeof password === 'string' ? password : '';
    const shouldRemember = rememberMe !== false;

    if (cleanDisplay.length < 1 || cleanDisplay.length > 40) {
      res.status(400).json({ error: 'Display name must be between 1 and 40 characters.' });
      return;
    }
    if (!/^[a-z0-9_.]{3,24}$/.test(cleanUser)) {
      res.status(400).json({ error: 'Username must be 3–24 characters using letters, numbers, underscores, or dots.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 120) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (rawPhone && !cleanPhone) {
      res.status(400).json({ error: 'Phone number must include country code in international format (e.g. +919876543210).' });
      return;
    }
    if (rawPassword.length < 8 || rawPassword.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const clientIp = getClientIp(req);
    const ipRegLimit = checkOtpRateWindow('register', `ip:${clientIp}`, 15 * 60 * 1000, 10);
    if (!ipRegLimit.allowed) {
      res.status(429).json({
        error: `Too many registration attempts from this network. Please try again in ${ipRegLimit.retryAfterSeconds}s.`,
        retryAfterSeconds: ipRegLimit.retryAfterSeconds,
      });
      return;
    }

    if (typeof firebaseIdToken !== 'string' || !firebaseIdToken.trim()) {
      res.status(400).json({
        error: 'Email verification session token is missing. Please refresh and try creating your account again.',
        code: 'FIREBASE_TOKEN_REQUIRED',
      });
      return;
    }

    let decodedFb: { uid: string; email: string; emailVerified: boolean };
    try {
      decodedFb = await verifyFirebaseIdToken(firebaseIdToken);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to validate email verification session.',
        code: 'FIREBASE_TOKEN_INVALID',
      });
      return;
    }

    if (decodedFb.email !== cleanEmail) {
      res.status(400).json({
        error: 'Verification session email does not match the registration email address.',
        code: 'FIREBASE_EMAIL_MISMATCH',
      });
      return;
    }

    const existingUsername = db.prepare('SELECT 1 FROM users WHERE username = ?').get(cleanUser);
    if (existingUsername) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }
    const existingEmail = db.prepare('SELECT 1 FROM users WHERE email = ?').get(cleanEmail);
    if (existingEmail) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const existingFbUid = db.prepare('SELECT 1 FROM users WHERE firebase_uid = ?').get(decodedFb.uid);
    if (existingFbUid) {
      res.status(409).json({ error: 'This verified identity is already linked to an existing CHATX account.' });
      return;
    }
    if (cleanPhone) {
      const existingPhone = db.prepare('SELECT 1 FROM users WHERE phone = ?').get(cleanPhone);
      if (existingPhone) {
        res.status(409).json({ error: 'That phone number is already linked to another account.' });
        return;
      }
    }

    const chosenAvatar =
      typeof avatarUrl === 'string' && DEFAULT_AVATARS.includes(avatarUrl)
        ? avatarUrl
        : DEFAULT_CHATX_AVATAR;

    const id = crypto.randomUUID();
    const chatxId = generateChatxId();
    const now = new Date().toISOString();
    const recoveryKey = generateRecoveryKey();
    const passwordHash = hashSecret(rawPassword);
    const recoveryHash = hashSecret(recoveryKey);
    const safePubKey = typeof publicKeyJwk === 'string' && publicKeyJwk.length < 2048 ? publicKeyJwk : null;

    const isFounder = cleanEmail === AUTHORIZED_FOUNDER_EMAIL ? 1 : 0;
    const assignedRole = isFounder ? 'super_admin' : 'user';
    const isVerifiedNow = decodedFb.emailVerified ? 1 : 0;
    const verifiedAtNow = decodedFb.emailVerified ? now : null;

    db.prepare(
      `INSERT INTO users (id, chatx_id, username, display_name, email, phone, firebase_uid, password_hash, recovery_hash, avatar_url, bio, show_online_status, friend_request_policy, friends_list_visibility, account_privacy, public_key_jwk, profile_theme, is_founder, role, account_status, email_verified, email_verified_at, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 1, 'everyone', 'everyone', 'public', ?, 'default', ?, ?, 'active', ?, ?, ?, ?)`
    ).run(
      id,
      chatxId,
      cleanUser,
      cleanDisplay,
      cleanEmail,
      cleanPhone,
      decodedFb.uid,
      passwordHash,
      recoveryHash,
      chosenAvatar,
      safePubKey,
      isFounder,
      assignedRole,
      isVerifiedNow,
      verifiedAtNow,
      now,
      now
    );

    recordOtpRateEvent('register', [`ip:${clientIp}`]);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!user) {
      res.status(500).json({ error: 'Account creation could not be completed. Please try again.' });
      return;
    }
    const token = createToken(id);
    createPersistentSession(req, res, id, shouldRemember);
    res.status(201).json({
      token,
      user: sanitizeSelfUser(user),
      recoveryKey,
      otpStatus: null,
    });
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error && err.message ? err.message : 'Unable to create your CHATX account right now. Please try again.',
      });
    }
  }
});

// Auth: Confirm Firebase Email Verification Link and unlock existing SQLite account
app.post('/api/auth/firebase/verify-email', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.userId!;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }

    if (user.email_verified) {
      res.json({
        verified: true,
        message: 'Your email address is already verified.',
        user: sanitizeSelfUser(user),
      });
      return;
    }

    const firebaseIdToken = typeof req.body?.firebaseIdToken === 'string' ? req.body.firebaseIdToken.trim() : '';
    if (!firebaseIdToken) {
      res.status(400).json({
        error: 'Firebase verification token is missing. Please refresh and try again.',
        code: 'FIREBASE_TOKEN_REQUIRED',
      });
      return;
    }

    const decoded = await verifyFirebaseIdToken(firebaseIdToken);
    if (decoded.email !== user.email.trim().toLowerCase()) {
      res.status(403).json({
        error: 'The signed-in verification email does not match your CHATX account email.',
        code: 'FIREBASE_EMAIL_MISMATCH',
      });
      return;
    }

    if (user.firebase_uid && user.firebase_uid !== decoded.uid) {
      res.status(403).json({
        error: 'Verification identity mismatch for this account.',
        code: 'FIREBASE_UID_MISMATCH',
      });
      return;
    }

    const otherOwner = db
      .prepare('SELECT id FROM users WHERE firebase_uid = ? AND id != ?')
      .get(decoded.uid, userId) as { id: string } | undefined;
    if (otherOwner) {
      res.status(409).json({
        error: 'This Firebase identity is already linked to another account.',
        code: 'FIREBASE_UID_CONFLICT',
      });
      return;
    }

    if (!decoded.emailVerified) {
      res.status(400).json({
        error: 'Your email address has not been verified yet. Please click the link sent to your inbox, then tap Continue.',
        code: 'FIREBASE_EMAIL_NOT_VERIFIED',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE users
       SET email_verified = 1,
           email_verified_at = COALESCE(email_verified_at, ?),
           firebase_uid = COALESCE(firebase_uid, ?)
       WHERE id = ?`
    ).run(nowIso, decoded.uid, userId);

    const verifiedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    res.json({
      verified: true,
      message: 'Email verified successfully! Welcome to CHATX.',
      user: sanitizeSelfUser(verifiedUser),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to confirm email verification.',
      code: 'FIREBASE_VERIFY_FAILED',
    });
  }
});

// Auth: Attach Firebase UID to an unverified pre-Firebase account cleanly after password verification
app.post('/api/auth/firebase/link', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.userId!;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }

    const firebaseIdToken = typeof req.body?.firebaseIdToken === 'string' ? req.body.firebaseIdToken.trim() : '';
    const decoded = await verifyFirebaseIdToken(firebaseIdToken);
    if (decoded.email !== user.email.trim().toLowerCase()) {
      res.status(403).json({ error: 'Email mismatch.' });
      return;
    }

    if (!user.firebase_uid) {
      const otherOwner = db
        .prepare('SELECT id FROM users WHERE firebase_uid = ? AND id != ?')
        .get(decoded.uid, userId);
      if (!otherOwner) {
        db.prepare('UPDATE users SET firebase_uid = ? WHERE id = ?').run(decoded.uid, userId);
      }
    }

    if (decoded.emailVerified && !user.email_verified && (!user.firebase_uid || user.firebase_uid === decoded.uid)) {
      const nowIso = new Date().toISOString();
      db.prepare('UPDATE users SET email_verified = 1, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').run(
        nowIso,
        userId
      );
    }

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    res.json({ ok: true, user: sanitizeSelfUser(updated) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to link verification status.' });
  }
});

// Auth: Login
app.post('/api/auth/login', async (req, res) => {
  const { identifier, password, publicKeyJwk, rememberMe, firebaseIdToken } = req.body ?? {};
  const cleanIdent = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
  const rawPassword = typeof password === 'string' ? password : '';
  const shouldRemember = rememberMe !== false;

  if (!cleanIdent || !rawPassword) {
    res.status(400).json({ error: 'Email or username and password are required.' });
    return;
  }

  const user = db
    .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
    .get(cleanIdent, cleanIdent) as UserRow | undefined;

  if (!user) {
    res.status(401).json({ error: 'Invalid credentials. Please check your email/username and password.' });
    return;
  }

  let passwordOk = verifySecret(rawPassword, user.password_hash);

  // If user completed a Firebase email password reset, verify cryptographic Firebase proof matching their linked UID before syncing SQLite hash
  if (!passwordOk && typeof firebaseIdToken === 'string' && firebaseIdToken.trim() && user.firebase_uid) {
    try {
      const decoded = await verifyFirebaseIdToken(firebaseIdToken);
      if (
        decoded.emailVerified &&
        decoded.email === user.email.trim().toLowerCase() &&
        decoded.uid === user.firebase_uid &&
        rawPassword.length >= 8 &&
        rawPassword.length <= 128
      ) {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashSecret(rawPassword), user.id);
        passwordOk = true;
      }
    } catch {
      passwordOk = false;
    }
  }

  if (!passwordOk) {
    res.status(401).json({ error: 'Invalid credentials. Please check your email/username and password.' });
    return;
  }

  if (!isOwnerSuperAdmin(user) && user.account_status === 'suspended') {
    res.status(403).json({ error: 'This account has been suspended by the CHATX Owner.' });
    return;
  }

  const now = new Date().toISOString();
  if (typeof publicKeyJwk === 'string' && publicKeyJwk.length < 2048) {
    db.prepare('UPDATE users SET last_seen_at = ?, public_key_jwk = ? WHERE id = ?').run(now, publicKeyJwk, user.id);
  } else {
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, user.id);
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  const token = createToken(user.id);
  createPersistentSession(req, res, user.id, shouldRemember);
  res.json({ token, user: sanitizeSelfUser(updated) });
});

// Auth: Refresh & restore persistent session via HttpOnly cookie
app.post('/api/auth/refresh', (req, res) => {
  if (!verifyCookieCsrf(req)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const rawCookieToken = cookies[REFRESH_COOKIE_NAME];
  if (!rawCookieToken || rawCookieToken.length < 32) {
    res.status(401).json({ error: 'No active session.' });
    return;
  }

  const tokenHash = hashRefreshToken(rawCookieToken);
  const now = new Date();
  const nowIso = now.toISOString();

  type SessionRow = {
    id: string;
    user_id: string;
    token_hash: string;
    prev_token_hash: string | null;
    prev_grace_until: string | null;
    remember_me: number;
    expires_at: string;
  };

  const session = db
    .prepare(
      `SELECT id, user_id, token_hash, prev_token_hash, prev_grace_until, remember_me, expires_at
       FROM sessions
       WHERE token_hash = ? OR (prev_token_hash = ? AND prev_grace_until > ?)`
    )
    .get(tokenHash, tokenHash, nowIso) as SessionRow | undefined;

  if (!session || session.expires_at <= nowIso) {
    if (session) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    }
    clearRefreshCookie(req, res);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as UserRow | undefined;
  if (!user) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    clearRefreshCookie(req, res);
    res.status(401).json({ error: 'Account no longer exists.' });
    return;
  }
  if (!isOwnerSuperAdmin(user) && user.account_status === 'suspended') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    clearRefreshCookie(req, res);
    res.status(403).json({ error: 'This account has been suspended by the CHATX Owner.' });
    return;
  }

  const publicKeyJwk = req.body?.publicKeyJwk;
  if (typeof publicKeyJwk === 'string' && publicKeyJwk.length < 2048) {
    db.prepare('UPDATE users SET last_seen_at = ?, public_key_jwk = ? WHERE id = ?').run(nowIso, publicKeyJwk, user.id);
  } else {
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso, user.id);
  }

  if (session.token_hash === tokenHash) {
    const nextRaw = crypto.randomBytes(32).toString('hex');
    const nextHash = hashRefreshToken(nextRaw);
    const graceUntil = new Date(now.getTime() + 30_000).toISOString();
    const nextExpiresAt = session.remember_me
      ? new Date(now.getTime() + REFRESH_TTL_MS).toISOString()
      : session.expires_at;

    db.prepare(
      `UPDATE sessions
       SET token_hash = ?, prev_token_hash = ?, prev_grace_until = ?, expires_at = ?, last_used_at = ?
       WHERE id = ?`
    ).run(nextHash, tokenHash, graceUntil, nextExpiresAt, nowIso, session.id);

    setRefreshCookie(req, res, nextRaw, Boolean(session.remember_me));
  } else {
    db.prepare('UPDATE sessions SET last_used_at = ? WHERE id = ?').run(nowIso, session.id);
  }

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  const accessToken = createToken(user.id);
  res.json({ token: accessToken, user: sanitizeSelfUser(freshUser) });
});

// Auth: Manual Logout (revokes persistent session & clears cookie)
app.post('/api/auth/logout', (req, res) => {
  if (!verifyCookieCsrf(req)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const rawCookieToken = cookies[REFRESH_COOKIE_NAME];
  if (rawCookieToken) {
    const tokenHash = hashRefreshToken(rawCookieToken);
    db.prepare('DELETE FROM sessions WHERE token_hash = ? OR prev_token_hash = ?').run(tokenHash, tokenHash);
  }
  clearRefreshCookie(req, res);
  res.json({ ok: true });
});

// Auth: Reset password with verified email + recovery key
app.post('/api/auth/reset-password', (req, res) => {
  const { email, recoveryKey, newPassword } = req.body ?? {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanKey = typeof recoveryKey === 'string' ? recoveryKey.trim().toUpperCase() : '';
  const rawPassword = typeof newPassword === 'string' ? newPassword : '';

  if (!cleanEmail || !cleanKey || rawPassword.length < 8 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Valid email, recovery key, and new password (8+ chars) are required.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as UserRow | undefined;
  if (!user || !verifySecret(cleanKey, user.recovery_hash)) {
    res.status(401).json({ error: 'Email or backup recovery key is invalid.' });
    return;
  }

  const newRecoveryKey = generateRecoveryKey();
  db.prepare('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?').run(
    hashSecret(rawPassword),
    hashSecret(newRecoveryKey),
    user.id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  res.json({ ok: true, newRecoveryKey });
});

// ===================== FORGOT PASSWORD / ACCOUNT RECOVERY =====================

const PASSWORD_RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes single-use reset token
const RECOVERY_CHALLENGE_TTL_MS = 20 * 60 * 1000;

type PasswordResetOtpRow = {
  id: string;
  user_id: string | null;
  channel: 'email' | 'sms';
  contact_hash: string;
  otp_hash: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  resend_available_at: string;
  consumed_at: string | null;
  invalidated_at: string | null;
  created_at: string;
};

type PasswordResetTokenRow = {
  id: string;
  user_id: string;
  token_hash: string;
  otp_id: string | null;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
  created_at: string;
};

function normalizePhoneNumber(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  const withPlus = cleaned.startsWith('00') ? `+${cleaned.slice(2)}` : cleaned;
  if (!/^\+[1-9]\d{6,14}$/.test(withPlus)) return null;
  return withPlus;
}

function validatePasswordStrength(password: string): string | null {
  if (password.length < 8 || password.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character (e.g. !@#$%^&*).';
  }
  return null;
}

function isSmsServiceConfigured(): boolean {
  return false;
}

async function sendRecoveryEmail(toEmail: string, displayName: string, otpCode: string): Promise<void> {
  const cfg = getEmailProviderConfig();
  if (!cfg) {
    throw new Error('Email service is not configured on the server.');
  }

  const safeName = escapeHtml(displayName || 'there');
  const subject = `CHATX Password Reset Code: ${otpCode}`;
  const textBody = [
    `Hi ${displayName || 'there'},`,
    '',
    `Your CHATX 6-digit password reset verification code is: ${otpCode}`,
    '',
    'This code expires in 5 minutes and allows up to 5 attempts.',
    'If you did not request a password reset, you can safely ignore this email — your password has not changed.',
    '',
    '— CHATX Security',
  ].join('\n');

  const htmlBody = `
    <div style="background:#07070A;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#F4F4F7;">
      <div style="max-width:480px;margin:0 auto;background:#101016;border:1px solid rgba(139,92,246,0.28);border-radius:20px;padding:28px;">
        <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#A78BFA;font-weight:700;">CHATX Account Recovery</div>
        <h1 style="font-size:22px;margin:10px 0 8px;color:#FFFFFF;">Password Reset Verification</h1>
        <p style="font-size:14px;line-height:1.6;color:#A1A1AA;margin:0 0 22px;">
          Hi ${safeName}, use the 6-digit recovery code below to verify your identity and set a new CHATX password.
        </p>
        <div style="background:#07070A;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:18px;text-align:center;margin-bottom:20px;">
          <span style="font-family:'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#C4B5FD;">${otpCode}</span>
        </div>
        <p style="font-size:12px;line-height:1.6;color:#A1A1AA;margin:0;">
          • Expires automatically in <strong style="color:#E4E4E7;">5 minutes</strong>.<br/>
          • Maximum <strong style="color:#E4E4E7;">5 incorrect attempts</strong> allowed.<br/>
          • Didn’t request this? Ignore this email — your account stays secure.
        </p>
      </div>
    </div>
  `.trim();

  await deliverEmailMessage({
    to: toEmail,
    subject,
    text: textBody,
    html: htmlBody,
  });
}

function signRecoveryChallengeToken(challengeId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ cid: challengeId, exp: Date.now() + RECOVERY_CHALLENGE_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`pwrec:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyRecoveryChallengeToken(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(`pwrec:${payload}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { cid?: string; exp?: number };
    if (!parsed.cid || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed.cid;
  } catch {
    return null;
  }
}

function hashContactScope(normalizedContact: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(normalizedContact).digest('hex');
}

function serializeRecoveryChallenge(row: PasswordResetOtpRow) {
  const nowIso = new Date().toISOString();
  const lockedByAttempts = row.attempts >= row.max_attempts;
  const expired = Boolean(row.consumed_at) || Boolean(row.invalidated_at) || row.expires_at <= nowIso;
  return {
    channel: row.channel,
    expiresAt: row.expires_at,
    resendAvailableAt: row.resend_available_at,
    attemptsUsed: row.attempts,
    attemptsRemaining: Math.max(0, row.max_attempts - row.attempts),
    maxAttempts: row.max_attempts,
    lockedByAttempts,
    expired,
  };
}

function checkRecoveryRateWindow(action: string, scopeKey: string, windowMs: number, maxCount: number): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const sinceIso = new Date(Date.now() - windowMs).toISOString();
  const rows = db
    .prepare(
      `SELECT created_at FROM otp_rate_events
       WHERE action = ? AND scope_key = ? AND created_at > ?
       ORDER BY created_at ASC`
    )
    .all(action, scopeKey, sinceIso) as { created_at: string }[];

  if (rows.length >= maxCount) {
    const oldestMs = new Date(rows[0].created_at).getTime();
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestMs + windowMs - Date.now()) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function recordRecoveryRateEvent(action: string, scopeKeys: string[]) {
  const nowIso = new Date().toISOString();
  const stmt = db.prepare('INSERT INTO otp_rate_events (id, action, scope_key, created_at) VALUES (?, ?, ?, ?)');
  for (const key of scopeKeys) {
    stmt.run(crypto.randomUUID(), action, key, nowIso);
  }
}

// Recovery: Global delivery channel capabilities (never leaks user existence)
app.get('/api/auth/recovery/capabilities', (_req, res) => {
  res.json({
    emailAvailable: !FIREBASE_PROJECT_ID && isEmailServiceConfigured(),
    firebaseEmailResetAvailable: Boolean(FIREBASE_PROJECT_ID),
    smsAvailable: isSmsServiceConfigured(),
  });
});

// Recovery Step 1: Request 6-digit recovery OTP (anti-enumeration + registered contact only)
app.post('/api/auth/recovery/request', async (req, res) => {
  const rawContact = typeof req.body?.contact === 'string' ? req.body.contact.trim() : '';
  const requestedChannel = req.body?.channel === 'sms' ? 'sms' : 'email';

  const isEmailInput = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawContact.toLowerCase()) && rawContact.length <= 120;
  const normalizedPhone = !isEmailInput ? normalizePhoneNumber(rawContact) : null;

  if (!isEmailInput && !normalizedPhone) {
    res.status(400).json({ error: 'Please enter a valid email address or international phone number (e.g. +919876543210).' });
    return;
  }

  if (requestedChannel === 'sms' && !isSmsServiceConfigured()) {
    res.status(422).json({ error: 'SMS recovery is not configured on the server yet. Please choose Email OTP.' });
    return;
  }
  if (requestedChannel === 'email' && (FIREBASE_PROJECT_ID || !isEmailServiceConfigured())) {
    res.status(422).json({ error: 'Use Firebase email password reset instead of legacy email OTP.' });
    return;
  }

  const normalizedContact = isEmailInput ? rawContact.toLowerCase() : normalizedPhone!;
  const contactHash = hashContactScope(normalizedContact);
  const clientIp = getClientIp(req);

  const ipLimit = checkRecoveryRateWindow('pw_send', `ip:${clientIp}`, 15 * 60 * 1000, 10);
  const contactLimit = checkRecoveryRateWindow('pw_send', `contact:${contactHash}`, 15 * 60 * 1000, 5);
  if (!ipLimit.allowed || !contactLimit.allowed) {
    const waitSecs = Math.max(ipLimit.retryAfterSeconds, contactLimit.retryAfterSeconds);
    res.status(429).json({
      error: `Too many password recovery requests. Please try again in ${waitSecs}s.`,
      code: 'RECOVERY_RATE_LIMITED',
      retryAfterSeconds: waitSecs,
    });
    return;
  }

  // Enforce 60s cooldown uniformly by contact hash (prevents enumeration via cooldown probing)
  const latestByContact = db
    .prepare('SELECT resend_available_at FROM password_reset_otps WHERE contact_hash = ? ORDER BY created_at DESC LIMIT 1')
    .get(contactHash) as { resend_available_at: string } | undefined;

  const nowMs = Date.now();
  if (latestByContact) {
    const cooldownMs = new Date(latestByContact.resend_available_at).getTime();
    if (cooldownMs > nowMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - nowMs) / 1000));
      res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting another recovery code.`,
        code: 'OTP_COOLDOWN',
        retryAfterSeconds,
      });
      return;
    }
  }

  // Look up user strictly by registered email or registered phone
  const matchedUser = (
    isEmailInput
      ? db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedContact)
      : db.prepare('SELECT * FROM users WHERE phone = ?').get(normalizedContact)
  ) as UserRow | undefined;

  const isSuspended = matchedUser && !isOwnerSuperAdmin(matchedUser) && matchedUser.account_status === 'suspended';
  const targetDestination =
    matchedUser && !isSuspended
      ? requestedChannel === 'email'
        ? matchedUser.email
        : matchedUser.phone
      : null;

  const challengeId = crypto.randomUUID();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const resendAvailableAt = new Date(nowMs + OTP_RESEND_COOLDOWN_MS).toISOString();

  // Only generate & deliver an OTP if the contact belongs to an active registered account with that channel
  if (matchedUser && targetDestination) {
    const otpCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const otpHash = hashSecret(otpCode);

    db.transaction(() => {
      db.prepare(
        'UPDATE password_reset_otps SET invalidated_at = ? WHERE user_id = ? AND consumed_at IS NULL AND invalidated_at IS NULL'
      ).run(nowIso, matchedUser.id);

      db.prepare(
        `INSERT INTO password_reset_otps (id, user_id, channel, contact_hash, otp_hash, attempts, max_attempts, expires_at, resend_available_at, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(challengeId, matchedUser.id, requestedChannel, contactHash, otpHash, OTP_MAX_ATTEMPTS, expiresAt, resendAvailableAt, nowIso);
    })();

    try {
      await sendRecoveryEmail(targetDestination, matchedUser.display_name, otpCode);
    } catch (err) {
      console.error('[CHATX Recovery] OTP delivery failed:', err instanceof Error ? err.message : String(err));
      db.prepare('DELETE FROM password_reset_otps WHERE id = ?').run(challengeId);
      res.status(500).json({
        error:
          err instanceof Error
            ? `Unable to deliver recovery code (${err.message}). Please try again.`
            : 'Unable to deliver recovery code right now. Please try again.',
      });
      return;
    }
  } else {
    // Non-matching / unregistered contact: never send OTP; create dummy challenge with unreachable secret for anti-enumeration parity
    const dummySecret = crypto.randomBytes(32).toString('hex');
    const dummyHash = hashSecret(dummySecret);
    db.prepare(
      `INSERT INTO password_reset_otps (id, user_id, channel, contact_hash, otp_hash, attempts, max_attempts, expires_at, resend_available_at, created_at)
       VALUES (?, NULL, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(challengeId, requestedChannel, contactHash, dummyHash, OTP_MAX_ATTEMPTS, expiresAt, resendAvailableAt, nowIso);
  }

  recordRecoveryRateEvent('pw_send', [`ip:${clientIp}`, `contact:${contactHash}`]);
  const storedRow = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(challengeId) as PasswordResetOtpRow;

  res.json({
    ok: true,
    challengeToken: signRecoveryChallengeToken(challengeId),
    challenge: serializeRecoveryChallenge(storedRow),
    message: `If an account is registered with that contact, a 6-digit recovery code has been sent via ${
      requestedChannel === 'sms' ? 'SMS' : 'Email'
    }.`,
  });
});

// Recovery Step 2A: Resend 6-digit OTP (60s cooldown, anti-enumeration, registered contact only)
app.post('/api/auth/recovery/resend', async (req, res) => {
  const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
  const prevChallengeId = verifyRecoveryChallengeToken(challengeToken);
  if (!prevChallengeId) {
    res.status(400).json({ error: 'Recovery session expired. Please start account recovery again.', code: 'CHALLENGE_INVALID' });
    return;
  }

  const prevRow = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(prevChallengeId) as
    | PasswordResetOtpRow
    | undefined;
  if (!prevRow) {
    res.status(400).json({ error: 'Recovery session not found. Please start again.', code: 'CHALLENGE_INVALID' });
    return;
  }

  const channel = prevRow.channel;
  if (channel === 'sms' && !isSmsServiceConfigured()) {
    res.status(422).json({ error: 'SMS recovery is not configured on the server.' });
    return;
  }
  if (channel === 'email' && (FIREBASE_PROJECT_ID || !isEmailServiceConfigured())) {
    res.status(422).json({ error: 'Use Firebase email password reset instead of legacy email OTP.' });
    return;
  }

  const nowMs = Date.now();
  const cooldownMs = new Date(prevRow.resend_available_at).getTime();
  if (cooldownMs > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - nowMs) / 1000));
    res.status(429).json({
      error: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
      code: 'OTP_COOLDOWN',
      retryAfterSeconds,
      challenge: serializeRecoveryChallenge(prevRow),
    });
    return;
  }

  const clientIp = getClientIp(req);
  const ipLimit = checkRecoveryRateWindow('pw_send', `ip:${clientIp}`, 15 * 60 * 1000, 10);
  const contactLimit = checkRecoveryRateWindow('pw_send', `contact:${prevRow.contact_hash}`, 15 * 60 * 1000, 5);
  if (!ipLimit.allowed || !contactLimit.allowed) {
    const waitSecs = Math.max(ipLimit.retryAfterSeconds, contactLimit.retryAfterSeconds);
    res.status(429).json({
      error: `Too many OTP resend requests. Please try again in ${waitSecs}s.`,
      code: 'RECOVERY_RATE_LIMITED',
      retryAfterSeconds: waitSecs,
      challenge: serializeRecoveryChallenge(prevRow),
    });
    return;
  }

  const nextId = crypto.randomUUID();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const resendAvailableAt = new Date(nowMs + OTP_RESEND_COOLDOWN_MS).toISOString();

  const user = prevRow.user_id
    ? (db.prepare('SELECT * FROM users WHERE id = ?').get(prevRow.user_id) as UserRow | undefined)
    : undefined;
  const isSuspended = user && !isOwnerSuperAdmin(user) && user.account_status === 'suspended';
  const targetDestination =
    user && !isSuspended ? (channel === 'email' ? user.email : user.phone) : null;

  if (user && targetDestination) {
    const otpCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const otpHash = hashSecret(otpCode);

    db.transaction(() => {
      db.prepare(
        'UPDATE password_reset_otps SET invalidated_at = ? WHERE user_id = ? AND consumed_at IS NULL AND invalidated_at IS NULL'
      ).run(nowIso, user.id);

      db.prepare(
        `INSERT INTO password_reset_otps (id, user_id, channel, contact_hash, otp_hash, attempts, max_attempts, expires_at, resend_available_at, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(nextId, user.id, channel, prevRow.contact_hash, otpHash, OTP_MAX_ATTEMPTS, expiresAt, resendAvailableAt, nowIso);
    })();

    try {
      await sendRecoveryEmail(targetDestination, user.display_name, otpCode);
    } catch (err) {
      console.error('[CHATX Recovery] OTP resend failed:', err instanceof Error ? err.message : String(err));
      db.prepare('DELETE FROM password_reset_otps WHERE id = ?').run(nextId);
      res.status(500).json({
        error:
          err instanceof Error
            ? `Failed to resend verification code (${err.message}). Please try again.`
            : 'Failed to resend verification code right now.',
      });
      return;
    }
  } else {
    const dummyHash = hashSecret(crypto.randomBytes(32).toString('hex'));
    db.transaction(() => {
      db.prepare('UPDATE password_reset_otps SET invalidated_at = ? WHERE id = ? AND invalidated_at IS NULL').run(
        nowIso,
        prevRow.id
      );
      db.prepare(
        `INSERT INTO password_reset_otps (id, user_id, channel, contact_hash, otp_hash, attempts, max_attempts, expires_at, resend_available_at, created_at)
         VALUES (?, NULL, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(nextId, channel, prevRow.contact_hash, dummyHash, OTP_MAX_ATTEMPTS, expiresAt, resendAvailableAt, nowIso);
    })();
  }

  recordRecoveryRateEvent('pw_send', [`ip:${clientIp}`, `contact:${prevRow.contact_hash}`]);
  const nextRow = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(nextId) as PasswordResetOtpRow;

  res.json({
    ok: true,
    challengeToken: signRecoveryChallengeToken(nextId),
    challenge: serializeRecoveryChallenge(nextRow),
    message: `If an account matches that contact, a new 6-digit code has been sent via ${
      channel === 'sms' ? 'SMS' : 'Email'
    }.`,
  });
});

// Recovery Step 2B: Verify 6-digit OTP and issue single-use, time-limited reset token
app.post('/api/auth/recovery/verify-otp', (req, res) => {
  const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  const challengeId = verifyRecoveryChallengeToken(challengeToken);
  if (!challengeId) {
    res.status(400).json({ error: 'Recovery session expired. Please request a new code.', code: 'CHALLENGE_INVALID' });
    return;
  }

  if (!/^\d{6}$/.test(rawCode)) {
    res.status(400).json({ error: 'Please enter a valid 6-digit verification code.', code: 'OTP_FORMAT_INVALID' });
    return;
  }

  const clientIp = getClientIp(req);
  const ipVerifyLimit = checkRecoveryRateWindow('pw_verify', `ip:${clientIp}`, 15 * 60 * 1000, 25);
  const challengeVerifyLimit = checkRecoveryRateWindow('pw_verify', `cid:${challengeId}`, 15 * 60 * 1000, 10);
  if (!ipVerifyLimit.allowed || !challengeVerifyLimit.allowed) {
    const waitSecs = Math.max(ipVerifyLimit.retryAfterSeconds, challengeVerifyLimit.retryAfterSeconds);
    res.status(429).json({
      error: `Too many verification attempts. Please wait ${waitSecs}s.`,
      code: 'RECOVERY_RATE_LIMITED',
      retryAfterSeconds: waitSecs,
    });
    return;
  }

  recordRecoveryRateEvent('pw_verify', [`ip:${clientIp}`, `cid:${challengeId}`]);

  const outcome = db.transaction((): {
    ok: boolean;
    httpStatus: number;
    code?: string;
    error?: string;
    resetToken?: string;
    row?: PasswordResetOtpRow;
  } => {
    const row = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(challengeId) as
      | PasswordResetOtpRow
      | undefined;

    if (!row || row.consumed_at || row.invalidated_at) {
      if (row && row.attempts >= row.max_attempts) {
        return {
          ok: false,
          httpStatus: 429,
          code: 'OTP_MAX_ATTEMPTS',
          error: 'Maximum of 5 incorrect attempts reached. Please request a new 6-digit code.',
          row,
        };
      }
      return {
        ok: false,
        httpStatus: 400,
        code: 'OTP_EXPIRED',
        error: 'This verification code is no longer active. Please request a new 6-digit code.',
        row,
      };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (row.expires_at <= nowIso) {
      db.prepare('UPDATE password_reset_otps SET invalidated_at = ? WHERE id = ?').run(nowIso, row.id);
      const updated = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(row.id) as PasswordResetOtpRow;
      return {
        ok: false,
        httpStatus: 400,
        code: 'OTP_EXPIRED',
        error: 'This verification code has expired after 5 minutes. Please request a new code.',
        row: updated,
      };
    }

    if (row.attempts >= row.max_attempts) {
      db.prepare('UPDATE password_reset_otps SET invalidated_at = ? WHERE id = ?').run(nowIso, row.id);
      const updated = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(row.id) as PasswordResetOtpRow;
      return {
        ok: false,
        httpStatus: 429,
        code: 'OTP_MAX_ATTEMPTS',
        error: 'Maximum of 5 incorrect attempts reached. Please request a new 6-digit code.',
        row: updated,
      };
    }

    const matched = row.user_id !== null && verifySecret(rawCode, row.otp_hash);
    if (!matched) {
      const nextAttempts = row.attempts + 1;
      const locked = nextAttempts >= row.max_attempts;
      db.prepare(
        `UPDATE password_reset_otps
         SET attempts = ?, invalidated_at = CASE WHEN ? THEN ? ELSE invalidated_at END
         WHERE id = ?`
      ).run(nextAttempts, locked ? 1 : 0, nowIso, row.id);

      const updated = db.prepare('SELECT * FROM password_reset_otps WHERE id = ?').get(row.id) as PasswordResetOtpRow;
      const remaining = Math.max(0, row.max_attempts - nextAttempts);

      return {
        ok: false,
        httpStatus: locked ? 429 : 400,
        code: locked ? 'OTP_MAX_ATTEMPTS' : 'OTP_INVALID',
        error: locked
          ? 'Maximum of 5 incorrect attempts reached. Please request a new 6-digit code.'
          : `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        row: updated,
      };
    }

    // Valid OTP for a real registered account: consume OTP & issue single-use time-limited reset token
    db.prepare('UPDATE password_reset_otps SET consumed_at = ? WHERE id = ?').run(nowIso, row.id);
    db.prepare(
      'UPDATE password_reset_tokens SET invalidated_at = ? WHERE user_id = ? AND used_at IS NULL AND invalidated_at IS NULL'
    ).run(nowIso, row.user_id);

    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashRefreshToken(rawResetToken);
    const tokenExpiresAt = new Date(nowMs + PASSWORD_RESET_TOKEN_TTL_MS).toISOString();

    db.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, otp_id, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), row.user_id, tokenHash, row.id, tokenExpiresAt, nowIso);

    return { ok: true, httpStatus: 200, resetToken: rawResetToken };
  })();

  if (!outcome.ok) {
    res.status(outcome.httpStatus).json({
      error: outcome.error,
      code: outcome.code,
      ...(outcome.row ? { challenge: serializeRecoveryChallenge(outcome.row) } : {}),
    });
    return;
  }

  res.json({
    verified: true,
    resetToken: outcome.resetToken,
    expiresInSeconds: Math.floor(PASSWORD_RESET_TOKEN_TTL_MS / 1000),
    message: 'Verification successful. Please create your new password.',
  });
});

// Recovery Step 3: Update password using verified single-use reset token (invalidates token & sessions)
app.post('/api/auth/recovery/reset-password', (req, res) => {
  const { resetToken, newPassword, confirmPassword } = req.body ?? {};
  const cleanToken = typeof resetToken === 'string' ? resetToken.trim() : '';
  const rawNew = typeof newPassword === 'string' ? newPassword : '';
  const rawConfirm = typeof confirmPassword === 'string' ? confirmPassword : '';

  if (!cleanToken || cleanToken.length < 32) {
    res.status(400).json({ error: 'Invalid or missing password reset session. Please verify again.', code: 'RESET_TOKEN_INVALID' });
    return;
  }

  if (rawNew !== rawConfirm) {
    res.status(400).json({ error: 'Passwords do not match. Please enter the same password in both fields.' });
    return;
  }

  const strengthError = validatePasswordStrength(rawNew);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const tokenHash = hashRefreshToken(cleanToken);
  const nowIso = new Date().toISOString();

  const result = db.transaction((): { ok: boolean; status: number; error?: string } => {
    const tokenRow = db
      .prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?')
      .get(tokenHash) as PasswordResetTokenRow | undefined;

    if (!tokenRow || tokenRow.used_at || tokenRow.invalidated_at) {
      return {
        ok: false,
        status: 400,
        error: 'This password reset link or session has already been used or invalidated. Please verify again.',
      };
    }

    if (tokenRow.expires_at <= nowIso) {
      db.prepare('UPDATE password_reset_tokens SET invalidated_at = ? WHERE id = ?').run(nowIso, tokenRow.id);
      return {
        ok: false,
        status: 400,
        error: 'Your password reset session has expired. Please request a new verification code.',
      };
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(tokenRow.user_id) as UserRow | undefined;
    if (!userRow) {
      return { ok: false, status: 404, error: 'Account no longer exists.' };
    }

    // Consume this token atomically
    const consumeRes = db
      .prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL')
      .run(nowIso, tokenRow.id);
    if (consumeRes.changes !== 1) {
      return { ok: false, status: 409, error: 'Reset token was already consumed.' };
    }

    // Invalidate all other reset tokens & pending recovery OTPs for this user
    db.prepare(
      'UPDATE password_reset_tokens SET invalidated_at = ? WHERE user_id = ? AND id != ? AND used_at IS NULL AND invalidated_at IS NULL'
    ).run(nowIso, userRow.id, tokenRow.id);
    db.prepare(
      'UPDATE password_reset_otps SET invalidated_at = ? WHERE user_id = ? AND consumed_at IS NULL AND invalidated_at IS NULL'
    ).run(nowIso, userRow.id);

    // Hash new password via scrypt (CHATX's password hashing function) and update existing user account only
    const newPasswordHash = hashSecret(rawNew);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newPasswordHash, userRow.id);

    // Revoke existing refresh sessions so all devices re-authenticate with the new password
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);
    return { ok: true, status: 200 };
  })();

  if (!result.ok) {
    res.status(result.status).json({ error: result.error, code: 'RESET_TOKEN_INVALID' });
    return;
  }

  res.json({
    ok: true,
    message: 'Your password has been updated successfully. Please sign in with your new password.',
  });
});

// Auth: Get current user
app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as UserRow;
  res.json({ user: sanitizeSelfUser(user) });
});

// Auth OTP: Get current email verification OTP status
app.get('/api/auth/otp/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as UserRow;
  if (user.email_verified) {
    res.json({ verified: true, otpStatus: null });
    return;
  }
  const latest = db
    .prepare('SELECT * FROM email_otps WHERE user_id = ? AND email = ? ORDER BY created_at DESC LIMIT 1')
    .get(user.id, user.email) as EmailOtpRow | undefined;

  res.json({
    verified: false,
    otpStatus: serializeOtpStatus(latest, user.email),
  });
});

// Auth OTP: Verify 6-digit email OTP (5-min expiry, max 5 attempts, rate-limited)
app.post('/api/auth/otp/verify', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  if (user.email_verified) {
    res.json({
      verified: true,
      message: 'Your email address is already verified.',
      user: sanitizeSelfUser(user),
    });
    return;
  }

  const clientIp = getClientIp(req);
  const userVerifyLimit = checkOtpRateWindow('verify', `user:${userId}`, 15 * 60 * 1000, 15);
  const ipVerifyLimit = checkOtpRateWindow('verify', `ip:${clientIp}`, 15 * 60 * 1000, 30);
  if (!userVerifyLimit.allowed || !ipVerifyLimit.allowed) {
    const waitSecs = Math.max(userVerifyLimit.retryAfterSeconds, ipVerifyLimit.retryAfterSeconds);
    res.status(429).json({
      error: `Too many verification attempts. Please wait ${waitSecs}s before trying again.`,
      code: 'OTP_RATE_LIMITED',
      retryAfterSeconds: waitSecs,
    });
    return;
  }

  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!/^\d{6}$/.test(rawCode)) {
    res.status(400).json({
      error: 'Please enter a valid 6-digit verification code.',
      code: 'OTP_FORMAT_INVALID',
    });
    return;
  }

  recordOtpRateEvent('verify', [`user:${userId}`, `ip:${clientIp}`]);

  const outcome = db.transaction((): {
    ok: boolean;
    httpStatus: number;
    code?: string;
    error?: string;
    otpRow?: EmailOtpRow;
  } => {
    const activeOtp = db
      .prepare(
        `SELECT * FROM email_otps
         WHERE user_id = ? AND email = ? AND consumed_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(userId, user.email) as EmailOtpRow | undefined;

    if (!activeOtp) {
      const latestAny = db
        .prepare('SELECT * FROM email_otps WHERE user_id = ? AND email = ? ORDER BY created_at DESC LIMIT 1')
        .get(userId, user.email) as EmailOtpRow | undefined;

      if (latestAny && latestAny.attempts >= latestAny.max_attempts) {
        return {
          ok: false,
          httpStatus: 429,
          code: 'OTP_MAX_ATTEMPTS',
          error: 'Maximum of 5 incorrect attempts reached. Please request a new 6-digit verification code.',
          otpRow: latestAny,
        };
      }
      return {
        ok: false,
        httpStatus: 400,
        code: 'OTP_MISSING',
        error: 'No active verification code found. Please click Resend to receive a new 6-digit code.',
        otpRow: latestAny,
      };
    }

    const nowIso = new Date().toISOString();
    if (activeOtp.expires_at <= nowIso) {
      db.prepare('UPDATE email_otps SET invalidated_at = ? WHERE id = ?').run(nowIso, activeOtp.id);
      const updatedOtp = db.prepare('SELECT * FROM email_otps WHERE id = ?').get(activeOtp.id) as EmailOtpRow;
      return {
        ok: false,
        httpStatus: 400,
        code: 'OTP_EXPIRED',
        error: 'This verification code has expired after 5 minutes. Please request a new code.',
        otpRow: updatedOtp,
      };
    }

    if (activeOtp.attempts >= activeOtp.max_attempts) {
      db.prepare('UPDATE email_otps SET invalidated_at = ? WHERE id = ?').run(nowIso, activeOtp.id);
      const updatedOtp = db.prepare('SELECT * FROM email_otps WHERE id = ?').get(activeOtp.id) as EmailOtpRow;
      return {
        ok: false,
        httpStatus: 429,
        code: 'OTP_MAX_ATTEMPTS',
        error: 'Maximum of 5 incorrect attempts reached. Please request a new 6-digit verification code.',
        otpRow: updatedOtp,
      };
    }

    const matched = verifySecret(rawCode, activeOtp.otp_hash);
    if (!matched) {
      const nextAttempts = activeOtp.attempts + 1;
      const locked = nextAttempts >= activeOtp.max_attempts;
      db.prepare(
        `UPDATE email_otps
         SET attempts = ?, invalidated_at = CASE WHEN ? THEN ? ELSE invalidated_at END
         WHERE id = ?`
      ).run(nextAttempts, locked ? 1 : 0, nowIso, activeOtp.id);

      const updatedOtp = db.prepare('SELECT * FROM email_otps WHERE id = ?').get(activeOtp.id) as EmailOtpRow;
      const remaining = Math.max(0, activeOtp.max_attempts - nextAttempts);

      return {
        ok: false,
        httpStatus: locked ? 429 : 400,
        code: locked ? 'OTP_MAX_ATTEMPTS' : 'OTP_INVALID',
        error: locked
          ? 'Maximum of 5 incorrect attempts reached. This code is now locked—please request a new verification code.'
          : `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        otpRow: updatedOtp,
      };
    }

    db.prepare('UPDATE email_otps SET consumed_at = ? WHERE id = ?').run(nowIso, activeOtp.id);
    db.prepare(
      'UPDATE email_otps SET invalidated_at = ? WHERE user_id = ? AND id != ? AND consumed_at IS NULL AND invalidated_at IS NULL'
    ).run(nowIso, userId, activeOtp.id);
    db.prepare('UPDATE users SET email_verified = 1, email_verified_at = ? WHERE id = ?').run(nowIso, userId);

    return { ok: true, httpStatus: 200 };
  })();

  if (!outcome.ok) {
    res.status(outcome.httpStatus).json({
      error: outcome.error,
      code: outcome.code,
      otpStatus: serializeOtpStatus(outcome.otpRow, user.email),
    });
    return;
  }

  const verifiedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  res.json({
    verified: true,
    message: 'Email verified successfully! Welcome to CHATX.',
    user: sanitizeSelfUser(verifiedUser),
  });
});

// Auth OTP: Resend 6-digit email OTP (60s cooldown + rate limit)
app.post('/api/auth/otp/resend', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
  const userId = req.userId!;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }
  if (user.email_verified) {
    res.status(400).json({ error: 'Your email address is already verified.' });
    return;
  }

  if (FIREBASE_PROJECT_ID) {
    res.status(422).json({
      error: 'Email verification now uses Firebase verification links. Please use the Resend Verification Link button on the verification screen.',
      code: 'USE_FIREBASE_VERIFICATION',
    });
    return;
  }

  if (!isEmailServiceConfigured()) {
    res.status(422).json({
      error: 'Email verification service is not configured on the server yet.',
      code: 'EMAIL_SERVICE_UNCONFIGURED',
    });
    return;
  }

  const latest = db
    .prepare('SELECT * FROM email_otps WHERE user_id = ? AND email = ? ORDER BY created_at DESC LIMIT 1')
    .get(userId, user.email) as EmailOtpRow | undefined;

  const nowMs = Date.now();
  if (latest && latest.resend_available_at) {
    const cooldownEndMs = new Date(latest.resend_available_at).getTime();
    if (cooldownEndMs > nowMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownEndMs - nowMs) / 1000));
      res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
        code: 'OTP_COOLDOWN',
        retryAfterSeconds,
        otpStatus: serializeOtpStatus(latest, user.email),
      });
      return;
    }
  }

  const clientIp = getClientIp(req);
  const userShortLimit = checkOtpRateWindow('send', `user:${userId}`, 15 * 60 * 1000, 5);
  const userDailyLimit = checkOtpRateWindow('send', `user:${userId}`, 24 * 60 * 60 * 1000, 10);
  const emailShortLimit = checkOtpRateWindow('send', `email:${user.email}`, 15 * 60 * 1000, 5);
  const ipShortLimit = checkOtpRateWindow('send', `ip:${clientIp}`, 15 * 60 * 1000, 15);

  if (!userShortLimit.allowed || !userDailyLimit.allowed || !emailShortLimit.allowed || !ipShortLimit.allowed) {
    const retryAfterSeconds = Math.max(
      userShortLimit.retryAfterSeconds,
      userDailyLimit.retryAfterSeconds,
      emailShortLimit.retryAfterSeconds,
      ipShortLimit.retryAfterSeconds
    );
    res.status(429).json({
      error: `OTP request limit reached to prevent abuse. Please try again in ${retryAfterSeconds}s.`,
      code: 'OTP_RATE_LIMITED',
      retryAfterSeconds,
      otpStatus: serializeOtpStatus(latest, user.email),
    });
    return;
  }

  const { row: newOtpRow, otpCode } = createEmailOtpChallenge(userId, user.email);
  try {
    await sendOtpEmail(user.email, user.display_name, otpCode);
  } catch (err) {
    // Do not lock user into a 60s cooldown if outbound email failed
    console.error('[CHATX Auth] OTP resend email failed:', err instanceof Error ? err.message : String(err));
    db.prepare('DELETE FROM email_otps WHERE id = ?').run(newOtpRow.id);
    res.status(500).json({
      error:
        err instanceof Error
          ? `Failed to send verification email (${err.message}). Please try again.`
          : 'Failed to send verification email right now. Please try again.',
      code: 'OTP_EMAIL_SEND_FAILED',
    });
    return;
  }

  recordOtpRateEvent('send', [`user:${userId}`, `email:${user.email}`, `ip:${clientIp}`]);
  res.json({
    ok: true,
    message: `A new 6-digit verification code has been sent to ${maskEmailAddress(user.email)}.`,
    otpStatus: serializeOtpStatus(newOtpRow, user.email),
  });
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error && err.message ? err.message : 'Unable to resend verification code right now. Please try again.',
      });
    }
  }
});

// Profile: Update profile & privacy settings
app.patch('/api/profile', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  const {
    displayName,
    username,
    bio,
    phone,
    avatarUrl,
    showOnlineStatus,
    friendRequestPolicy,
    friendsListVisibility,
    accountPrivacy,
    publicKeyJwk,
    profileTheme,
  } = req.body ?? {};

  let nextDisplay = current.display_name;
  if (typeof displayName === 'string') {
    const trimmed = displayName.trim();
    if (trimmed.length < 1 || trimmed.length > 40) {
      res.status(400).json({ error: 'Display name must be 1–40 characters.' });
      return;
    }
    nextDisplay = trimmed;
  }

  let nextUsername = current.username;
  if (typeof username === 'string') {
    const clean = username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,24}$/.test(clean)) {
      res.status(400).json({ error: 'Username must be 3–24 characters (a-z, 0-9, _, .).' });
      return;
    }
    if (clean !== current.username) {
      const taken = db.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').get(clean, userId);
      if (taken) {
        res.status(409).json({ error: 'That username is already taken.' });
        return;
      }
      nextUsername = clean;
    }
  }

  let nextBio = current.bio;
  if (typeof bio === 'string') {
    if (bio.trim().length > 160) {
      res.status(400).json({ error: 'Bio cannot exceed 160 characters.' });
      return;
    }
    nextBio = bio.trim();
  }

  let nextAvatar = current.avatar_url;
  if (typeof avatarUrl === 'string') {
    const isAllowedPreset = DEFAULT_AVATARS.includes(avatarUrl);
    const isOwnStoredAvatar = avatarUrl === current.avatar_url;
    if (!isAllowedPreset && !isOwnStoredAvatar) {
      res.status(400).json({ error: 'Invalid avatar reference.' });
      return;
    }
    if (isAllowedPreset && current.avatar_url !== avatarUrl) {
      deleteOldCustomAvatar(current.avatar_url);
    }
    nextAvatar = avatarUrl;
  }

  const verification = getVerificationState(current);
  let nextTheme = verification.isVerified ? current.profile_theme : 'default';
  if (typeof profileTheme === 'string') {
    if (!ALLOWED_PROFILE_THEMES.includes(profileTheme as (typeof ALLOWED_PROFILE_THEMES)[number])) {
      res.status(400).json({ error: 'Invalid profile theme.' });
      return;
    }
    if (profileTheme !== 'default' && !verification.isVerified) {
      res.status(403).json({ error: 'Exclusive profile themes require CHATX Premium verification.' });
      return;
    }
    nextTheme = profileTheme;
  }

  const nextShowOnline =
    typeof showOnlineStatus === 'boolean' ? (showOnlineStatus ? 1 : 0) : current.show_online_status;
  const nextPolicy =
    friendRequestPolicy === 'everyone' || friendRequestPolicy === 'nobody'
      ? friendRequestPolicy
      : current.friend_request_policy;
  const nextFriendsVisibility =
    friendsListVisibility === 'everyone' ||
    friendsListVisibility === 'friends' ||
    friendsListVisibility === 'nobody'
      ? friendsListVisibility
      : getFriendsListVisibility(current);
  const nextAccountPrivacy =
    accountPrivacy === 'public' || accountPrivacy === 'private' ? accountPrivacy : getAccountPrivacy(current);
  const nextPubKey =
    typeof publicKeyJwk === 'string' && publicKeyJwk.length < 2048 ? publicKeyJwk : current.public_key_jwk;

  let nextPhone: string | null = current.phone ?? null;
  if (phone !== undefined) {
    if (phone === null || (typeof phone === 'string' && phone.trim() === '')) {
      nextPhone = null;
    } else if (typeof phone === 'string') {
      const normalized = normalizePhoneNumber(phone);
      if (!normalized) {
        res.status(400).json({ error: 'Recovery phone number must be in international format (e.g. +919876543210).' });
        return;
      }
      if (normalized !== current.phone) {
        const phoneTaken = db.prepare('SELECT 1 FROM users WHERE phone = ? AND id != ?').get(normalized, userId);
        if (phoneTaken) {
          res.status(409).json({ error: 'That phone number is already linked to another account.' });
          return;
        }
      }
      nextPhone = normalized;
    }
  }

  db.prepare(
    `UPDATE users SET display_name = ?, username = ?, bio = ?, phone = ?, avatar_url = ?, show_online_status = ?, friend_request_policy = ?, friends_list_visibility = ?, account_privacy = ?, public_key_jwk = ?, profile_theme = ?
     WHERE id = ?`
  ).run(
    nextDisplay,
    nextUsername,
    nextBio,
    nextPhone,
    nextAvatar,
    nextShowOnline,
    nextPolicy,
    nextFriendsVisibility,
    nextAccountPrivacy,
    nextPubKey,
    nextTheme,
    userId
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  broadcastPresenceToFriends(userId);
  broadcastProfileToFriends(updated);
  res.json({ user: sanitizeSelfUser(updated) });
});

// Premium: Get plans, gateway & UPI availability, subscription status & payment history
app.get('/api/premium/status', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  const { keyId, keySecret } = getRazorpayCredentials();
  const payments = db
    .prepare(
      `SELECT id, user_id, order_reference, plan, amount_paise, currency, payment_method, upi_id, receiver_name,
              gateway_provider, gateway_order_id, gateway_payment_id, status, review_note, created_at, verified_at
       FROM payment_orders
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 15`
    )
    .all(userId) as PaymentOrderRow[];

  res.json({
    plans: [PREMIUM_PLANS.monthly, PREMIUM_PLANS.yearly],
    gatewayConfigured: Boolean(keyId && keySecret),
    provider: 'razorpay',
    upiConfig: {
      upiId: CHATX_UPI_ID,
      receiverName: CHATX_UPI_RECEIVER,
    },
    user: sanitizeSelfUser(user),
    recentPayments: payments.map(serializePaymentOrder),
  });
});

// Premium: Initiate a server-tracked UPI verification payment request (never auto-grants badge)
app.post('/api/premium/upi/initiate', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;

  if (isOwnerSuperAdmin(user)) {
    res.status(400).json({ error: 'Your Owner account already includes permanent free verification.' });
    return;
  }

  const planId = req.body?.plan;
  if (planId !== 'monthly' && planId !== 'yearly') {
    res.status(400).json({ error: 'Select a valid Monthly (₹49) or Yearly (₹399) plan.' });
    return;
  }

  const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recentPendingCount = (
    db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM payment_orders WHERE user_id = ? AND status = 'pending' AND created_at > ?"
      )
      .get(userId, oneHourAgoIso) as { cnt: number }
  ).cnt;
  if (recentPendingCount >= 10) {
    res.status(429).json({ error: 'Too many pending payment requests created recently. Please check an existing order.' });
    return;
  }

  const plan = PREMIUM_PLANS[planId as 'monthly' | 'yearly'];
  const internalOrderId = crypto.randomUUID();
  const orderReference = generateOrderReference();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO payment_orders (
       id, user_id, order_reference, plan, amount_paise, currency, payment_method, upi_id, receiver_name,
       gateway_provider, gateway_order_id, status, created_at
     ) VALUES (?, ?, ?, ?, ?, 'INR', 'upi', ?, ?, 'upi_direct', ?, 'pending', ?)`
  ).run(
    internalOrderId,
    userId,
    orderReference,
    plan.id,
    plan.amountPaise,
    CHATX_UPI_ID,
    CHATX_UPI_RECEIVER,
    orderReference,
    nowIso
  );

  const created = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(internalOrderId) as PaymentOrderRow;
  res.status(201).json({
    payment: serializePaymentOrder(created),
    upiConfig: {
      upiId: CHATX_UPI_ID,
      receiverName: CHATX_UPI_RECEIVER,
    },
  });
});

// Premium: Create server-authoritative Razorpay UPI checkout order
app.post('/api/premium/create-order', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;

  if (isOwnerSuperAdmin(user)) {
    res.status(400).json({ error: 'Your Owner account includes permanent free verification.' });
    return;
  }

  const planId = req.body?.plan;
  if (planId !== 'monthly' && planId !== 'yearly') {
    res.status(400).json({ error: 'Select a valid Monthly (₹49) or Yearly (₹399) plan.' });
    return;
  }

  const { keyId, keySecret } = getRazorpayCredentials();
  if (!keyId || !keySecret) {
    res.status(422).json({
      error: 'Instant gateway checkout is not configured yet. Use Pay via UPI above or configure Razorpay keys.',
    });
    return;
  }

  const plan = PREMIUM_PLANS[planId as 'monthly' | 'yearly'];
  const internalOrderId = crypto.randomUUID();
  const orderReference = generateOrderReference();
  const receipt = `cx_${internalOrderId.replace(/-/g, '').slice(0, 24)}`;

  try {
    const rzpOrder = await razorpayApiRequest('POST', '/orders', {
      amount: plan.amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        userId,
        plan: plan.id,
        chatxId: user.chatx_id,
        orderReference,
      },
    });

    const gatewayOrderId = String(rzpOrder.id || '');
    if (!gatewayOrderId) {
      throw new Error('Gateway did not return an order ID.');
    }

    db.prepare(
      `INSERT INTO payment_orders (
         id, user_id, order_reference, plan, amount_paise, currency, payment_method, upi_id, receiver_name,
         gateway_provider, gateway_order_id, status, created_at
       ) VALUES (?, ?, ?, ?, ?, 'INR', 'upi', ?, ?, 'razorpay', ?, 'pending', ?)`
    ).run(
      internalOrderId,
      userId,
      orderReference,
      plan.id,
      plan.amountPaise,
      CHATX_UPI_ID,
      CHATX_UPI_RECEIVER,
      gatewayOrderId,
      new Date().toISOString()
    );

    res.status(201).json({
      orderId: internalOrderId,
      orderReference,
      gatewayOrderId,
      amountPaise: plan.amountPaise,
      currency: 'INR',
      keyId,
      plan: plan.id,
      prefill: {
        name: user.display_name,
        email: user.email,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to initiate payment order.' });
  }
});

// Premium: Strictly verify Razorpay signature + fetch payment from Razorpay API before granting badge
app.post('/api/premium/verify', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body ?? {};

  if (
    typeof orderId !== 'string' ||
    typeof razorpayOrderId !== 'string' ||
    typeof razorpayPaymentId !== 'string' ||
    typeof razorpaySignature !== 'string' ||
    !orderId ||
    !razorpayOrderId ||
    !razorpayPaymentId ||
    !razorpaySignature
  ) {
    res.status(400).json({ error: 'Missing required payment verification fields.' });
    return;
  }

  const { keySecret } = getRazorpayCredentials();
  if (!keySecret) {
    res.status(422).json({ error: 'Payment gateway is not configured on the server.' });
    return;
  }

  const order = db
    .prepare('SELECT * FROM payment_orders WHERE id = ? AND user_id = ? AND gateway_order_id = ?')
    .get(orderId, userId, razorpayOrderId) as PaymentOrderRow | undefined;

  if (!order) {
    res.status(404).json({ error: 'Matching payment order not found for your account.' });
    return;
  }

  if (order.status === 'verified') {
    if (order.gateway_payment_id === razorpayPaymentId) {
      const existingUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
      res.json({ user: sanitizeSelfUser(existingUser) });
      return;
    }
    res.status(409).json({ error: 'This payment order has already been completed.' });
    return;
  }

  // 1. Verify HMAC-SHA256 signature from Razorpay Checkout
  if (!verifyHmacHex(`${razorpayOrderId}|${razorpayPaymentId}`, razorpaySignature, keySecret)) {
    res.status(403).json({ error: 'Payment signature verification failed.' });
    return;
  }

  try {
    // 2. Independently confirm payment status, order_id, currency, and amount with Razorpay server API
    let payment = await razorpayApiRequest('GET', `/payments/${encodeURIComponent(razorpayPaymentId)}`);
    if (payment.status === 'authorized') {
      payment = await razorpayApiRequest('POST', `/payments/${encodeURIComponent(razorpayPaymentId)}/capture`, {
        amount: order.amount_paise,
        currency: 'INR',
      });
    }

    if (
      payment.order_id !== order.gateway_order_id ||
      Number(payment.amount) !== order.amount_paise ||
      String(payment.currency || '').toUpperCase() !== 'INR' ||
      payment.status !== 'captured'
    ) {
      db.prepare("UPDATE payment_orders SET status = 'failed' WHERE id = ? AND status = 'pending'").run(order.id);
      res.status(400).json({ error: 'Payment has not been captured by the payment gateway.' });
      return;
    }

    activateVerifiedSubscriptionTx(order.id, userId, order.plan, razorpayPaymentId, null, 'Verified via Razorpay API');

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    broadcastProfileToFriends(updated);
    res.json({ user: sanitizeSelfUser(updated) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to verify payment with gateway.' });
  }
});

// Premium: Cancel renewal (stops auto-renewal; immediate cancellation removes paid badge immediately)
app.post('/api/premium/cancel-renewal', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const immediate = Boolean(req.body?.immediate);
  const sub = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(userId) as SubscriptionRow | undefined;

  if (!sub || sub.status !== 'active') {
    res.status(400).json({ error: 'You do not have an active paid subscription.' });
    return;
  }

  const nowIso = new Date().toISOString();
  if (immediate) {
    db.prepare(
      "UPDATE subscriptions SET status = 'cancelled', auto_renew = 0, cancelled_at = ?, updated_at = ? WHERE id = ?"
    ).run(nowIso, nowIso, sub.id);

    const currentUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    const hasGrant = Boolean(db.prepare('SELECT 1 FROM founder_grants WHERE user_id = ?').get(userId));
    if (!isFounderRow(currentUser) && !hasGrant && currentUser.profile_theme !== 'default') {
      db.prepare("UPDATE users SET profile_theme = 'default' WHERE id = ?").run(userId);
    }
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    broadcastProfileToFriends(updatedUser);
    res.json({ user: sanitizeSelfUser(updatedUser) });
    return;
  }

  db.prepare('UPDATE subscriptions SET auto_renew = 0, cancelled_at = ?, updated_at = ? WHERE id = ?').run(
    nowIso,
    nowIso,
    sub.id
  );
  const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  res.json({ user: sanitizeSelfUser(updatedUser) });
});

// Premium: Razorpay Webhook (server-to-server signed notifications)
app.post('/api/premium/webhook', (req: AuthenticatedRequest, res) => {
  const { webhookSecret } = getRazorpayCredentials();
  const signature = String(req.headers['x-razorpay-signature'] || '');
  if (!webhookSecret || !req.rawBody || !verifyHmacHex(req.rawBody, signature, webhookSecret)) {
    res.status(403).json({ error: 'Invalid webhook signature.' });
    return;
  }

  const event = String(req.body?.event || '');
  const paymentEntity = req.body?.payload?.payment?.entity as
    | { id?: string; order_id?: string; amount?: number; currency?: string; status?: string }
    | undefined;

  if (event === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
    const order = db
      .prepare("SELECT * FROM payment_orders WHERE gateway_order_id = ? AND status = 'pending'")
      .get(paymentEntity.order_id) as PaymentOrderRow | undefined;
    if (
      order &&
      Number(paymentEntity.amount) === order.amount_paise &&
      String(paymentEntity.currency || '').toUpperCase() === 'INR'
    ) {
      try {
        activateVerifiedSubscriptionTx(
          order.id,
          order.user_id,
          order.plan,
          paymentEntity.id,
          null,
          'Verified via signed Razorpay webhook'
        );
        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id) as UserRow | undefined;
        if (updated) {
          broadcastProfileToFriends(updated);
          notifySelfProfileUpdate(updated);
        }
      } catch {
        // Ignore if already verified concurrently
      }
    }
  } else if (event === 'payment.failed' && paymentEntity?.order_id) {
    db.prepare(
      "UPDATE payment_orders SET status = 'failed', review_note = 'Gateway reported payment failed' WHERE gateway_order_id = ? AND status = 'pending'"
    ).run(paymentEntity.order_id);
  } else if ((event === 'payment.refunded' || event === 'refund.processed') && paymentEntity?.id) {
    const nowIso = new Date().toISOString();
    const sub = db
      .prepare("SELECT * FROM subscriptions WHERE last_payment_id = ? AND status = 'active'")
      .get(paymentEntity.id) as SubscriptionRow | undefined;
    if (sub) {
      db.prepare(
        "UPDATE subscriptions SET status = 'cancelled', auto_renew = 0, cancelled_at = ?, updated_at = ? WHERE id = ?"
      ).run(nowIso, nowIso, sub.id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(sub.user_id) as UserRow | undefined;
      if (u) {
        const hasGrant = Boolean(db.prepare('SELECT 1 FROM founder_grants WHERE user_id = ?').get(u.id));
        if (!isFounderRow(u) && !hasGrant && u.profile_theme !== 'default') {
          db.prepare("UPDATE users SET profile_theme = 'default' WHERE id = ?").run(u.id);
          u.profile_theme = 'default';
        }
        broadcastProfileToFriends(u);
        notifySelfProfileUpdate(u);
      }
    }
  }

  res.json({ received: true });
});

// Verification Request: Get current user's latest verification request
app.get('/api/verification/my-request', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const row = db
    .prepare(
      `SELECT id, user_id, reason, status, review_note, created_at, reviewed_at
       FROM verification_requests
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(userId) as
    | {
        id: string;
        user_id: string;
        reason: string;
        status: 'pending' | 'approved' | 'rejected';
        review_note: string;
        created_at: string;
        reviewed_at: string | null;
      }
    | undefined;

  res.json({
    request: row
      ? {
          id: row.id,
          userId: row.user_id,
          reason: row.reason,
          status: row.status,
          reviewNote: row.review_note,
          createdAt: row.created_at,
          reviewedAt: row.reviewed_at,
        }
      : null,
  });
});

// Verification Request: Submit request for Owner review (cannot self-grant verification)
app.post('/api/verification/request', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  const v = getVerificationState(user);

  if (isOwnerSuperAdmin(user)) {
    res.status(400).json({ error: 'Owner account already holds permanent verification.' });
    return;
  }
  if (v.isVerified) {
    res.status(400).json({ error: 'Your account already has an active verification badge.' });
    return;
  }

  const existingPending = db
    .prepare("SELECT id FROM verification_requests WHERE user_id = ? AND status = 'pending'")
    .get(userId);
  if (existingPending) {
    res.status(409).json({ error: 'You already have a pending verification request awaiting Owner review.' });
    return;
  }

  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO verification_requests (id, user_id, reason, status, review_note, created_at)
     VALUES (?, ?, ?, 'pending', '', ?)`
  ).run(id, userId, reason, nowIso);

  res.status(201).json({
    request: {
      id,
      userId,
      reason,
      status: 'pending' as const,
      reviewNote: '',
      createdAt: nowIso,
      reviewedAt: null,
    },
  });
});

// Founder Admin Control: View users granted free access by Owner
app.get('/api/founder/grants', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const rows = db
    .prepare(
      `SELECT fg.note, fg.granted_at, u.*
       FROM founder_grants fg
       JOIN users u ON u.id = fg.user_id
       ORDER BY fg.granted_at DESC`
    )
    .all() as (UserRow & { note: string; granted_at: string })[];

  res.json({
    grants: rows.map((r) => ({
      user: sanitizePublicUser(r, viewerId),
      note: r.note,
      grantedAt: r.granted_at,
    })),
  });
});

// Founder Admin Control: Search any user to manage free verification access
app.get('/api/founder/users', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rows = (
    q.length > 0
      ? db
          .prepare(
            `SELECT * FROM users
             WHERE id != ? AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR UPPER(chatx_id) LIKE ?)
             ORDER BY created_at DESC
             LIMIT 25`
          )
          .all(viewerId, `%${q.toLowerCase()}%`, `%${q.toLowerCase()}%`, `%${q.toUpperCase()}%`)
      : db.prepare('SELECT * FROM users WHERE id != ? ORDER BY created_at DESC LIMIT 25').all(viewerId)
  ) as UserRow[];

  res.json({
    users: rows.map((r) => {
      const v = getVerificationState(r);
      return {
        ...sanitizePublicUser(r, viewerId),
        accessSource: v.accessSource,
        hasPaidSubscription: Boolean(v.subscription && v.subscription.status === 'active'),
        hasFounderGrant: Boolean(v.founderGrant),
      };
    }),
  });
});

// Founder Admin Control: Grant free CHATX Premium verification badge to a user
app.post('/api/founder/grants', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const founderId = req.userId!;
  const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId.trim() : '';
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : '';

  if (!targetUserId) {
    res.status(400).json({ error: 'Target user ID is required.' });
    return;
  }
  if (targetUserId === founderId) {
    res.status(400).json({ error: 'Your Owner account already has permanent free access.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO founder_grants (user_id, granted_by, note, granted_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET granted_by = excluded.granted_by, note = excluded.note, granted_at = excluded.granted_at`
  ).run(target.id, founderId, note, nowIso);

  db.prepare(
    `UPDATE verification_requests
     SET status = 'approved', reviewed_by = ?, review_note = ?, reviewed_at = ?
     WHERE user_id = ? AND status = 'pending'`
  ).run(founderId, note || 'Approved by Owner', nowIso, target.id);

  recordAdminAudit(
    founderId,
    'grant_verification',
    target.id,
    `Granted free verification badge${note ? `: ${note}` : ''}`,
    req
  );

  const refreshedTarget = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as UserRow;
  broadcastProfileToFriends(refreshedTarget);
  notifySelfProfileUpdate(refreshedTarget);

  res.status(201).json({
    grant: {
      user: sanitizePublicUser(refreshedTarget, founderId),
      note,
      grantedAt: nowIso,
    },
  });
});

// Founder Admin Control: Revoke Founder-granted free access from a user
app.delete('/api/founder/grants/:targetUserId', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const founderId = req.userId!;
  const targetUserId = String(req.params.targetUserId || '').trim();
  if (!targetUserId || targetUserId === founderId) {
    res.status(400).json({ error: 'Invalid target user.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (isOwnerSuperAdmin(target)) {
    res.status(403).json({ error: 'Owner verification cannot be removed.' });
    return;
  }

  db.prepare('DELETE FROM founder_grants WHERE user_id = ?').run(target.id);

  // If user has no active paid subscription, reset exclusive profile theme back to default
  const afterState = getVerificationState(target);
  if (!afterState.isVerified && target.profile_theme !== 'default') {
    db.prepare("UPDATE users SET profile_theme = 'default' WHERE id = ?").run(target.id);
    target.profile_theme = 'default';
  }

  recordAdminAudit(founderId, 'revoke_founder_grant', target.id, 'Revoked free verification grant', req);

  const refreshedTarget = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as UserRow;
  broadcastProfileToFriends(refreshedTarget);
  notifySelfProfileUpdate(refreshedTarget);

  res.json({ ok: true });
});

// ===================== OWNER ADMIN DASHBOARD API (super_admin ONLY) =====================

function buildAdminUserRecord(row: UserRow, viewerId: string) {
  const v = getVerificationState(row);
  const superAdmin = isOwnerSuperAdmin(row);
  return {
    ...sanitizePublicUser(row, viewerId),
    email: row.email,
    role: superAdmin ? ('super_admin' as const) : ('user' as const),
    accountStatus: !superAdmin && row.account_status === 'suspended' ? ('suspended' as const) : ('active' as const),
    accessSource: v.accessSource,
    hasPaidSubscription: Boolean(v.subscription && v.subscription.status === 'active'),
    hasFounderGrant: Boolean(v.founderGrant),
    subscription: v.subscription,
    createdAt: row.created_at,
  };
}

app.get('/api/admin/overview', requireAuth, requireSuperAdmin, (_req: AuthenticatedRequest, res) => {
  purgeExpiredSubscriptions();
  const allUsers = db.prepare('SELECT * FROM users').all() as UserRow[];
  let verifiedUsers = 0;
  let paidVerifiedUsers = 0;
  let freeVerifiedUsers = 0;
  let ownerCount = 0;
  let suspendedUsers = 0;

  for (const u of allUsers) {
    const v = getVerificationState(u);
    if (isOwnerSuperAdmin(u)) ownerCount++;
    else if (u.account_status === 'suspended') suspendedUsers++;
    if (v.isVerified) {
      verifiedUsers++;
      if (v.accessSource === 'paid') paidVerifiedUsers++;
      else if (v.accessSource === 'founder_grant' || v.accessSource === 'founder') freeVerifiedUsers++;
    }
  }

  const pendingRequests = (
    db.prepare("SELECT COUNT(*) AS cnt FROM verification_requests WHERE status = 'pending'").get() as { cnt: number }
  ).cnt;
  const pendingPayments = (
    db.prepare("SELECT COUNT(*) AS cnt FROM payment_orders WHERE status = 'pending'").get() as { cnt: number }
  ).cnt;
  const totalConversations = (db.prepare('SELECT COUNT(*) AS cnt FROM conversations').get() as { cnt: number }).cnt;
  const totalMessages = (db.prepare('SELECT COUNT(*) AS cnt FROM messages').get() as { cnt: number }).cnt;
  const totalMediaFiles = (db.prepare('SELECT COUNT(*) AS cnt FROM media_files').get() as { cnt: number }).cnt;
  const activeSessions = (
    db.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE expires_at > ?').get(new Date().toISOString()) as { cnt: number }
  ).cnt;

  res.json({
    stats: {
      totalUsers: allUsers.length,
      verifiedUsers,
      paidVerifiedUsers,
      freeVerifiedUsers,
      ownerCount,
      pendingRequests,
      pendingPayments,
      suspendedUsers,
      totalConversations,
      totalMessages,
      totalMediaFiles,
      activeSessions,
    },
  });
});

app.get('/api/admin/users', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const filter = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';

  const rows = (
    q.length > 0
      ? db
          .prepare(
            `SELECT * FROM users
             WHERE LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR LOWER(email) LIKE ? OR UPPER(chatx_id) LIKE ?
             ORDER BY is_founder DESC, created_at DESC
             LIMIT 100`
          )
          .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q.toUpperCase()}%`)
      : db.prepare('SELECT * FROM users ORDER BY is_founder DESC, created_at DESC LIMIT 100').all()
  ) as UserRow[];

  const mapped = rows.map((r) => buildAdminUserRecord(r, viewerId)).filter((u) => {
    if (filter === 'verified') return u.isVerified;
    if (filter === 'unverified') return !u.isVerified;
    if (filter === 'paid') return u.accessSource === 'paid';
    if (filter === 'free') return u.accessSource === 'founder' || u.accessSource === 'founder_grant';
    if (filter === 'suspended') return u.accountStatus === 'suspended';
    return true;
  });

  res.json({ users: mapped });
});

app.post('/api/admin/users/:targetUserId/verify', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const targetUserId = String(req.params.targetUserId || '').trim();
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : '';

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (isOwnerSuperAdmin(target)) {
    res.status(400).json({ error: 'Owner account already has permanent verification.' });
    return;
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO founder_grants (user_id, granted_by, note, granted_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET granted_by = excluded.granted_by, note = excluded.note, granted_at = excluded.granted_at`
  ).run(target.id, actorId, note || 'Granted by CHATX Owner', nowIso);

  db.prepare(
    `UPDATE verification_requests
     SET status = 'approved', reviewed_by = ?, review_note = ?, reviewed_at = ?
     WHERE user_id = ? AND status = 'pending'`
  ).run(actorId, note || 'Approved by Owner', nowIso, target.id);

  recordAdminAudit(
    actorId,
    'grant_verification',
    target.id,
    `Granted free verification badge to @${target.username}${note ? ` (${note})` : ''}`,
    req
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as UserRow;
  broadcastProfileToFriends(updated);
  notifySelfProfileUpdate(updated);
  res.json({ user: buildAdminUserRecord(updated, actorId) });
});

app.delete('/api/admin/users/:targetUserId/verify', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const targetUserId = String(req.params.targetUserId || '').trim();

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (isOwnerSuperAdmin(target)) {
    recordAdminAudit(actorId, 'blocked_owner_demotion', target.id, 'Blocked attempt to remove Owner verification', req);
    res.status(403).json({ error: 'The CHATX Owner verification badge is permanently protected.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const deletedGrant = db.prepare('DELETE FROM founder_grants WHERE user_id = ?').run(target.id);
  const revokedPaid = db
    .prepare("UPDATE subscriptions SET status = 'cancelled', auto_renew = 0, cancelled_at = ?, updated_at = ? WHERE user_id = ? AND status = 'active'")
    .run(nowIso, nowIso, target.id);

  if (target.profile_theme !== 'default') {
    db.prepare("UPDATE users SET profile_theme = 'default' WHERE id = ?").run(target.id);
  }

  recordAdminAudit(
    actorId,
    'remove_verification',
    target.id,
    `Removed verification from @${target.username} (grantRemoved=${deletedGrant.changes > 0}, paidRevoked=${revokedPaid.changes > 0})`,
    req
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as UserRow;
  broadcastProfileToFriends(updated);
  notifySelfProfileUpdate(updated);
  res.json({ user: buildAdminUserRecord(updated, actorId) });
});

app.patch('/api/admin/users/:targetUserId/status', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const targetUserId = String(req.params.targetUserId || '').trim();
  const nextStatus = req.body?.status;

  if (nextStatus !== 'active' && nextStatus !== 'suspended') {
    res.status(400).json({ error: 'Account status must be active or suspended.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (isOwnerSuperAdmin(target)) {
    recordAdminAudit(actorId, 'blocked_owner_suspension', target.id, 'Blocked attempt to change Owner status', req);
    res.status(403).json({ error: 'The CHATX Owner super_admin account cannot be suspended.' });
    return;
  }

  db.prepare('UPDATE users SET account_status = ? WHERE id = ?').run(nextStatus, target.id);

  if (nextStatus === 'suspended') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    const sockets = activeSockets.get(target.id);
    if (sockets) {
      for (const ws of sockets) {
        try {
          ws.send(JSON.stringify({ type: 'auth:error' }));
          ws.close();
        } catch {
          // ignore close errors
        }
      }
      activeSockets.delete(target.id);
    }
  }

  recordAdminAudit(
    actorId,
    nextStatus === 'suspended' ? 'suspend_user' : 'activate_user',
    target.id,
    `${nextStatus === 'suspended' ? 'Suspended' : 'Reactivated'} @${target.username}`,
    req
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as UserRow;
  res.json({ user: buildAdminUserRecord(updated, actorId) });
});

app.patch('/api/admin/users/:targetUserId/role', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const targetUserId = String(req.params.targetUserId || '').trim();
  recordAdminAudit(
    actorId,
    'blocked_role_change',
    targetUserId || null,
    'Role assignment is locked to a single CHATX Owner super_admin account',
    req
  );
  res.status(403).json({ error: 'Role assignment is locked: only the designated CHATX Owner holds super_admin.' });
});

app.get('/api/admin/verification-requests', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';

  const rows = (
    statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected'
      ? db
          .prepare(
            `SELECT vr.id AS vr_id, vr.user_id AS vr_user_id, vr.reason AS vr_reason, vr.status AS vr_status,
                    vr.review_note AS vr_review_note, vr.created_at AS vr_created_at, vr.reviewed_at AS vr_reviewed_at,
                    u.*
             FROM verification_requests vr
             JOIN users u ON u.id = vr.user_id
             WHERE vr.status = ?
             ORDER BY vr.created_at DESC
             LIMIT 100`
          )
          .all(statusFilter)
      : db
          .prepare(
            `SELECT vr.id AS vr_id, vr.user_id AS vr_user_id, vr.reason AS vr_reason, vr.status AS vr_status,
                    vr.review_note AS vr_review_note, vr.created_at AS vr_created_at, vr.reviewed_at AS vr_reviewed_at,
                    u.*
             FROM verification_requests vr
             JOIN users u ON u.id = vr.user_id
             ORDER BY CASE WHEN vr.status = 'pending' THEN 0 ELSE 1 END, vr.created_at DESC
             LIMIT 100`
          )
          .all()
  ) as (UserRow & {
    vr_id: string;
    vr_user_id: string;
    vr_reason: string;
    vr_status: 'pending' | 'approved' | 'rejected';
    vr_review_note: string;
    vr_created_at: string;
    vr_reviewed_at: string | null;
  })[];

  res.json({
    requests: rows.map((r) => ({
      id: r.vr_id,
      userId: r.vr_user_id,
      reason: r.vr_reason,
      status: r.vr_status,
      reviewNote: r.vr_review_note,
      createdAt: r.vr_created_at,
      reviewedAt: r.vr_reviewed_at,
      user: {
        ...sanitizePublicUser(r, viewerId),
        email: r.email,
        accountStatus: !isOwnerSuperAdmin(r) && r.account_status === 'suspended' ? ('suspended' as const) : ('active' as const),
      },
    })),
  });
});

app.post(
  '/api/admin/verification-requests/:requestId/review',
  requireAuth,
  requireSuperAdmin,
  (req: AuthenticatedRequest, res) => {
    const actorId = req.userId!;
    const requestId = String(req.params.requestId || '').trim();
    const decision = req.body?.decision;
    const reviewNote = typeof req.body?.reviewNote === 'string' ? req.body.reviewNote.trim().slice(0, 200) : '';

    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }

    const reqRow = db.prepare('SELECT * FROM verification_requests WHERE id = ?').get(requestId) as
      | { id: string; user_id: string; reason: string; status: string; created_at: string }
      | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Verification request not found.' });
      return;
    }
    if (reqRow.status !== 'pending') {
      res.status(409).json({ error: 'This verification request has already been reviewed.' });
      return;
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(reqRow.user_id) as UserRow | undefined;
    if (!target) {
      res.status(404).json({ error: 'Requesting user no longer exists.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';

    db.prepare(
      `UPDATE verification_requests
       SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ?
       WHERE id = ?`
    ).run(nextStatus, actorId, reviewNote, nowIso, reqRow.id);

    if (decision === 'approve' && !isOwnerSuperAdmin(target)) {
      db.prepare(
        `INSERT INTO founder_grants (user_id, granted_by, note, granted_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET granted_by = excluded.granted_by, note = excluded.note, granted_at = excluded.granted_at`
      ).run(target.id, actorId, reviewNote || 'Approved verification request', nowIso);

      const updatedTarget = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as UserRow;
      broadcastProfileToFriends(updatedTarget);
      notifySelfProfileUpdate(updatedTarget);
    }

    recordAdminAudit(
      actorId,
      decision === 'approve' ? 'approve_verification_request' : 'reject_verification_request',
      target.id,
      `${decision === 'approve' ? 'Approved' : 'Rejected'} verification request for @${target.username}${reviewNote ? `: ${reviewNote}` : ''}`,
      req
    );

    res.json({
      request: {
        id: reqRow.id,
        userId: reqRow.user_id,
        reason: reqRow.reason,
        status: nextStatus,
        reviewNote,
        createdAt: reqRow.created_at,
        reviewedAt: nowIso,
      },
    });
  }
);

app.get('/api/admin/audit-logs', requireAuth, requireSuperAdmin, (_req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT al.id, al.actor_id, al.action, al.target_user_id, al.details, al.ip_address, al.created_at,
              actor.display_name AS actor_name, actor.username AS actor_username,
              target.display_name AS target_name, target.username AS target_username
       FROM admin_audit_logs al
       JOIN users actor ON actor.id = al.actor_id
       LEFT JOIN users target ON target.id = al.target_user_id
       ORDER BY al.created_at DESC
       LIMIT 100`
    )
    .all() as {
    id: string;
    actor_id: string;
    action: string;
    target_user_id: string | null;
    details: string;
    ip_address: string;
    created_at: string;
    actor_name: string;
    actor_username: string;
    target_name: string | null;
    target_username: string | null;
  }[];

  res.json({
    logs: rows.map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorName: r.actor_name,
      actorUsername: r.actor_username,
      action: r.action,
      targetUserId: r.target_user_id,
      targetName: r.target_name,
      targetUsername: r.target_username,
      details: r.details,
      ipAddress: r.ip_address,
      createdAt: r.created_at,
    })),
  });
});

// Owner Admin: Publish official CHATX announcement for all users
app.post('/api/admin/announcements', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const rawBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  const rawCategory = typeof req.body?.category === 'string' ? req.body.category.trim().toLowerCase() : 'update';
  const allowedCategories = new Set(['update', 'feature', 'security', 'maintenance']);
  const category = allowedCategories.has(rawCategory) ? rawCategory : 'update';

  if (rawTitle.length < 3 || rawTitle.length > 100) {
    res.status(400).json({ error: 'Announcement title must be between 3 and 100 characters.' });
    return;
  }
  if (rawBody.length < 5 || rawBody.length > 2000) {
    res.status(400).json({ error: 'Announcement message must be between 5 and 2000 characters.' });
    return;
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  db.prepare(
    'INSERT INTO announcements (id, author_id, title, body, category, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, actorId, rawTitle, rawBody, category, nowIso);
  db.prepare(
    'INSERT OR IGNORE INTO announcement_reads (user_id, announcement_id, read_at) VALUES (?, ?, ?)'
  ).run(actorId, id, nowIso);

  recordAdminAudit(actorId, 'publish_announcement', null, `Published official update: ${rawTitle}`, req);
  broadcastToAllConnected({ type: 'announcement:update' });

  const authorRow = db
    .prepare('SELECT id, display_name, username, avatar_url, is_founder FROM users WHERE id = ?')
    .get(actorId) as { id: string; display_name: string; username: string; avatar_url: string; is_founder: number };

  res.status(201).json({
    announcement: {
      id,
      title: rawTitle,
      body: rawBody,
      category,
      createdAt: nowIso,
      isRead: true,
      author: {
        id: authorRow.id,
        displayName: authorRow.display_name,
        username: authorRow.username,
        avatarUrl: authorRow.avatar_url,
        isFounder: Boolean(authorRow.is_founder),
      },
    },
  });
});

// Owner Admin: Delete an official announcement
app.delete('/api/admin/announcements/:announcementId', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const { announcementId } = req.params;
  const row = db.prepare('SELECT id, title FROM announcements WHERE id = ?').get(announcementId) as
    | { id: string; title: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Announcement not found.' });
    return;
  }
  db.prepare('DELETE FROM announcements WHERE id = ?').run(announcementId);
  recordAdminAudit(actorId, 'delete_announcement', null, `Removed official update: ${row.title}`, req);
  broadcastToAllConnected({ type: 'announcement:update' });
  res.json({ ok: true });
});

// Owner Admin: View verification payment requests & full UPI payment history
app.get('/api/admin/payments', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const allRows = db
    .prepare(
      `SELECT po.id AS po_id, po.user_id AS po_user_id, po.order_reference AS po_order_reference,
              po.plan AS po_plan, po.amount_paise AS po_amount_paise, po.currency AS po_currency,
              po.payment_method AS po_payment_method, po.upi_id AS po_upi_id, po.receiver_name AS po_receiver_name,
              po.gateway_provider AS po_gateway_provider, po.gateway_order_id AS po_gateway_order_id,
              po.gateway_payment_id AS po_gateway_payment_id, po.status AS po_status, po.review_note AS po_review_note,
              po.created_at AS po_created_at, po.verified_at AS po_verified_at,
              u.*
       FROM payment_orders po
       JOIN users u ON u.id = po.user_id
       ORDER BY CASE WHEN po.status = 'pending' THEN 0 ELSE 1 END, po.created_at DESC
       LIMIT 200`
    )
    .all() as (UserRow & {
    po_id: string;
    po_user_id: string;
    po_order_reference: string;
    po_plan: 'monthly' | 'yearly';
    po_amount_paise: number;
    po_currency: string;
    po_payment_method: string;
    po_upi_id: string;
    po_receiver_name: string;
    po_gateway_provider: string;
    po_gateway_order_id: string;
    po_gateway_payment_id: string | null;
    po_status: 'pending' | 'verified' | 'failed';
    po_review_note: string;
    po_created_at: string;
    po_verified_at: string | null;
  })[];

  let pendingCount = 0;
  let successfulCount = 0;
  let failedCount = 0;
  let totalRevenueInr = 0;

  for (const r of allRows) {
    if (r.po_status === 'pending') pendingCount++;
    else if (r.po_status === 'verified') {
      successfulCount++;
      totalRevenueInr += r.po_amount_paise / 100;
    } else if (r.po_status === 'failed') failedCount++;
  }

  const filtered = allRows.filter((r) => {
    if (statusFilter !== 'all' && r.po_status !== statusFilter) return false;
    if (q) {
      const hay = `${r.username} ${r.display_name} ${r.email} ${r.chatx_id} ${r.po_order_reference} ${r.po_gateway_order_id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  res.json({
    summary: {
      totalOrders: allRows.length,
      pendingCount,
      successfulCount,
      failedCount,
      totalRevenueInr,
    },
    payments: filtered.map((r) => ({
      ...serializePaymentOrder({
        id: r.po_id,
        user_id: r.po_user_id,
        order_reference: r.po_order_reference,
        plan: r.po_plan,
        amount_paise: r.po_amount_paise,
        currency: r.po_currency,
        payment_method: r.po_payment_method,
        upi_id: r.po_upi_id,
        receiver_name: r.po_receiver_name,
        gateway_provider: r.po_gateway_provider,
        gateway_order_id: r.po_gateway_order_id,
        gateway_payment_id: r.po_gateway_payment_id,
        status: r.po_status,
        review_note: r.po_review_note,
        created_at: r.po_created_at,
        verified_at: r.po_verified_at,
      }),
      user: {
        ...sanitizePublicUser(r, viewerId),
        email: r.email,
        accountStatus: !isOwnerSuperAdmin(r) && r.account_status === 'suspended' ? ('suspended' as const) : ('active' as const),
      },
    })),
  });
});

// Owner Admin: Re-check a Razorpay payment order independently against Razorpay server API
app.post('/api/admin/payments/:orderId/check-gateway', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const orderId = String(req.params.orderId || '').trim();
  const order = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(orderId) as PaymentOrderRow | undefined;

  if (!order) {
    res.status(404).json({ error: 'Payment order not found.' });
    return;
  }
  if (order.gateway_provider !== 'razorpay') {
    res.status(400).json({ error: 'Direct UPI orders require independent settlement verification in your UPI/bank app before approving.' });
    return;
  }

  const { keyId, keySecret } = getRazorpayCredentials();
  if (!keyId || !keySecret) {
    res.status(422).json({ error: 'Razorpay credentials are not configured on the server.' });
    return;
  }

  try {
    const gatewayList = await razorpayApiRequest('GET', `/orders/${encodeURIComponent(order.gateway_order_id)}/payments`);
    const items = Array.isArray(gatewayList.items) ? (gatewayList.items as Record<string, unknown>[]) : [];
    const captured = items.find(
      (p) =>
        p.status === 'captured' &&
        Number(p.amount) === order.amount_paise &&
        String(p.currency || '').toUpperCase() === 'INR'
    );

    if (captured && order.status === 'pending') {
      const paymentId = String(captured.id || '');
      activateVerifiedSubscriptionTx(
        order.id,
        order.user_id,
        order.plan,
        paymentId,
        actorId,
        'Independently verified from Razorpay server API'
      );
      recordAdminAudit(
        actorId,
        'gateway_reconcile_payment',
        order.user_id,
        `Reconciled order ${order.order_reference} via Razorpay API (${paymentId})`,
        req
      );
      const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id) as UserRow | undefined;
      if (updatedUser) {
        broadcastProfileToFriends(updatedUser);
        notifySelfProfileUpdate(updatedUser);
      }
    }

    const refreshedOrder = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(order.id) as PaymentOrderRow;
    res.json({ payment: serializePaymentOrder(refreshedOrder), gatewayPaymentsFound: items.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to check gateway status.' });
  }
});

// Owner Admin: Approve or reject a pending UPI verification payment request after independent check
app.post('/api/admin/payments/:orderId/review', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const actorId = req.userId!;
  const orderId = String(req.params.orderId || '').trim();
  const decision = req.body?.decision;
  const reviewNote = typeof req.body?.reviewNote === 'string' ? req.body.reviewNote.trim().slice(0, 200) : '';

  if (decision !== 'approve' && decision !== 'reject') {
    res.status(400).json({ error: 'Decision must be approve or reject.' });
    return;
  }

  const order = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(orderId) as PaymentOrderRow | undefined;
  if (!order) {
    res.status(404).json({ error: 'Payment order not found.' });
    return;
  }
  if (order.status !== 'pending') {
    res.status(409).json({ error: `This payment order is already marked ${mapPaymentStatusLabel(order.status)}.` });
    return;
  }

  const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id) as UserRow | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'Order user no longer exists.' });
    return;
  }

  if (decision === 'approve') {
    const verificationRef = `owner_upi_${order.order_reference}`;
    activateVerifiedSubscriptionTx(
      order.id,
      order.user_id,
      order.plan,
      verificationRef,
      actorId,
      reviewNote || `Confirmed received on ${order.upi_id || CHATX_UPI_ID}`
    );

    recordAdminAudit(
      actorId,
      'approve_upi_payment',
      targetUser.id,
      `Approved UPI payment ${order.order_reference} (₹${order.amount_paise / 100}) for @${targetUser.username}${reviewNote ? `: ${reviewNote}` : ''}`,
      req
    );

    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUser.id) as UserRow;
    broadcastProfileToFriends(updatedUser);
    notifySelfProfileUpdate(updatedUser);
  } else {
    db.prepare(
      `UPDATE payment_orders
       SET status = 'failed', reviewed_by = ?, review_note = ?
       WHERE id = ? AND status = 'pending'`
    ).run(actorId, reviewNote || 'Payment not confirmed / declined by Owner', order.id);

    recordAdminAudit(
      actorId,
      'reject_upi_payment',
      targetUser.id,
      `Marked UPI payment ${order.order_reference} as Failed for @${targetUser.username}${reviewNote ? `: ${reviewNote}` : ''}`,
      req
    );
  }

  const updatedOrder = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(order.id) as PaymentOrderRow;
  res.json({ payment: serializePaymentOrder(updatedOrder) });
});

// Upload & save custom profile avatar (authenticated, JPG/PNG/WebP, max 5 MB)
app.post('/api/profile/avatar', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { mimeType, base64Data } = req.body ?? {};
  if (typeof mimeType !== 'string' || typeof base64Data !== 'string') {
    res.status(400).json({ error: 'Invalid image payload.' });
    return;
  }

  const baseMime = mimeType.split(';')[0].trim().toLowerCase();
  const ext = ALLOWED_AVATAR_MIMES[baseMime];
  if (!ext) {
    res.status(400).json({ error: 'Profile pictures must be JPG, PNG, or WebP.' });
    return;
  }

  const cleanedBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buffer = Buffer.from(cleanedBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Profile picture must be under 5 MB.' });
    return;
  }
  if (!matchesAvatarSignature(buffer, baseMime)) {
    res.status(400).json({ error: 'File contents do not match a valid JPG, PNG, or WebP image.' });
    return;
  }

  const fileId = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(AVATARS_DIR, fileId);
  if (!targetPath.startsWith(AVATARS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid avatar storage path.' });
    return;
  }

  const current = db.prepare('SELECT avatar_url FROM users WHERE id = ?').get(userId) as { avatar_url: string };
  fs.writeFileSync(targetPath, buffer);
  const avatarUrl = `/api/avatars/${fileId}`;

  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatarUrl, userId);
  deleteOldCustomAvatar(current.avatar_url);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  broadcastProfileToFriends(updated);
  res.status(201).json({ user: sanitizeSelfUser(updated) });
});

// Remove custom profile avatar and restore default CHATX avatar
app.delete('/api/profile/avatar', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const current = db.prepare('SELECT avatar_url FROM users WHERE id = ?').get(userId) as { avatar_url: string };
  deleteOldCustomAvatar(current.avatar_url);
  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(DEFAULT_CHATX_AVATAR, userId);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  broadcastProfileToFriends(updated);
  res.json({ user: sanitizeSelfUser(updated) });
});

// Regenerate recovery key (authenticated)
app.post('/api/profile/regenerate-recovery-key', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const newRecoveryKey = generateRecoveryKey();
  db.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').run(hashSecret(newRecoveryKey), req.userId);
  res.json({ recoveryKey: newRecoveryKey });
});

// Search users by display name, username, or CHATX ID
app.get('/api/users/search', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2) {
    res.json({ users: [] });
    return;
  }

  const qLower = q.toLowerCase();
  const qCleanHandle = qLower.startsWith('@') ? qLower.slice(1) : qLower;
  const qUpper = q.toUpperCase();
  const matches = db
    .prepare(
      `SELECT * FROM users
       WHERE id != ? AND email_verified = 1 AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR UPPER(chatx_id) = ? OR UPPER(chatx_id) LIKE ?)
       LIMIT 20`
    )
    .all(viewerId, `%${qCleanHandle}%`, `%${qLower}%`, qUpper, `%${qUpper}%`) as UserRow[];

  const results = matches
    .filter((u) => !hasBlocked(u.id, viewerId) && (u.account_status !== 'suspended' || isOwnerSuperAdmin(u)))
    .map((u) => {
      const friend = areFriends(viewerId, u.id);
      const blockedByMe = hasBlocked(viewerId, u.id);
      const outgoingReq = db
        .prepare("SELECT id, status FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'")
        .get(viewerId, u.id) as { id: string; status: string } | undefined;
      const incomingReq = db
        .prepare("SELECT id, status FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'")
        .get(u.id, viewerId) as { id: string; status: string } | undefined;

      return {
        ...sanitizePublicUser(u, viewerId),
        isFriend: friend,
        isBlocked: blockedByMe,
        acceptsRequests: u.friend_request_policy === 'everyone',
        outgoingRequestId: outgoingReq?.id ?? null,
        incomingRequestId: incomingReq?.id ?? null,
      };
    });

  res.json({ users: results });
});

// Dedicated Public User Profile Screen data
app.get('/api/users/:targetUserId/profile', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const targetUserId = typeof req.params.targetUserId === 'string' ? req.params.targetUserId.trim() : '';
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user identifier.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target || !target.email_verified) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }

  const isSelf = target.id === viewerId;
  if (!isSelf && target.account_status === 'suspended' && !isOwnerSuperAdmin(target)) {
    res.status(404).json({ error: 'User profile is unavailable.' });
    return;
  }

  // If the target blocked the viewer, do not leak personal details
  if (!isSelf && hasBlocked(target.id, viewerId)) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }

  const isBlockedByMe = !isSelf && hasBlocked(viewerId, target.id);
  const friend = !isSelf && !isBlockedByMe && areFriends(viewerId, target.id);

  const outgoingReq =
    !isSelf && !isBlockedByMe && !friend
      ? (db
          .prepare("SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'")
          .get(viewerId, target.id) as { id: string } | undefined)
      : undefined;
  const incomingReq =
    !isSelf && !isBlockedByMe && !friend
      ? (db
          .prepare("SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'")
          .get(target.id, viewerId) as { id: string } | undefined)
      : undefined;

  purgeExpiredStories();
  const friendsCount = isBlockedByMe ? 0 : getVisibleFriendRows(target.id, target.id).length;
  const canViewFriendsList = canViewUserFriendsList(viewerId, target, friend);
  const accountPrivacy = getAccountPrivacy(target);
  const canViewPosts = isSelf || (!isBlockedByMe && (accountPrivacy === 'public' || friend));
  const rawPosts = isBlockedByMe
    ? []
    : (db.prepare('SELECT visibility FROM social_posts WHERE author_id = ?').all(target.id) as { visibility: string }[]);
  const postsCount = isBlockedByMe
    ? 0
    : canViewPosts
    ? rawPosts.filter((p) => canViewSocialItem(viewerId, target, p.visibility)).length
    : rawPosts.filter((p) => p.visibility === 'public').length;
  const storyFlags = isBlockedByMe ? { hasActiveStory: false, hasUnviewedStory: false } : getUserStoryFlags(target, viewerId);
  const base = sanitizePublicUser(target, viewerId);

  res.json({
    profile: {
      ...base,
      bio: isBlockedByMe ? '' : base.bio,
      isSelf,
      isFriend: friend,
      isBlockedByMe,
      acceptsRequests: !isBlockedByMe && target.friend_request_policy === 'everyone',
      outgoingRequestId: outgoingReq?.id ?? null,
      incomingRequestId: incomingReq?.id ?? null,
      friendsCount,
      canViewFriendsList,
      friendsListVisibility: getFriendsListVisibility(target),
      accountPrivacy,
      postsCount,
      canViewPosts,
      hasActiveStory: storyFlags.hasActiveStory,
      hasUnviewedStory: storyFlags.hasUnviewedStory,
      joinedAt: target.created_at,
    },
  });
});

// Public User Profile clickable Friends List (enforces server-side privacy & block checks)
app.get('/api/users/:targetUserId/friends', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const targetUserId = typeof req.params.targetUserId === 'string' ? req.params.targetUserId.trim() : '';
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user identifier.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target || !target.email_verified) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }

  const isSelf = target.id === viewerId;
  if (!isSelf && target.account_status === 'suspended' && !isOwnerSuperAdmin(target)) {
    res.status(404).json({ error: 'User profile is unavailable.' });
    return;
  }

  if (!isSelf && hasBlocked(target.id, viewerId)) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }

  if (!isSelf && hasBlocked(viewerId, target.id)) {
    res.status(403).json({ error: 'Unblock this user to view their profile details.' });
    return;
  }

  const isFriend = !isSelf && areFriends(viewerId, target.id);
  if (!canViewUserFriendsList(viewerId, target, isFriend)) {
    const visibility = getFriendsListVisibility(target);
    res.status(403).json({
      error:
        visibility === 'friends'
          ? 'Only approved friends can view this friends list.'
          : 'This user keeps their friends list private.',
    });
    return;
  }

  const friendRows = getVisibleFriendRows(target.id, viewerId);
  const friends = friendRows.map((row) => ({
    ...sanitizePublicUser(row, viewerId),
    isFriendWithViewer: row.id === viewerId ? false : areFriends(viewerId, row.id),
  }));

  res.json({
    friends,
    friendsCount: getVisibleFriendRows(target.id, target.id).length,
  });
});

// Friends & requests overview
app.get('/api/friends', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const friendIds = getFriendIds(userId);
  const friends = friendIds
    .filter((fid) => !isBlockedEither(userId, fid))
    .map((fid) => {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(fid) as UserRow | undefined;
      return row ? sanitizePublicUser(row, userId) : null;
    })
    .filter(Boolean);

  const incomingRows = db
    .prepare(
      `SELECT fr.id, fr.created_at, u.*
       FROM friend_requests fr
       JOIN users u ON u.id = fr.sender_id
       WHERE fr.receiver_id = ? AND fr.status = 'pending'
       ORDER BY fr.created_at DESC`
    )
    .all(userId) as (UserRow & { id: string; created_at: string })[];

  // Note: SELECT fr.id, fr.created_at, u.* overwrites id/created_at with u's columns in SQLite!
  // Let's query cleanly with explicit aliases!
  const incomingClean = db
    .prepare(
      `SELECT fr.id AS request_id, fr.created_at AS request_created_at, u.*
       FROM friend_requests fr
       JOIN users u ON u.id = fr.sender_id
       WHERE fr.receiver_id = ? AND fr.status = 'pending'
       ORDER BY fr.created_at DESC`
    )
    .all(userId) as (UserRow & { request_id: string; request_created_at: string })[];

  const outgoingClean = db
    .prepare(
      `SELECT fr.id AS request_id, fr.created_at AS request_created_at, u.*
       FROM friend_requests fr
       JOIN users u ON u.id = fr.receiver_id
       WHERE fr.sender_id = ? AND fr.status = 'pending'
       ORDER BY fr.created_at DESC`
    )
    .all(userId) as (UserRow & { request_id: string; request_created_at: string })[];

  const blockedRows = db
    .prepare(
      `SELECT b.created_at AS blocked_at, u.*
       FROM blocks b
       JOIN users u ON u.id = b.blocked_id
       WHERE b.blocker_id = ?
       ORDER BY b.created_at DESC`
    )
    .all(userId) as (UserRow & { blocked_at: string })[];

  void incomingRows;

  res.json({
    friends,
    incomingRequests: incomingClean
      .filter((r) => !isBlockedEither(userId, r.id))
      .map((r) => ({
        requestId: r.request_id,
        createdAt: r.request_created_at,
        user: sanitizePublicUser(r, userId),
      })),
    outgoingRequests: outgoingClean.map((r) => ({
      requestId: r.request_id,
      createdAt: r.request_created_at,
      user: sanitizePublicUser(r, userId),
    })),
    blockedUsers: blockedRows.map((r) => ({
      blockedAt: r.blocked_at,
      user: sanitizePublicUser(r, userId),
    })),
  });
});

// Send friend request
app.post('/api/friends/request', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const senderId = req.userId!;
  const { targetUserId } = req.body ?? {};
  if (typeof targetUserId !== 'string' || !targetUserId || targetUserId === senderId) {
    res.status(400).json({ error: 'Invalid target user.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target || !target.email_verified || (target.account_status === 'suspended' && !isOwnerSuperAdmin(target))) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (isBlockedEither(senderId, targetUserId)) {
    res.status(403).json({ error: 'Cannot send a friend request to this user.' });
    return;
  }
  if (target.friend_request_policy === 'nobody') {
    res.status(403).json({ error: 'This user is not accepting new friend requests.' });
    return;
  }
  if (areFriends(senderId, targetUserId)) {
    res.status(409).json({ error: 'You are already friends.' });
    return;
  }

  // If target already sent us a pending request, auto-accept!
  const reversePending = db
    .prepare("SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'")
    .get(targetUserId, senderId) as { id: string } | undefined;

  const now = new Date().toISOString();
  if (reversePending) {
    const [ua, ub] = pairUsers(senderId, targetUserId);
    db.prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?").run(now, reversePending.id);
    db.prepare('INSERT OR IGNORE INTO friendships (id, user_a, user_b, created_at) VALUES (?, ?, ?, ?)').run(
      crypto.randomUUID(),
      ua,
      ub,
      now
    );
    sendToUser(targetUserId, { type: 'friend:accepted', userId: senderId });
    sendToUser(senderId, { type: 'friend:accepted', userId: targetUserId });
    res.json({ status: 'accepted' });
    return;
  }

  const existing = db
    .prepare('SELECT id, status FROM friend_requests WHERE sender_id = ? AND receiver_id = ?')
    .get(senderId, targetUserId) as { id: string; status: string } | undefined;

  if (existing && existing.status === 'pending') {
    res.status(409).json({ error: 'Friend request already sent.' });
    return;
  }

  const requestId = existing?.id ?? crypto.randomUUID();
  if (existing) {
    db.prepare("UPDATE friend_requests SET status = 'pending', updated_at = ? WHERE id = ?").run(now, existing.id);
  } else {
    db.prepare(
      "INSERT INTO friend_requests (id, sender_id, receiver_id, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)"
    ).run(requestId, senderId, targetUserId, now, now);
  }

  sendToUser(targetUserId, { type: 'friend:request', requestId, fromUserId: senderId });
  res.status(201).json({ requestId, status: 'pending' });
});

// Respond to friend request
app.post('/api/friends/requests/:requestId/respond', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { requestId } = req.params;
  const { action } = req.body ?? {};
  if (action !== 'accept' && action !== 'reject' && action !== 'cancel') {
    res.status(400).json({ error: 'Invalid action.' });
    return;
  }

  const requestRow = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(requestId) as
    | { id: string; sender_id: string; receiver_id: string; status: string }
    | undefined;
  if (!requestRow || requestRow.status !== 'pending') {
    res.status(404).json({ error: 'Friend request not found or already handled.' });
    return;
  }

  const now = new Date().toISOString();
  if (action === 'cancel') {
    if (requestRow.sender_id !== userId) {
      res.status(403).json({ error: 'Only the sender can cancel this request.' });
      return;
    }
    db.prepare('DELETE FROM friend_requests WHERE id = ?').run(requestId);
    sendToUser(requestRow.receiver_id, { type: 'friend:removed', userId });
    res.json({ ok: true });
    return;
  }

  if (requestRow.receiver_id !== userId) {
    res.status(403).json({ error: 'Only the recipient can respond to this request.' });
    return;
  }

  if (action === 'accept') {
    const [ua, ub] = pairUsers(requestRow.sender_id, requestRow.receiver_id);
    db.prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?").run(now, requestId);
    db.prepare('INSERT OR IGNORE INTO friendships (id, user_a, user_b, created_at) VALUES (?, ?, ?, ?)').run(
      crypto.randomUUID(),
      ua,
      ub,
      now
    );
    sendToUser(requestRow.sender_id, { type: 'friend:accepted', userId });
    sendToUser(userId, { type: 'friend:accepted', userId: requestRow.sender_id });
    res.json({ ok: true, status: 'accepted' });
    return;
  }

  db.prepare("UPDATE friend_requests SET status = 'rejected', updated_at = ? WHERE id = ?").run(now, requestId);
  res.json({ ok: true, status: 'rejected' });
});

// Remove friend
app.delete('/api/friends/:friendId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const friendId = String(req.params.friendId);
  const [ua, ub] = pairUsers(userId, friendId);
  db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').run(ua, ub);
  db.prepare('DELETE FROM friend_requests WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)').run(
    userId,
    friendId,
    friendId,
    userId
  );
  sendToUser(friendId, { type: 'friend:removed', userId });
  res.json({ ok: true });
});

// Block / Unblock user
app.post('/api/blocks/:targetId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const targetId = String(req.params.targetId);
  if (targetId === userId) {
    res.status(400).json({ error: 'Cannot block yourself.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
    userId,
    targetId,
    now
  );
  const [ua, ub] = pairUsers(userId, targetId);
  db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').run(ua, ub);
  db.prepare('DELETE FROM friend_requests WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)').run(
    userId,
    targetId,
    targetId,
    userId
  );
  sendToUser(targetId, { type: 'friend:removed', userId });
  res.json({ ok: true });
});

app.delete('/api/blocks/:targetId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const targetId = String(req.params.targetId);
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(userId, targetId);
  res.json({ ok: true });
});

// List conversations (includes persistent pin state + sorted by latest message)
app.get('/api/conversations', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredMessages();
  const userId = req.userId!;
  const convRows = db
    .prepare(
      `SELECT c.*, cp.pinned_at AS user_pinned_at
       FROM conversations c
       LEFT JOIN conversation_pins cp ON cp.conversation_id = c.id AND cp.user_id = ?
       WHERE c.user_a = ? OR c.user_b = ?
       ORDER BY c.updated_at DESC`
    )
    .all(userId, userId, userId) as {
    id: string;
    user_a: string;
    user_b: string;
    disappearing_seconds: number;
    created_at: string;
    updated_at: string;
    user_pinned_at: string | null;
  }[];

  const items = [];
  for (const conv of convRows) {
    const peerId = conv.user_a === userId ? conv.user_b : conv.user_a;
    if (!areFriends(userId, peerId) || isBlockedEither(userId, peerId)) continue;
    const peerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(peerId) as UserRow | undefined;
    if (!peerRow) continue;

    const lastMsg = db
      .prepare(
        `SELECT m.* FROM messages m
         LEFT JOIN message_hidden mh ON mh.message_id = m.id AND mh.user_id = ?
         WHERE m.conversation_id = ? AND mh.message_id IS NULL
         ORDER BY m.created_at DESC LIMIT 1`
      )
      .get(userId, conv.id) as Record<string, unknown> | undefined;

    const unreadRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM messages m
         LEFT JOIN message_hidden mh ON mh.message_id = m.id AND mh.user_id = ?
         WHERE m.conversation_id = ? AND m.sender_id != ? AND m.read_at IS NULL AND m.deleted_for_all = 0 AND mh.message_id IS NULL`
      )
      .get(userId, conv.id, userId) as { cnt: number };

    items.push({
      id: conv.id,
      peer: sanitizePublicUser(peerRow, userId),
      disappearingSeconds: conv.disappearing_seconds,
      unreadCount: unreadRow.cnt,
      lastMessage: lastMsg ? serializeMessage(lastMsg) : null,
      isPinned: Boolean(conv.user_pinned_at),
      pinnedAt: conv.user_pinned_at ?? null,
      updatedAt: conv.updated_at,
    });
  }

  items.sort((a, b) => {
    const aTime = String(a.lastMessage?.createdAt ?? a.updatedAt ?? '');
    const bTime = String(b.lastMessage?.createdAt ?? b.updatedAt ?? '');
    return bTime.localeCompare(aTime);
  });

  res.json({ conversations: items });
});

// Pin a conversation for the logged-in user
app.post('/api/conversations/:conversationId/pin', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { conversationId } = req.params;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId) as
    | { id: string; user_a: string; user_b: string }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO conversation_pins (user_id, conversation_id, pinned_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, conversation_id) DO UPDATE SET pinned_at = excluded.pinned_at`
  ).run(userId, conversationId, nowIso);

  res.json({ ok: true, isPinned: true, pinnedAt: nowIso });
});

// Unpin a conversation for the logged-in user
app.delete('/api/conversations/:conversationId/pin', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { conversationId } = req.params;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId) as
    | { id: string; user_a: string; user_b: string }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  db.prepare('DELETE FROM conversation_pins WHERE user_id = ? AND conversation_id = ?').run(userId, conversationId);
  res.json({ ok: true, isPinned: false, pinnedAt: null });
});

// Official CHATX Updates (Announcements published by authorized super_admin)
app.get('/api/announcements', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.body, a.category, a.created_at,
              u.id AS author_id, u.display_name AS author_name, u.username AS author_username,
              u.avatar_url AS author_avatar, u.is_founder AS author_is_founder,
              ar.read_at AS user_read_at
       FROM announcements a
       JOIN users u ON u.id = a.author_id
       LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ?
       WHERE u.role = 'super_admin' AND u.is_founder = 1
       ORDER BY a.created_at DESC
       LIMIT 20`
    )
    .all(userId) as {
    id: string;
    title: string;
    body: string;
    category: string;
    created_at: string;
    author_id: string;
    author_name: string;
    author_username: string;
    author_avatar: string;
    author_is_founder: number;
    user_read_at: string | null;
  }[];

  res.json({
    announcements: rows.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      category: r.category,
      createdAt: r.created_at,
      isRead: Boolean(r.user_read_at),
      author: {
        id: r.author_id,
        displayName: r.author_name,
        username: r.author_username,
        avatarUrl: r.author_avatar,
        isFounder: Boolean(r.author_is_founder),
      },
    })),
  });
});

app.post('/api/announcements/:announcementId/read', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { announcementId } = req.params;
  const nowIso = new Date().toISOString();

  if (announcementId === 'all') {
    const allIds = db.prepare('SELECT id FROM announcements').all() as { id: string }[];
    const stmt = db.prepare(
      'INSERT OR IGNORE INTO announcement_reads (user_id, announcement_id, read_at) VALUES (?, ?, ?)'
    );
    db.transaction(() => {
      for (const row of allIds) {
        stmt.run(userId, row.id, nowIso);
      }
    })();
    res.json({ ok: true });
    return;
  }

  const exists = db.prepare('SELECT 1 FROM announcements WHERE id = ?').get(announcementId);
  if (!exists) {
    res.status(404).json({ error: 'Announcement not found.' });
    return;
  }
  db.prepare(
    'INSERT OR IGNORE INTO announcement_reads (user_id, announcement_id, read_at) VALUES (?, ?, ?)'
  ).run(userId, announcementId, nowIso);
  res.json({ ok: true });
});

// Challenge Zone: real milestone & conversation prompt challenges derived from user's real DB state
const CHATX_CHALLENGES = [
  {
    key: 'custom_avatar',
    title: 'Personalize Your Profile',
    description: 'Set a custom photo or studio portrait so approved friends recognize you right away.',
    actionLabel: 'Open Profile',
    actionTab: 'profile',
    promptText: null,
  },
  {
    key: 'first_friend',
    title: 'Grow Your Private Circle',
    description: 'Connect with at least one friend using their CHATX ID or unique username.',
    actionLabel: 'Find Friends',
    actionTab: 'friends',
    promptText: null,
  },
  {
    key: 'first_conversation',
    title: 'Start a Real Conversation',
    description: 'Send your first direct message to an approved friend in CHATX.',
    actionLabel: 'Open Chats',
    actionTab: 'chats',
    promptText: null,
  },
  {
    key: 'disappearing_timer',
    title: 'Activate Disappearing Messages',
    description: 'Configure a disappearing message timer inside any private conversation for extra privacy.',
    actionLabel: 'Open Chats',
    actionTab: 'chats',
    promptText: null,
  },
  {
    key: 'hd_photo_share',
    title: 'Share an Original HD Photo',
    description: 'Send a full-resolution HD photo in a conversation without quality loss.',
    actionLabel: 'Open Chats',
    actionTab: 'chats',
    promptText: null,
  },
  {
    key: 'icebreaker_prompt',
    title: 'Send a Conversation Spark',
    description: 'Break the silence by sending a thoughtful question directly to one of your friends.',
    actionLabel: 'Send Prompt',
    actionTab: 'chats',
    promptText: "Quick question: what's something you're excited about this week?",
  },
] as const;

app.get('/api/challenges', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const userRow = db.prepare('SELECT avatar_url FROM users WHERE id = ?').get(userId) as
    | { avatar_url: string }
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const friendCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM friendships WHERE user_a = ? OR user_b = ?').get(userId, userId) as {
      cnt: number;
    }
  ).cnt;
  const sentMsgCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM messages WHERE sender_id = ? AND deleted_for_all = 0').get(userId) as {
      cnt: number;
    }
  ).cnt;
  const disappearingCount = (
    db
      .prepare('SELECT COUNT(*) AS cnt FROM conversations WHERE (user_a = ? OR user_b = ?) AND disappearing_seconds > 0')
      .get(userId, userId) as { cnt: number }
  ).cnt;
  const hdPhotoCount = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM messages WHERE sender_id = ? AND type = 'image' AND media_quality = 'hd'")
      .get(userId) as { cnt: number }
  ).cnt;

  const manualRows = db
    .prepare('SELECT challenge_key, completed_at FROM challenge_completions WHERE user_id = ?')
    .all(userId) as { challenge_key: string; completed_at: string }[];
  const manualMap = new Map(manualRows.map((r) => [r.challenge_key, r.completed_at]));

  const autoCheck = new Map<string, boolean>([
    ['custom_avatar', userRow.avatar_url !== DEFAULT_CHATX_AVATAR],
    ['first_friend', friendCount >= 1],
    ['first_conversation', sentMsgCount >= 1],
    ['disappearing_timer', disappearingCount >= 1],
    ['hd_photo_share', hdPhotoCount >= 1],
    ['icebreaker_prompt', manualMap.has('icebreaker_prompt')],
  ]);

  const items = CHATX_CHALLENGES.map((c) => {
    const manualAt = manualMap.get(c.key) ?? null;
    const completed = Boolean(autoCheck.get(c.key) || manualAt);
    return {
      key: c.key,
      title: c.title,
      description: c.description,
      actionLabel: c.actionLabel,
      actionTab: c.actionTab,
      promptText: c.promptText,
      completed,
      completedAt: manualAt,
    };
  });

  res.json({
    challenges: items,
    completedCount: items.filter((i) => i.completed).length,
    totalCount: items.length,
  });
});

app.post('/api/challenges/:challengeKey/complete', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { challengeKey } = req.params;
  const valid = CHATX_CHALLENGES.some((c) => c.key === challengeKey);
  if (!valid) {
    res.status(400).json({ error: 'Unknown challenge.' });
    return;
  }
  const nowIso = new Date().toISOString();
  db.prepare(
    'INSERT OR IGNORE INTO challenge_completions (user_id, challenge_key, completed_at) VALUES (?, ?, ?)'
  ).run(userId, challengeKey, nowIso);
  res.json({ ok: true, completedAt: nowIso });
});

// Open or create conversation with an approved friend
app.post('/api/conversations/open', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { peerId } = req.body ?? {};
  if (typeof peerId !== 'string' || !peerId || peerId === userId) {
    res.status(400).json({ error: 'Invalid friend.' });
    return;
  }
  if (isBlockedEither(userId, peerId) || !areFriends(userId, peerId)) {
    res.status(403).json({ error: 'Only approved friends can start private conversations.' });
    return;
  }

  const [ua, ub] = pairUsers(userId, peerId);
  let conv = db.prepare('SELECT * FROM conversations WHERE user_a = ? AND user_b = ?').get(ua, ub) as
    | { id: string; user_a: string; user_b: string; disappearing_seconds: number; created_at: string; updated_at: string }
    | undefined;

  if (!conv) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO conversations (id, user_a, user_b, disappearing_seconds, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)'
    ).run(id, ua, ub, now, now);
    conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as typeof conv;
  }

  const peerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(peerId) as UserRow;
  res.json({
    conversation: {
      id: conv!.id,
      peer: sanitizePublicUser(peerRow, userId),
      disappearingSeconds: conv!.disappearing_seconds,
      updatedAt: conv!.updated_at,
    },
  });
});

// Update disappearing timer for conversation
app.patch('/api/conversations/:conversationId/disappearing', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { conversationId } = req.params;
  const { seconds } = req.body ?? {};
  const allowed = [0, 30, 300, 3600, 86400];
  if (typeof seconds !== 'number' || !allowed.includes(seconds)) {
    res.status(400).json({ error: 'Invalid disappearing message timer.' });
    return;
  }

  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId) as
    | { id: string; user_a: string; user_b: string }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  db.prepare('UPDATE conversations SET disappearing_seconds = ? WHERE id = ?').run(seconds, conversationId);
  sendToUser(conv.user_a, { type: 'conversation:settings', conversationId, disappearingSeconds: seconds });
  sendToUser(conv.user_b, { type: 'conversation:settings', conversationId, disappearingSeconds: seconds });
  res.json({ ok: true, disappearingSeconds: seconds });
});

// Get messages for a conversation
app.get('/api/conversations/:conversationId/messages', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredMessages();
  const userId = req.userId!;
  const { conversationId } = req.params;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId) as
    | { id: string; user_a: string; user_b: string }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const peerId = conv.user_a === userId ? conv.user_b : conv.user_a;
  if (!areFriends(userId, peerId) || isBlockedEither(userId, peerId)) {
    res.status(403).json({ error: 'Conversation unavailable.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT m.* FROM messages m
       LEFT JOIN message_hidden mh ON mh.message_id = m.id AND mh.user_id = ?
       WHERE m.conversation_id = ? AND mh.message_id IS NULL
       ORDER BY m.created_at ASC
       LIMIT 300`
    )
    .all(userId, conversationId) as Record<string, unknown>[];

  res.json({ messages: rows.map(serializeMessage) });
});

// Send message
app.post('/api/conversations/:conversationId/messages', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredMessages();
  const userId = req.userId!;
  const { conversationId } = req.params;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId) as
    | { id: string; user_a: string; user_b: string; disappearing_seconds: number }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const peerId = conv.user_a === userId ? conv.user_b : conv.user_a;
  if (!areFriends(userId, peerId) || isBlockedEither(userId, peerId)) {
    res.status(403).json({ error: 'You can only message approved, unblocked friends.' });
    return;
  }

  const {
    type = 'text',
    content = '',
    mediaUrl = null,
    mediaName = null,
    mediaMime = null,
    mediaSize = null,
    mediaQuality = null,
    mediaWidth = null,
    mediaHeight = null,
    replyToId = null,
    forwardedFrom = null,
    isEncrypted = false,
    iv = null,
    ciphertext = null,
  } = req.body ?? {};

  const allowedTypes = ['text', 'image', 'video', 'file', 'voice', 'sticker'];
  if (!allowedTypes.includes(type)) {
    res.status(400).json({ error: 'Unsupported message type.' });
    return;
  }

  const cleanContent = typeof content === 'string' ? content.trim().slice(0, 4000) : '';
  const hasMedia = typeof mediaUrl === 'string' && /^\/api\/media\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(mediaUrl);
  const hasCipher = Boolean(isEncrypted) && typeof iv === 'string' && typeof ciphertext === 'string';

  if (type === 'text' && !cleanContent && !hasCipher) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }
  if ((type === 'image' || type === 'video' || type === 'file' || type === 'voice') && !hasMedia) {
    res.status(400).json({ error: 'Valid media attachment is required.' });
    return;
  }

  let verifiedFileRecord:
    | {
        file_id: string;
        uploader_id: string;
        original_name: string;
        mime_type: string;
        size_bytes: number;
        quality: string;
        width: number | null;
        height: number | null;
      }
    | undefined;

  if (hasMedia && typeof mediaUrl === 'string') {
    const fileId = mediaUrl.slice('/api/media/'.length);
    verifiedFileRecord = db
      .prepare('SELECT file_id, uploader_id, original_name, mime_type, size_bytes, quality, width, height FROM media_files WHERE file_id = ?')
      .get(fileId) as typeof verifiedFileRecord;

    const canForwardExisting = Boolean(
      db
        .prepare(
          `SELECT 1 FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
           WHERE m.media_url = ? AND m.deleted_for_all = 0 AND (c.user_a = ? OR c.user_b = ?)
           LIMIT 1`
        )
        .get(mediaUrl, userId, userId)
    );

    if (verifiedFileRecord) {
      if (verifiedFileRecord.uploader_id !== userId && !canForwardExisting) {
        res.status(403).json({ error: 'You do not have permission to attach this media file.' });
        return;
      }
    } else if (!canForwardExisting) {
      res.status(403).json({ error: 'Media attachment not found or unauthorized.' });
      return;
    }
  }

  const safeReplyId =
    typeof replyToId === 'string' &&
    db.prepare('SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?').get(replyToId, conversationId)
      ? replyToId
      : null;

  const resolvedMediaQuality =
    type === 'image'
      ? verifiedFileRecord?.quality === 'hd' || mediaQuality === 'hd'
        ? 'hd'
        : 'standard'
      : null;
  const resolvedMediaWidth =
    verifiedFileRecord?.width ??
    (typeof mediaWidth === 'number' && Number.isInteger(mediaWidth) && mediaWidth > 0 && mediaWidth <= 30000
      ? mediaWidth
      : null);
  const resolvedMediaHeight =
    verifiedFileRecord?.height ??
    (typeof mediaHeight === 'number' && Number.isInteger(mediaHeight) && mediaHeight > 0 && mediaHeight <= 30000
      ? mediaHeight
      : null);

  const id = crypto.randomUUID();
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt =
    conv.disappearing_seconds > 0
      ? new Date(now.getTime() + conv.disappearing_seconds * 1000).toISOString()
      : null;

  db.prepare(
    `INSERT INTO messages (
      id, conversation_id, sender_id, type, content, media_url, media_name, media_mime, media_size,
      media_quality, media_width, media_height, reply_to_id, forwarded_from, is_encrypted, iv, ciphertext, expires_at, read_at, deleted_for_all, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`
  ).run(
    id,
    conversationId,
    userId,
    type,
    cleanContent,
    hasMedia ? mediaUrl : null,
    typeof mediaName === 'string' ? mediaName.slice(0, 180) : verifiedFileRecord?.original_name ?? null,
    verifiedFileRecord?.mime_type ?? (typeof mediaMime === 'string' ? mediaMime.slice(0, 120) : null),
    verifiedFileRecord?.size_bytes ?? (typeof mediaSize === 'number' ? mediaSize : null),
    resolvedMediaQuality,
    resolvedMediaWidth,
    resolvedMediaHeight,
    safeReplyId,
    typeof forwardedFrom === 'string' ? forwardedFrom.slice(0, 60) : null,
    hasCipher ? 1 : 0,
    hasCipher ? iv.slice(0, 128) : null,
    hasCipher ? ciphertext.slice(0, 12000) : null,
    expiresAt,
    createdAt
  );

  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(createdAt, conversationId);
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<string, unknown>;
  const serialized = serializeMessage(row);

  sendToUser(userId, { type: 'message:new', message: serialized });
  sendToUser(peerId, { type: 'message:new', message: serialized });

  res.status(201).json({ message: serialized });
});

// Mark conversation messages as read
app.post('/api/conversations/:conversationId/read', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { conversationId } = req.params;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId) as
    | { id: string; user_a: string; user_b: string }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      'UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL'
    )
    .run(now, conversationId, userId);

  if (info.changes > 0) {
    const peerId = conv.user_a === userId ? conv.user_b : conv.user_a;
    sendToUser(peerId, { type: 'message:read', conversationId, readBy: userId, readAt: now });
  }
  res.json({ ok: true });
});

// Delete message (for me or for everyone)
app.delete('/api/messages/:messageId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { messageId } = req.params;
  const scope = req.query.scope === 'everyone' ? 'everyone' : 'me';

  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId) as
    | { id: string; conversation_id: string; sender_id: string }
    | undefined;
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(msg.conversation_id) as
    | { id: string; user_a: string; user_b: string }
    | undefined;
  if (!conv || (conv.user_a !== userId && conv.user_b !== userId)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  if (scope === 'everyone') {
    if (msg.sender_id !== userId) {
      res.status(403).json({ error: 'Only the sender can delete a message for everyone.' });
      return;
    }
    db.prepare(
      "UPDATE messages SET deleted_for_all = 1, content = '', media_url = NULL, iv = NULL, ciphertext = NULL WHERE id = ?"
    ).run(messageId);
    sendToUser(conv.user_a, { type: 'message:deleted', conversationId: conv.id, messageId, scope: 'everyone' });
    sendToUser(conv.user_b, { type: 'message:deleted', conversationId: conv.id, messageId, scope: 'everyone' });
  } else {
    db.prepare('INSERT OR IGNORE INTO message_hidden (message_id, user_id) VALUES (?, ?)').run(messageId, userId);
    sendToUser(userId, { type: 'message:deleted', conversationId: conv.id, messageId, scope: 'me' });
  }

  res.json({ ok: true });
});

// ==================== SOCIAL MEDIA SYSTEM (POSTS, STORIES, COMMENTS, REPORTS) ====================

// Chronological social feed respecting privacy, friendship, and blocks
app.get('/api/social/feed', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const viewerId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(viewerId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const before = typeof req.query.before === 'string' && req.query.before.trim() ? req.query.before.trim() : null;
  const limit = 20;

  const candidateRows = (
    before
      ? db
          .prepare('SELECT * FROM social_posts WHERE created_at < ? ORDER BY created_at DESC LIMIT 120')
          .all(before)
      : db.prepare('SELECT * FROM social_posts ORDER BY created_at DESC LIMIT 120').all()
  ) as SocialPostRow[];

  const authorCache = new Map<string, UserRow | undefined>();
  const getAuthor = (id: string) => {
    if (!authorCache.has(id)) {
      authorCache.set(id, db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined);
    }
    return authorCache.get(id);
  };

  const posts: ReturnType<typeof serializeSocialPost>[] = [];
  let hasMore = false;
  for (const row of candidateRows) {
    const author = getAuthor(row.author_id);
    if (!author) continue;
    if (!canViewSocialItem(viewerId, author, row.visibility)) continue;
    if (posts.length >= limit) {
      hasMore = true;
      break;
    }
    posts.push(serializeSocialPost(row, author, viewerId, viewerIsAdmin));
  }

  res.json({ posts, hasMore });
});

// Profile photo gallery (3-column grid posts for a specific user)
app.get('/api/social/users/:targetUserId/posts', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const viewerId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(viewerId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const targetUserId = typeof req.params.targetUserId === 'string' ? req.params.targetUserId.trim() : '';

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target || !target.email_verified) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const isSelf = target.id === viewerId;
  if (!isSelf && target.account_status === 'suspended' && !isOwnerSuperAdmin(target)) {
    res.status(404).json({ error: 'User is unavailable.' });
    return;
  }
  if (!isSelf && isBlockedEither(viewerId, target.id)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const accountPrivacy = getAccountPrivacy(target);
  const friend = !isSelf && areFriends(viewerId, target.id);
  const canViewPosts = isSelf || accountPrivacy === 'public' || friend;

  if (!canViewPosts) {
    res.json({ posts: [], canViewPosts: false, accountPrivacy });
    return;
  }

  const rows = db
    .prepare('SELECT * FROM social_posts WHERE author_id = ? ORDER BY created_at DESC LIMIT 120')
    .all(target.id) as SocialPostRow[];

  const posts = rows
    .filter((r) => canViewSocialItem(viewerId, target, r.visibility))
    .map((r) => serializeSocialPost(r, target, viewerId, viewerIsAdmin));

  res.json({ posts, canViewPosts: true, accountPrivacy });
});

// Create a photo post with caption
app.post('/api/social/posts', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!authorRow) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const { mediaUrl, mediaName, mediaMime, mediaSize, mediaWidth, mediaHeight, caption, visibility } = req.body ?? {};
  if (typeof mediaUrl !== 'string' || !/^\/api\/media\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(mediaUrl)) {
    res.status(400).json({ error: 'A valid uploaded photo is required.' });
    return;
  }

  const fileId = mediaUrl.slice('/api/media/'.length);
  const fileRecord = db
    .prepare('SELECT file_id, uploader_id, original_name, mime_type, size_bytes, width, height FROM media_files WHERE file_id = ?')
    .get(fileId) as
    | {
        file_id: string;
        uploader_id: string;
        original_name: string;
        mime_type: string;
        size_bytes: number;
        width: number | null;
        height: number | null;
      }
    | undefined;

  if (!fileRecord || fileRecord.uploader_id !== userId) {
    res.status(403).json({ error: 'You do not have permission to post this media file.' });
    return;
  }
  const mimeMeta = ALLOWED_MEDIA_MIMES[fileRecord.mime_type];
  if (!mimeMeta || mimeMeta.category !== 'image') {
    res.status(400).json({ error: 'Posts currently require a valid image file (JPG, PNG, WebP, or GIF).' });
    return;
  }

  const cleanCaption = typeof caption === 'string' ? caption.trim().slice(0, 1200) : '';
  const requestedVis = visibility === 'friends' ? 'friends' : 'public';
  const effectiveVis = getAccountPrivacy(authorRow) === 'private' ? 'friends' : requestedVis;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO social_posts (id, author_id, media_url, media_name, media_mime, media_size, media_width, media_height, caption, visibility, shares_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    userId,
    mediaUrl,
    typeof mediaName === 'string' ? mediaName.slice(0, 120) : fileRecord.original_name,
    typeof mediaMime === 'string' ? mediaMime.slice(0, 80) : fileRecord.mime_type,
    typeof mediaSize === 'number' ? mediaSize : fileRecord.size_bytes,
    fileRecord.width ?? (typeof mediaWidth === 'number' && Number.isInteger(mediaWidth) ? mediaWidth : null),
    fileRecord.height ?? (typeof mediaHeight === 'number' && Number.isInteger(mediaHeight) ? mediaHeight : null),
    cleanCaption,
    effectiveVis,
    createdAt
  );

  const row = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(id) as SocialPostRow;
  res.status(201).json({ post: serializeSocialPost(row, authorRow, userId, isOwnerSuperAdmin(authorRow)) });
});

// Get single post with comments
app.get('/api/social/posts/:postId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const viewerId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(viewerId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(req.params.postId) as SocialPostRow | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(post.author_id) as UserRow | undefined;
  if (!authorRow || !canViewSocialItem(viewerId, authorRow, post.visibility)) {
    res.status(403).json({ error: 'You do not have permission to view this post.' });
    return;
  }

  const commentRows = db
    .prepare('SELECT * FROM social_post_comments WHERE post_id = ? ORDER BY created_at ASC LIMIT 200')
    .all(post.id) as { id: string; post_id: string; author_id: string; content: string; created_at: string }[];

  const comments = commentRows
    .map((c) => {
      const cAuthor = db.prepare('SELECT * FROM users WHERE id = ?').get(c.author_id) as UserRow | undefined;
      if (!cAuthor || (c.author_id !== viewerId && isBlockedEither(viewerId, c.author_id))) return null;
      return {
        id: c.id,
        postId: c.post_id,
        authorId: c.author_id,
        author: sanitizePublicUser(cAuthor, viewerId),
        content: c.content,
        canDelete: c.author_id === viewerId || post.author_id === viewerId || viewerIsAdmin,
        createdAt: c.created_at,
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  res.json({ post: serializeSocialPost(post, authorRow, viewerId, viewerIsAdmin), comments });
});

// Delete a post (owner or super_admin)
app.delete('/api/social/posts/:postId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(req.params.postId) as SocialPostRow | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (post.author_id !== userId && !viewerIsAdmin) {
    res.status(403).json({ error: 'You can only delete your own posts.' });
    return;
  }

  db.prepare('DELETE FROM social_posts WHERE id = ?').run(post.id);
  cleanupUnreferencedMediaUrl(post.media_url);
  res.json({ ok: true });
});

// Toggle like on a post
app.post('/api/social/posts/:postId/like', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(req.params.postId) as SocialPostRow | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(post.author_id) as UserRow | undefined;
  if (!authorRow || !canViewSocialItem(userId, authorRow, post.visibility)) {
    res.status(403).json({ error: 'You cannot interact with this post.' });
    return;
  }

  const existing = db
    .prepare('SELECT 1 FROM social_post_likes WHERE post_id = ? AND user_id = ?')
    .get(post.id, userId);
  let liked = false;
  if (existing) {
    db.prepare('DELETE FROM social_post_likes WHERE post_id = ? AND user_id = ?').run(post.id, userId);
    liked = false;
  } else {
    db.prepare('INSERT INTO social_post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
      post.id,
      userId,
      new Date().toISOString()
    );
    liked = true;
  }
  const likesCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM social_post_likes WHERE post_id = ?').get(post.id) as { cnt: number }
  ).cnt;
  res.json({ liked, likesCount });
});

// List post comments
app.get('/api/social/posts/:postId/comments', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const viewerId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(viewerId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(req.params.postId) as SocialPostRow | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(post.author_id) as UserRow | undefined;
  if (!authorRow || !canViewSocialItem(viewerId, authorRow, post.visibility)) {
    res.status(403).json({ error: 'You cannot view comments on this post.' });
    return;
  }

  const commentRows = db
    .prepare('SELECT * FROM social_post_comments WHERE post_id = ? ORDER BY created_at ASC LIMIT 200')
    .all(post.id) as { id: string; post_id: string; author_id: string; content: string; created_at: string }[];

  const comments = commentRows
    .map((c) => {
      const cAuthor = db.prepare('SELECT * FROM users WHERE id = ?').get(c.author_id) as UserRow | undefined;
      if (!cAuthor || (c.author_id !== viewerId && isBlockedEither(viewerId, c.author_id))) return null;
      return {
        id: c.id,
        postId: c.post_id,
        authorId: c.author_id,
        author: sanitizePublicUser(cAuthor, viewerId),
        content: c.content,
        canDelete: c.author_id === viewerId || post.author_id === viewerId || viewerIsAdmin,
        createdAt: c.created_at,
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  res.json({ comments });
});

// Add comment to a post
app.post('/api/social/posts/:postId/comments', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!userRow) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(req.params.postId) as SocialPostRow | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(post.author_id) as UserRow | undefined;
  if (!authorRow || !canViewSocialItem(userId, authorRow, post.visibility)) {
    res.status(403).json({ error: 'You cannot comment on this post.' });
    return;
  }

  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 500) : '';
  if (!content) {
    res.status(400).json({ error: 'Comment cannot be empty.' });
    return;
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare('INSERT INTO social_post_comments (id, post_id, author_id, content, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    post.id,
    userId,
    content,
    createdAt
  );

  const commentsCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM social_post_comments WHERE post_id = ?').get(post.id) as { cnt: number }
  ).cnt;

  res.status(201).json({
    comment: {
      id,
      postId: post.id,
      authorId: userId,
      author: sanitizePublicUser(userRow, userId),
      content,
      canDelete: true,
      createdAt,
    },
    commentsCount,
  });
});

// Delete a comment (comment author, post author, or super_admin)
app.delete('/api/social/comments/:commentId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const comment = db
    .prepare('SELECT * FROM social_post_comments WHERE id = ?')
    .get(req.params.commentId) as
    | { id: string; post_id: string; author_id: string }
    | undefined;
  if (!comment) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }
  const post = db.prepare('SELECT author_id FROM social_posts WHERE id = ?').get(comment.post_id) as
    | { author_id: string }
    | undefined;
  if (comment.author_id !== userId && post?.author_id !== userId && !viewerIsAdmin) {
    res.status(403).json({ error: 'You do not have permission to delete this comment.' });
    return;
  }

  db.prepare('DELETE FROM social_post_comments WHERE id = ?').run(comment.id);
  const commentsCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM social_post_comments WHERE post_id = ?').get(comment.post_id) as {
      cnt: number;
    }
  ).cnt;
  res.json({ ok: true, commentsCount });
});

// Share post (copy summary or send to an approved friend in CHATX chat)
app.post('/api/social/posts/:postId/share', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(req.params.postId) as SocialPostRow | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(post.author_id) as UserRow | undefined;
  if (!authorRow || !canViewSocialItem(userId, authorRow, post.visibility)) {
    res.status(403).json({ error: 'You do not have permission to share this post.' });
    return;
  }

  const { mode, friendId } = req.body ?? {};
  if (mode === 'chat') {
    if (typeof friendId !== 'string' || !friendId || friendId === userId) {
      res.status(400).json({ error: 'Invalid friend recipient.' });
      return;
    }
    if (!areFriends(userId, friendId) || isBlockedEither(userId, friendId)) {
      res.status(403).json({ error: 'You can only share posts with approved, unblocked friends.' });
      return;
    }
    if (!canViewSocialItem(friendId, authorRow, post.visibility)) {
      res.status(403).json({ error: "Recipient does not have access to this post due to the author's privacy settings." });
      return;
    }

    const [ua, ub] = pairUsers(userId, friendId);
    let conv = db.prepare('SELECT * FROM conversations WHERE user_a = ? AND user_b = ?').get(ua, ub) as
      | { id: string; user_a: string; user_b: string; disappearing_seconds: number }
      | undefined;
    const now = new Date();
    const nowIso = now.toISOString();
    if (!conv) {
      const cid = crypto.randomUUID();
      db.prepare(
        'INSERT INTO conversations (id, user_a, user_b, disappearing_seconds, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)'
      ).run(cid, ua, ub, nowIso, nowIso);
      conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(cid) as typeof conv;
    }

    const msgId = crypto.randomUUID();
    const expiresAt =
      conv!.disappearing_seconds > 0
        ? new Date(now.getTime() + conv!.disappearing_seconds * 1000).toISOString()
        : null;
    const shareCaption = post.caption
      ? `Shared @${authorRow.username}'s post: ${post.caption.slice(0, 220)}`
      : `Shared a photo post from @${authorRow.username}`;

    db.prepare(
      `INSERT INTO messages (
        id, conversation_id, sender_id, type, content, media_url, media_name, media_mime, media_size,
        media_quality, media_width, media_height, reply_to_id, forwarded_from, is_encrypted, iv, ciphertext, expires_at, read_at, deleted_for_all, created_at
      ) VALUES (?, ?, ?, 'image', ?, ?, ?, ?, ?, 'standard', ?, ?, NULL, ?, 0, NULL, NULL, ?, NULL, 0, ?)`
    ).run(
      msgId,
      conv!.id,
      userId,
      shareCaption,
      post.media_url,
      post.media_name ?? 'shared-post.jpg',
      post.media_mime ?? 'image/jpeg',
      post.media_size ?? null,
      post.media_width ?? null,
      post.media_height ?? null,
      `@${authorRow.username}`,
      expiresAt,
      nowIso
    );
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso, conv!.id);
    const msgRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown>;
    const serialized = serializeMessage(msgRow);
    sendToUser(userId, { type: 'message:new', message: serialized });
    sendToUser(friendId, { type: 'message:new', message: serialized });
  } else if (mode !== 'copy') {
    res.status(400).json({ error: 'Unsupported share mode.' });
    return;
  }

  db.prepare('UPDATE social_posts SET shares_count = shares_count + 1 WHERE id = ?').run(post.id);
  const updated = db.prepare('SELECT shares_count FROM social_posts WHERE id = ?').get(post.id) as { shares_count: number };
  res.json({ ok: true, sharesCount: updated.shares_count });
});

// Active stories tray (non-expired 24h stories grouped by author)
app.get('/api/social/stories', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const viewerId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(viewerId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const now = new Date().toISOString();

  const rows = db
    .prepare('SELECT * FROM social_stories WHERE expires_at > ? ORDER BY created_at ASC')
    .all(now) as SocialStoryRow[];

  const authorCache = new Map<string, UserRow | undefined>();
  const grouped = new Map<
    string,
    {
      authorRow: UserRow;
      stories: ReturnType<typeof serializeSocialStory>[];
      latestCreatedAt: string;
    }
  >();

  for (const row of rows) {
    if (!authorCache.has(row.author_id)) {
      authorCache.set(row.author_id, db.prepare('SELECT * FROM users WHERE id = ?').get(row.author_id) as UserRow | undefined);
    }
    const authorRow = authorCache.get(row.author_id);
    if (!authorRow || !canViewSocialItem(viewerId, authorRow, row.visibility)) continue;
    const serialized = serializeSocialStory(row, viewerId, viewerIsAdmin);
    const entry = grouped.get(authorRow.id);
    if (entry) {
      entry.stories.push(serialized);
      if (row.created_at > entry.latestCreatedAt) {
        entry.latestCreatedAt = row.created_at;
      }
    } else {
      grouped.set(authorRow.id, {
        authorRow,
        stories: [serialized],
        latestCreatedAt: row.created_at,
      });
    }
  }

  const groups = Array.from(grouped.values())
    .map((g) => ({
      author: sanitizePublicUser(g.authorRow, viewerId),
      stories: g.stories,
      hasUnviewed: g.authorRow.id === viewerId ? false : g.stories.some((s) => !s.isViewedByMe),
      isSelf: g.authorRow.id === viewerId,
      latestCreatedAt: g.latestCreatedAt,
    }))
    .sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
    });

  res.json({ groups });
});

// Get active stories for a specific user (used when tapping profile avatar story ring)
app.get('/api/social/users/:targetUserId/stories', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const viewerId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(viewerId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const targetUserId = typeof req.params.targetUserId === 'string' ? req.params.targetUserId.trim() : '';

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as UserRow | undefined;
  if (!target || !target.email_verified) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.id !== viewerId && isBlockedEither(viewerId, target.id)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const now = new Date().toISOString();
  const rows = db
    .prepare('SELECT * FROM social_stories WHERE author_id = ? AND expires_at > ? ORDER BY created_at ASC')
    .all(target.id, now) as SocialStoryRow[];

  const stories = rows
    .filter((r) => canViewSocialItem(viewerId, target, r.visibility))
    .map((r) => serializeSocialStory(r, viewerId, viewerIsAdmin));

  res.json({
    author: sanitizePublicUser(target, viewerId),
    stories,
  });
});

// Create a photo or short video story (auto-expires after 24 hours)
app.post('/api/social/stories', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const userId = req.userId!;
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!authorRow) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const { mediaUrl, mediaType, mediaMime, mediaSize, durationSeconds, caption, visibility } = req.body ?? {};
  if (typeof mediaUrl !== 'string' || !/^\/api\/media\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(mediaUrl)) {
    res.status(400).json({ error: 'A valid uploaded photo or video is required.' });
    return;
  }

  const fileId = mediaUrl.slice('/api/media/'.length);
  const fileRecord = db
    .prepare('SELECT file_id, uploader_id, mime_type, size_bytes FROM media_files WHERE file_id = ?')
    .get(fileId) as { file_id: string; uploader_id: string; mime_type: string; size_bytes: number } | undefined;

  if (!fileRecord || fileRecord.uploader_id !== userId) {
    res.status(403).json({ error: 'You do not have permission to use this media file.' });
    return;
  }

  const mimeMeta = ALLOWED_MEDIA_MIMES[fileRecord.mime_type];
  if (!mimeMeta || (mimeMeta.category !== 'image' && mimeMeta.category !== 'video')) {
    res.status(400).json({ error: 'Stories must be an image (JPG, PNG, WebP, GIF) or short video (MP4, WebM).' });
    return;
  }

  const resolvedMediaType: 'image' | 'video' =
    mimeMeta.category === 'video' ? 'video' : mediaType === 'video' ? 'video' : 'image';
  const defaultDuration = resolvedMediaType === 'video' ? 15 : 5;
  const safeDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds)
      ? Math.max(3, Math.min(30, Math.round(durationSeconds)))
      : defaultDuration;

  const cleanCaption = typeof caption === 'string' ? caption.trim().slice(0, 300) : '';
  const requestedVis = visibility === 'friends' ? 'friends' : 'public';
  const effectiveVis = getAccountPrivacy(authorRow) === 'private' ? 'friends' : requestedVis;
  const id = crypto.randomUUID();
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO social_stories (id, author_id, media_url, media_type, media_mime, media_size, duration_seconds, caption, visibility, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    mediaUrl,
    resolvedMediaType,
    typeof mediaMime === 'string' ? mediaMime.slice(0, 80) : fileRecord.mime_type,
    typeof mediaSize === 'number' ? mediaSize : fileRecord.size_bytes,
    safeDuration,
    cleanCaption,
    effectiveVis,
    createdAt,
    expiresAt
  );

  const row = db.prepare('SELECT * FROM social_stories WHERE id = ?').get(id) as SocialStoryRow;
  res.status(201).json({ story: serializeSocialStory(row, userId, isOwnerSuperAdmin(authorRow)) });
});

// Record story view silently (not recorded if owner views their own story)
app.post('/api/social/stories/:storyId/view', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const viewerId = req.userId!;
  const now = new Date().toISOString();
  const story = db
    .prepare('SELECT * FROM social_stories WHERE id = ? AND expires_at > ?')
    .get(req.params.storyId, now) as SocialStoryRow | undefined;
  if (!story) {
    res.status(404).json({ error: 'Story not found or expired.' });
    return;
  }
  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(story.author_id) as UserRow | undefined;
  if (!authorRow || !canViewSocialItem(viewerId, authorRow, story.visibility)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  if (story.author_id !== viewerId) {
    db.prepare(
      'INSERT OR IGNORE INTO social_story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)'
    ).run(story.id, viewerId, now);
  }
  res.json({ ok: true });
});

// Private story viewer list — strictly accessible ONLY to the story owner
app.get('/api/social/stories/:storyId/views', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const userId = req.userId!;
  const now = new Date().toISOString();
  const story = db
    .prepare('SELECT * FROM social_stories WHERE id = ? AND expires_at > ?')
    .get(req.params.storyId, now) as SocialStoryRow | undefined;
  if (!story) {
    res.status(404).json({ error: 'Story not found or expired.' });
    return;
  }
  if (story.author_id !== userId) {
    res.status(403).json({ error: 'Story viewers are strictly private to the story owner.' });
    return;
  }

  const rows = db
    .prepare('SELECT viewer_id, viewed_at FROM social_story_views WHERE story_id = ? ORDER BY viewed_at DESC')
    .all(story.id) as { viewer_id: string; viewed_at: string }[];

  const viewers = rows
    .map((r) => {
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(r.viewer_id) as UserRow | undefined;
      if (!u || isBlockedEither(userId, u.id)) return null;
      return {
        user: sanitizePublicUser(u, userId),
        viewedAt: r.viewed_at,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  res.json({ viewsCount: viewers.length, viewers });
});

// Delete a story (owner or super_admin)
app.delete('/api/social/stories/:storyId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const viewerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  const viewerIsAdmin = Boolean(viewerRow && isOwnerSuperAdmin(viewerRow));
  const story = db.prepare('SELECT * FROM social_stories WHERE id = ?').get(req.params.storyId) as SocialStoryRow | undefined;
  if (!story) {
    res.status(404).json({ error: 'Story not found.' });
    return;
  }
  if (story.author_id !== userId && !viewerIsAdmin) {
    res.status(403).json({ error: 'You can only delete your own stories.' });
    return;
  }

  db.prepare('DELETE FROM social_stories WHERE id = ?').run(story.id);
  cleanupUnreferencedMediaUrl(story.media_url);
  res.json({ ok: true });
});

// Report inappropriate post, story, comment, or user
app.post('/api/social/reports', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const reporterId = req.userId!;
  const { targetType, targetId, reason, details } = req.body ?? {};
  const allowedTargets = ['post', 'story', 'comment', 'user'];
  if (!allowedTargets.includes(targetType) || typeof targetId !== 'string' || !targetId.trim()) {
    res.status(400).json({ error: 'Invalid report target.' });
    return;
  }
  const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 80) : '';
  if (cleanReason.length < 3) {
    res.status(400).json({ error: 'Please select or enter a reason for this report.' });
    return;
  }
  const cleanDetails = typeof details === 'string' ? details.trim().slice(0, 500) : '';

  let targetOwnerId: string | null = null;
  if (targetType === 'post') {
    const p = db.prepare('SELECT author_id FROM social_posts WHERE id = ?').get(targetId) as { author_id: string } | undefined;
    if (!p) {
      res.status(404).json({ error: 'Reported post not found.' });
      return;
    }
    targetOwnerId = p.author_id;
  } else if (targetType === 'story') {
    const s = db.prepare('SELECT author_id FROM social_stories WHERE id = ?').get(targetId) as { author_id: string } | undefined;
    if (!s) {
      res.status(404).json({ error: 'Reported story not found.' });
      return;
    }
    targetOwnerId = s.author_id;
  } else if (targetType === 'comment') {
    const c = db.prepare('SELECT author_id FROM social_post_comments WHERE id = ?').get(targetId) as
      | { author_id: string }
      | undefined;
    if (!c) {
      res.status(404).json({ error: 'Reported comment not found.' });
      return;
    }
    targetOwnerId = c.author_id;
  } else if (targetType === 'user') {
    const u = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId) as { id: string } | undefined;
    if (!u) {
      res.status(404).json({ error: 'Reported user not found.' });
      return;
    }
    targetOwnerId = u.id;
  }

  if (targetOwnerId === reporterId) {
    res.status(400).json({ error: 'You cannot report your own content.' });
    return;
  }

  const duplicate = db
    .prepare(
      "SELECT 1 FROM social_reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'pending'"
    )
    .get(reporterId, targetType, targetId);
  if (duplicate) {
    res.status(409).json({ error: 'You have already reported this content. Our moderation team will review it.' });
    return;
  }

  const reportId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO social_reports (id, reporter_id, target_type, target_id, target_owner_id, reason, details, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(reportId, reporterId, targetType, targetId, targetOwnerId, cleanReason, cleanDetails, new Date().toISOString());

  res.status(201).json({ ok: true, reportId });
});

async function saveValidatedMediaBuffer(params: {
  uploaderId: string;
  buffer: Buffer;
  baseMime: string;
  fileName?: string;
  quality?: unknown;
  width?: unknown;
  height?: unknown;
}): Promise<
  | {
      ok: true;
      mediaUrl: string;
      mediaName: string;
      mediaMime: string;
      mediaSize: number;
      mediaQuality: 'standard' | 'hd';
      mediaWidth: number | null;
      mediaHeight: number | null;
      category: 'image' | 'video' | 'voice' | 'file';
    }
  | { ok: false; status: number; error: string }
> {
  const { uploaderId, buffer, baseMime, fileName, quality, width, height } = params;
  const meta = ALLOWED_MEDIA_MIMES[baseMime];
  if (!meta) {
    return { ok: false, status: 400, error: `Unsupported file type (${baseMime || 'unknown'}).` };
  }

  const parsedQuality: 'standard' | 'hd' = meta.category === 'image' && quality === 'hd' ? 'hd' : 'standard';
  const maxBytes =
    meta.category === 'video' || (meta.category === 'image' && parsedQuality === 'hd')
      ? 25 * 1024 * 1024
      : 12 * 1024 * 1024;
  const maxLabel =
    meta.category === 'video' || (meta.category === 'image' && parsedQuality === 'hd') ? '25 MB' : '12 MB';

  if (buffer.length === 0 || buffer.length > maxBytes) {
    return {
      ok: false,
      status: buffer.length > maxBytes ? 413 : 400,
      error: `File must be between 1 byte and ${maxLabel}.`,
    };
  }

  if (meta.category === 'image' && !matchesAvatarSignature(buffer, baseMime)) {
    return {
      ok: false,
      status: 400,
      error: 'Image contents do not match a valid JPG, PNG, WebP, or GIF file.',
    };
  }

  if (meta.category === 'video' && !matchesVideoSignature(buffer, baseMime)) {
    return {
      ok: false,
      status: 400,
      error: 'Video contents do not match a valid MP4 or WebM file.',
    };
  }

  const fileId = `${crypto.randomUUID()}.${meta.ext}`;
  const safeWidth =
    typeof width === 'number' && Number.isInteger(width) && width > 0 && width <= 30000 ? width : null;
  const safeHeight =
    typeof height === 'number' && Number.isInteger(height) && height > 0 && height <= 30000 ? height : null;
  const safeName = typeof fileName === 'string' && fileName.trim() ? fileName.trim().slice(0, 120) : fileId;

  try {
    await storeMediaObject(UPLOADS_DIR, fileId, buffer, baseMime);
  } catch (err) {
    console.error('[CHATX Storage] Upload failed:', err instanceof Error ? err.message : String(err));
    return { ok: false, status: 500, error: 'Failed to store uploaded media securely.' };
  }

  db.prepare(
    `INSERT INTO media_files (id, file_id, uploader_id, original_name, mime_type, size_bytes, quality, width, height, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    fileId,
    uploaderId,
    safeName,
    baseMime,
    buffer.length,
    parsedQuality,
    safeWidth,
    safeHeight,
    new Date().toISOString()
  );

  return {
    ok: true,
    mediaUrl: `/api/media/${fileId}`,
    mediaName: safeName,
    mediaMime: baseMime,
    mediaSize: buffer.length,
    mediaQuality: parsedQuality,
    mediaWidth: safeWidth,
    mediaHeight: safeHeight,
    category: meta.category,
  };
}

// Upload binary media directly with XHR progress support (up to 25 MB for HD photos & short story videos)
app.post(
  '/api/media/upload',
  requireAuth,
  requireVerifiedEmail,
  express.raw({ type: () => true, limit: '26mb' }),
  async (req: AuthenticatedRequest, res) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const rawMime = String(req.headers['content-type'] || '');
    const baseMime = rawMime.split(';')[0].trim().toLowerCase();
    let decodedName = '';
    const headerName = req.headers['x-file-name'];
    if (typeof headerName === 'string') {
      try {
        decodedName = decodeURIComponent(headerName);
      } catch {
        decodedName = headerName;
      }
    }
    const qualityHeader = req.headers['x-media-quality'];
    const widthVal = Number(req.headers['x-media-width']);
    const heightVal = Number(req.headers['x-media-height']);

    const result = await saveValidatedMediaBuffer({
      uploaderId: req.userId!,
      buffer,
      baseMime,
      fileName: decodedName,
      quality: qualityHeader,
      width: Number.isFinite(widthVal) ? Math.round(widthVal) : undefined,
      height: Number.isFinite(heightVal) ? Math.round(heightVal) : undefined,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.status(201).json({
      mediaUrl: result.mediaUrl,
      mediaName: result.mediaName,
      mediaMime: result.mediaMime,
      mediaSize: result.mediaSize,
      mediaQuality: result.mediaQuality,
      mediaWidth: result.mediaWidth,
      mediaHeight: result.mediaHeight,
      category: result.category,
    });
  }
);

app.use((err: { type?: string; status?: number }, req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.too.large' && req.path.startsWith('/api/media')) {
    res.status(413).json({ error: 'File exceeds the maximum allowed upload size (25 MB max).' });
    return;
  }
  next(err);
});

// Upload media safely (authenticated base64 JSON payload)
app.post('/api/media', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const { fileName, mimeType, base64Data, quality, width, height } = req.body ?? {};
  if (typeof mimeType !== 'string' || typeof base64Data !== 'string') {
    res.status(400).json({ error: 'Invalid upload payload.' });
    return;
  }

  const baseMime = mimeType.split(';')[0].trim().toLowerCase();
  const cleanedBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buffer = Buffer.from(cleanedBase64, 'base64');

  const result = await saveValidatedMediaBuffer({
    uploaderId: req.userId!,
    buffer,
    baseMime,
    fileName: typeof fileName === 'string' ? fileName : undefined,
    quality,
    width: typeof width === 'number' ? Math.round(width) : undefined,
    height: typeof height === 'number' ? Math.round(height) : undefined,
  });

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.status(201).json({
    mediaUrl: result.mediaUrl,
    mediaName: result.mediaName,
    mediaMime: result.mediaMime,
    mediaSize: result.mediaSize,
    mediaQuality: result.mediaQuality,
    mediaWidth: result.mediaWidth,
    mediaHeight: result.mediaHeight,
    category: result.category,
  });
});

// Serve custom profile avatars securely with auth + block checks + path confinement
app.get('/api/avatars/:fileId', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res) => {
  const requesterId = req.userId!;
  const fileId = String(req.params.fileId);
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(fileId)) {
    res.status(400).json({ error: 'Invalid avatar identifier.' });
    return;
  }

  const avatarUrl = `/api/avatars/${fileId}`;
  const owner = db.prepare('SELECT id FROM users WHERE avatar_url = ?').get(avatarUrl) as { id: string } | undefined;
  if (!owner) {
    res.status(404).json({ error: 'Avatar not found.' });
    return;
  }
  if (owner.id !== requesterId && hasBlocked(owner.id, requesterId)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const resolvedPath = path.resolve(AVATARS_DIR, fileId);
  if (!resolvedPath.startsWith(AVATARS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Avatar file not found.' });
    return;
  }

  const ext = fileId.split('.').pop()?.toLowerCase() ?? 'jpg';
  const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  fs.createReadStream(resolvedPath).pipe(res);
});

// Serve media securely with strict auth + privacy checks + path confinement + Range streaming
app.get('/api/media/:fileId', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  purgeExpiredStories();
  const userId = req.userId!;
  const fileId = String(req.params.fileId);
  if (!/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(fileId)) {
    res.status(400).json({ error: 'Invalid file identifier.' });
    return;
  }

  const mediaUrl = `/api/media/${fileId}`;
  const participantConvs = db
    .prepare(
      `SELECT DISTINCT c.user_a, c.user_b FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       LEFT JOIN message_hidden mh ON mh.message_id = m.id AND mh.user_id = ?
       WHERE m.media_url = ? AND m.deleted_for_all = 0 AND (c.user_a = ? OR c.user_b = ?) AND mh.message_id IS NULL`
    )
    .all(userId, mediaUrl, userId, userId) as { user_a: string; user_b: string }[];

  const hasAuthorizedParticipantConv = participantConvs.some(
    (c) => !isBlockedEither(c.user_a, c.user_b)
  );

  // Check social posts authorization
  const postRefs = db
    .prepare('SELECT author_id, visibility FROM social_posts WHERE media_url = ?')
    .all(mediaUrl) as { author_id: string; visibility: string }[];
  const hasAuthorizedSocialPost = postRefs.some((p) => {
    const author = db.prepare('SELECT * FROM users WHERE id = ?').get(p.author_id) as UserRow | undefined;
    return author ? canViewSocialItem(userId, author, p.visibility) : false;
  });

  // Check active (non-expired 24h) social stories authorization
  const nowIso = new Date().toISOString();
  const storyRefs = db
    .prepare('SELECT author_id, visibility FROM social_stories WHERE media_url = ? AND expires_at > ?')
    .all(mediaUrl, nowIso) as { author_id: string; visibility: string }[];
  const hasAuthorizedSocialStory = storyRefs.some((s) => {
    const author = db.prepare('SELECT * FROM users WHERE id = ?').get(s.author_id) as UserRow | undefined;
    return author ? canViewSocialItem(userId, author, s.visibility) : false;
  });

  const mediaMeta = db
    .prepare('SELECT uploader_id, original_name, mime_type FROM media_files WHERE file_id = ?')
    .get(fileId) as { uploader_id: string; original_name: string; mime_type: string } | undefined;

  const isUploaderWithoutDelete = Boolean(mediaMeta && mediaMeta.uploader_id === userId);

  if (!hasAuthorizedParticipantConv && !hasAuthorizedSocialPost && !hasAuthorizedSocialStory && !isUploaderWithoutDelete) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const ext = fileId.split('.').pop()?.toLowerCase() ?? '';
  const mimeEntry = Object.entries(ALLOWED_MEDIA_MIMES).find(([, val]) => val.ext === ext);
  const contentType = mediaMeta?.mime_type || (mimeEntry ? mimeEntry[0] : 'application/octet-stream');
  const forceDownload = req.query.download === '1';
  const isInline = !forceDownload && mimeEntry && mimeEntry[1].category !== 'file';
  const safeDownloadName = (mediaMeta?.original_name || fileId).replace(/["\r\n\\]/g, '_');
  const contentDisposition = isInline ? 'inline' : `attachment; filename="${safeDownloadName}"`;

  const streamed = await streamMediaObject({
    uploadsDir: UPLOADS_DIR,
    fileId,
    contentType,
    contentDisposition,
    rangeHeader: typeof req.headers.range === 'string' ? req.headers.range : undefined,
    res,
  });

  if (!streamed) {
    res.status(404).json({ error: 'Media not found.' });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
  if (pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

wss.on('connection', (ws) => {
  let authedUserId: string | null = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as {
        type?: string;
        token?: string;
        conversationId?: string;
        isTyping?: boolean;
      };

      if (msg.type === 'auth') {
        const uid = typeof msg.token === 'string' ? verifyToken(msg.token) : null;
        if (!uid) {
          ws.send(JSON.stringify({ type: 'auth:error' }));
          ws.close();
          return;
        }
        const wsUser = db
          .prepare('SELECT id, email, role, is_founder, account_status, email_verified FROM users WHERE id = ?')
          .get(uid) as
          | Pick<UserRow, 'id' | 'email' | 'role' | 'is_founder' | 'account_status' | 'email_verified'>
          | undefined;
        if (
          !wsUser ||
          !wsUser.email_verified ||
          (!isOwnerSuperAdmin(wsUser) && wsUser.account_status === 'suspended')
        ) {
          ws.send(JSON.stringify({ type: 'auth:error', code: wsUser && !wsUser.email_verified ? 'EMAIL_NOT_VERIFIED' : undefined }));
          ws.close();
          return;
        }
        authedUserId = uid;
        let set = activeSockets.get(uid);
        if (!set) {
          set = new Set();
          activeSockets.set(uid, set);
        }
        set.add(ws);
        db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), uid);
        ws.send(JSON.stringify({ type: 'auth:ok', userId: uid }));
        broadcastPresenceToFriends(uid);
        return;
      }

      if (!authedUserId) return;

      if (msg.type === 'typing' && typeof msg.conversationId === 'string') {
        const conv = db.prepare('SELECT user_a, user_b FROM conversations WHERE id = ?').get(msg.conversationId) as
          | { user_a: string; user_b: string }
          | undefined;
        if (!conv || (conv.user_a !== authedUserId && conv.user_b !== authedUserId)) return;
        const peerId = conv.user_a === authedUserId ? conv.user_b : conv.user_a;
        if (areFriends(authedUserId, peerId) && !isBlockedEither(authedUserId, peerId)) {
          sendToUser(peerId, {
            type: 'typing:update',
            conversationId: msg.conversationId,
            userId: authedUserId,
            isTyping: Boolean(msg.isTyping),
          });
        }
      }
    } catch {
      // Ignore malformed payloads
    }
  });

  ws.on('close', () => {
    if (!authedUserId) return;
    const set = activeSockets.get(authedUserId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) activeSockets.delete(authedUserId);
    }
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), authedUserId);
    broadcastPresenceToFriends(authedUserId);
  });
});

async function start() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
        ws: { server, path: '/vite-ws' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CHATX server running on http://0.0.0.0:${PORT}`);
  });
}

start();
