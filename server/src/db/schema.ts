/**
 * SQLite 表结构。
 * 所有时间统一存 ISO 8601 字符串，计数类字段冗余保存在主表里，写入时同步维护。
 */
export const EDITORIAL_TABLE = `CREATE TABLE IF NOT EXISTS editorial_submissions (
  id TEXT PRIMARY KEY REFERENCES chapter_revisions(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  book_id TEXT NOT NULL REFERENCES books(id),
  kind TEXT NOT NULL CHECK(kind IN ('chapter','revise','list','unlist','pause','complete','resume','outline')),
  request_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('initial','final','returned','withdrawn','approved','scheduled','published','failed')),
  mode TEXT NOT NULL CHECK(mode IN ('immediate','hold','schedule')),
  scheduled_at TEXT,
  published_chapter_id TEXT REFERENCES chapters(id),
  first_reviewer TEXT REFERENCES users(id),
  owner_id TEXT REFERENCES users(id),
  expires INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(author_id,request_id)
);`

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  handle          TEXT NOT NULL UNIQUE,
  email           TEXT UNIQUE,
  password_hash   TEXT,
  password_salt   TEXT,
  hue             INTEGER NOT NULL DEFAULT 0,
  avatar_url      TEXT,
  bio             TEXT NOT NULL DEFAULT '',
  role            TEXT NOT NULL DEFAULT 'reader',
  badges          TEXT NOT NULL DEFAULT '[]',
  followers_count INTEGER NOT NULL DEFAULT 0,
  following_count INTEGER NOT NULL DEFAULT 0,
  location        TEXT,
  joined_at       TEXT NOT NULL,
  exp             INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS users_name_login ON users(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS users_handle_login ON users(handle COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS users_email_login ON users(email COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS staff_duties (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  duty TEXT NOT NULL CHECK(duty IN ('editor','managing_editor','support','operations')),
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  granted_at TEXT NOT NULL,
  PRIMARY KEY (user_id,duty)
);
CREATE INDEX IF NOT EXISTS staff_duties_by_duty ON staff_duties(duty,user_id);

CREATE TABLE IF NOT EXISTS verified_emails (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  verified_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reader_invitations (
  digest TEXT PRIMARY KEY,
  inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reader_invitation_expiry ON reader_invitations(expires_at);

CREATE TABLE IF NOT EXISTS email_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  digest TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE(email, purpose)
);
CREATE INDEX IF NOT EXISTS email_challenges_expiry ON email_challenges(expires_at);

CREATE TABLE IF NOT EXISTS tieba_reviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  followed_bars TEXT NOT NULL,
  profile_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS tieba_review_active ON tieba_reviews(user_id) WHERE status != 'rejected';
CREATE INDEX IF NOT EXISTS tieba_review_queue ON tieba_reviews(status, created_at);
CREATE INDEX IF NOT EXISTS tieba_review_history ON tieba_reviews(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tieba_review_proofs (
  review_id TEXT PRIMARY KEY REFERENCES tieba_reviews(id) ON DELETE CASCADE,
  image BLOB,
  image_key TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tieba_visibility (
  review_id TEXT PRIMARY KEY REFERENCES tieba_reviews(id) ON DELETE CASCADE,
  badge INTEGER NOT NULL,
  nickname INTEGER NOT NULL,
  followed_bars INTEGER NOT NULL,
  profile_url INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS author_applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  statement TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_author_request ON author_applications(user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS author_request_history ON author_applications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS author_request_queue ON author_applications(status, created_at);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  user_agent  TEXT,
  ip          TEXT,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS account_factors (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sealed TEXT NOT NULL,
  pending_session TEXT,
  expires_at INTEGER,
  last_counter INTEGER NOT NULL DEFAULT -1,
  enabled_at TEXT
);
CREATE TABLE IF NOT EXISTS recovery_codes (
  user_id TEXT NOT NULL REFERENCES account_factors(user_id) ON DELETE CASCADE,
  digest TEXT NOT NULL,
  PRIMARY KEY(user_id,digest)
);
CREATE TABLE IF NOT EXISTS trusted_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES account_factors(user_id) ON DELETE CASCADE,
  digest TEXT NOT NULL UNIQUE,
  agent TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trusted_by_user ON trusted_devices(user_id,expires_at);
CREATE TABLE IF NOT EXISTS closure_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  works TEXT NOT NULL CHECK(works IN ('keep','unlist')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','withdrawn','approved','rejected')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewer_id TEXT REFERENCES users(id),
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_closure ON closure_requests(user_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS closure_by_user ON closure_requests(user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS content_sources (
  origin TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('author','book','chapter')),
  source_id TEXT NOT NULL,
  local_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  PRIMARY KEY(origin, kind, source_id),
  UNIQUE(kind, local_id)
);

CREATE TABLE IF NOT EXISTS books (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  author          TEXT NOT NULL,
  author_id       TEXT NOT NULL REFERENCES users(id),
  category        TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'serial',
  word_count      REAL NOT NULL DEFAULT 0,
  chapters_count  INTEGER NOT NULL DEFAULT 0,
  format          TEXT NOT NULL DEFAULT 'novel',
  page_count      INTEGER NOT NULL DEFAULT 0,
  views           INTEGER NOT NULL DEFAULT 0,
  rating          REAL NOT NULL DEFAULT 0,
  rating_count    INTEGER NOT NULL DEFAULT 0,
  votes           INTEGER NOT NULL DEFAULT 0,
  likes           INTEGER NOT NULL DEFAULT 0,
  followers       INTEGER NOT NULL DEFAULT 0,
  synopsis        TEXT NOT NULL DEFAULT '',
  hue             INTEGER NOT NULL DEFAULT 210,
  updated_at      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  featured        TEXT,
  hot             REAL NOT NULL DEFAULT 0,
  trend           INTEGER NOT NULL DEFAULT 0,
  tagline         TEXT,
  cover_url       TEXT,
  hero            TEXT,
  place           TEXT,
  item            TEXT,
  visibility      TEXT NOT NULL DEFAULT 'public'
);
CREATE INDEX IF NOT EXISTS idx_books_category ON books(category);
CREATE INDEX IF NOT EXISTS idx_books_hot ON books(hot DESC);
CREATE INDEX IF NOT EXISTS idx_books_created ON books(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_author ON books(author_id);

CREATE TABLE IF NOT EXISTS book_tags (
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  tag     TEXT NOT NULL,
  PRIMARY KEY (book_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_book_tags_tag ON book_tags(tag);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES categories(id),
  position INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
);
INSERT OR IGNORE INTO categories(id,position) VALUES ('玄幻奇幻',0),('都市现实',3),('玄幻',4),('仙侠',5),('奇幻',6),('科幻',7),
  ('悬疑',8),('言情',9),('历史',10),('都市',11),('轻小说',12),('文学',13),('游戏',14),('无限流',15);
INSERT OR IGNORE INTO categories(id,parent_id,position) VALUES ('东方玄幻','玄幻奇幻',1),('西方奇幻','玄幻奇幻',2);
CREATE TABLE IF NOT EXISTS tag_groups (
  tag TEXT PRIMARY KEY,
  group_name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tag_aliases (
  alias TEXT PRIMARY KEY,
  tag TEXT NOT NULL CHECK(tag!=alias)
);
CREATE INDEX IF NOT EXISTS idx_tag_alias_target ON tag_aliases(tag);
CREATE VIEW IF NOT EXISTS catalog_tags AS
  SELECT DISTINCT t.book_id,COALESCE(a.tag,t.tag) AS tag FROM book_tags t LEFT JOIN tag_aliases a ON a.alias=t.tag;
CREATE TABLE IF NOT EXISTS standard_editions (
  id INTEGER PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL,
  published_at TEXT NOT NULL,
  publisher_id TEXT REFERENCES users(id) ON DELETE SET NULL
);
INSERT OR IGNORE INTO standard_editions(id,version,content,published_at) VALUES(1,'V1.3',
  '符合海风团文创基本准则。'||char(10)||'符合有男不玩ML吧理念。'||char(10)||'爱国，爱党，文明写文。','');

CREATE TABLE IF NOT EXISTS chapters (
  id           TEXT PRIMARY KEY,
  book_id      TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_index INTEGER NOT NULL,
  title        TEXT NOT NULL,
  volume       TEXT NOT NULL DEFAULT '',
  page_count   INTEGER NOT NULL DEFAULT 0,
  word_count   INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  is_demo      INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'published',
  views        INTEGER NOT NULL DEFAULT 0,
  hot          TEXT,
  UNIQUE (book_id, chapter_index)
);
CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id, chapter_index);

CREATE TABLE IF NOT EXISTS reading_guides (
  book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  route TEXT NOT NULL,
  source TEXT NOT NULL,
  heroine_count INTEGER NOT NULL CHECK (heroine_count >= 0),
  pace TEXT NOT NULL,
  relations TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1))
);

CREATE TABLE IF NOT EXISTS guide_characters (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES reading_guides(book_id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  traits TEXT NOT NULL,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS guide_cast_by_book ON guide_characters(book_id,chapter_id);

CREATE TABLE IF NOT EXISTS character_votes (
  book_id TEXT NOT NULL REFERENCES reading_guides(book_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES guide_characters(id) ON DELETE CASCADE,
  PRIMARY KEY (book_id, user_id)
);
CREATE INDEX IF NOT EXISTS character_vote_counts ON character_votes(character_id);

CREATE TABLE IF NOT EXISTS guide_submissions (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guide TEXT NOT NULL,
  authorization TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS pending_book_guide ON guide_submissions(book_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS guide_history ON guide_submissions(book_id,created_at DESC);
CREATE INDEX IF NOT EXISTS guide_queue ON guide_submissions(status,created_at);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  origin TEXT NOT NULL,
  book_id TEXT REFERENCES books(id) ON DELETE SET NULL,
  chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open',
  screenshot BLOB,
  screenshot_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_owner ON support_tickets(user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS ticket_book ON support_tickets(book_id,category);
CREATE INDEX IF NOT EXISTS ticket_date ON support_tickets(updated_at DESC);
CREATE TABLE IF NOT EXISTS support_assignments (
  ticket_id TEXT PRIMARY KEY REFERENCES support_tickets(id) ON DELETE CASCADE,
  assignee TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS support_by_agent ON support_assignments(assignee,ticket_id);
CREATE TRIGGER IF NOT EXISTS release_support_duty AFTER DELETE ON staff_duties
WHEN OLD.duty='support' AND NOT EXISTS (SELECT 1 FROM users WHERE id=OLD.user_id AND role='admin')
BEGIN
  DELETE FROM support_assignments WHERE assignee=OLD.user_id;
END;
CREATE TRIGGER IF NOT EXISTS release_support_account AFTER UPDATE OF role,status ON users
WHEN NEW.status!='active' OR (NEW.role!='admin' AND NOT EXISTS (SELECT 1 FROM staff_duties WHERE user_id=NEW.id AND duty='support'))
BEGIN
  DELETE FROM support_assignments WHERE assignee=NEW.id;
END;
CREATE TABLE IF NOT EXISTS support_details (
  ticket_id TEXT PRIMARY KEY REFERENCES support_tickets(id) ON DELETE CASCADE,
  subject TEXT,
  browser TEXT,
  screen TEXT
);
CREATE TABLE IF NOT EXISTS support_extra_images (
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  image BLOB,
  image_key TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(ticket_id,position)
);
CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_mail (
  message_id INTEGER PRIMARY KEY REFERENCES support_messages(id) ON DELETE CASCADE,
  address_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('sending','sent','failed','unknown')),
  attempts INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_thread ON support_messages(ticket_id,id);
CREATE TABLE IF NOT EXISTS support_receipts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  message_id INTEGER NOT NULL UNIQUE REFERENCES support_messages(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  PRIMARY KEY(user_id,request_id)
);

CREATE TABLE IF NOT EXISTS publication_receipts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, request_id)
);

CREATE TABLE IF NOT EXISTS chapter_art (
  chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  pictures TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paragraphs (
  chapter_id  TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  para_index  INTEGER NOT NULL,
  content     TEXT NOT NULL,
  PRIMARY KEY (chapter_id, para_index)
);

CREATE TABLE IF NOT EXISTS comments (
  id               TEXT PRIMARY KEY,
  target_type      TEXT NOT NULL,
  target_id        TEXT NOT NULL,
  author_id        TEXT NOT NULL REFERENCES users(id),
  content          TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  likes            INTEGER NOT NULL DEFAULT 0,
  reply_to_id      TEXT,
  reply_to_user_id TEXT,
  book_id          TEXT,
  chapter_id       TEXT,
  para_index       INTEGER,
  status           TEXT NOT NULL DEFAULT 'visible',
  deleted_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_comments_target ON comments(target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_chapter ON comments(chapter_id, para_index);

CREATE TABLE IF NOT EXISTS circle_comments (
  comment_id TEXT PRIMARY KEY REFERENCES comments(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS circle_topic_date ON circle_comments(topic,created_at DESC);
CREATE INDEX IF NOT EXISTS circle_date ON circle_comments(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_book ON comments(book_id);
CREATE INDEX IF NOT EXISTS idx_comments_author ON comments(author_id);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(reply_to_id, status);
CREATE INDEX IF NOT EXISTS idx_comments_discussion ON comments(target_type, target_id, reply_to_id, created_at, id) WHERE status = 'visible';
CREATE INDEX IF NOT EXISTS idx_comments_root_hot ON comments(target_type, target_id, likes DESC, created_at DESC, id DESC) WHERE status = 'visible' AND reply_to_id IS NULL;
CREATE TABLE IF NOT EXISTS detached_paragraph_comments (
  comment_id TEXT PRIMARY KEY REFERENCES comments(id) ON DELETE CASCADE,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  text_hash TEXT NOT NULL,
  original_index INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_detached_chapter ON detached_paragraph_comments(chapter_id);

CREATE TABLE IF NOT EXISTS paragraph_comment_pins (
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  para_index INTEGER NOT NULL,
  comment_id TEXT NOT NULL UNIQUE REFERENCES comments(id) ON DELETE CASCADE,
  PRIMARY KEY (chapter_id, para_index)
);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id         TEXT PRIMARY KEY,
  author_id  TEXT NOT NULL REFERENCES users(id),
  content    TEXT NOT NULL,
  book_id    TEXT,
  quote      TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  likes      INTEGER NOT NULL DEFAULT 0,
  reposts    INTEGER NOT NULL DEFAULT 0,
  repost_of  TEXT,
  status     TEXT NOT NULL DEFAULT 'visible',
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_book ON posts(book_id);
CREATE INDEX IF NOT EXISTS idx_posts_repost ON posts(repost_of);

CREATE TABLE IF NOT EXISTS post_topics (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  topic   TEXT NOT NULL,
  PRIMARY KEY (post_id, topic)
);
CREATE INDEX IF NOT EXISTS idx_post_topics_topic ON post_topics(topic);

CREATE TABLE IF NOT EXISTS book_likes (
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (book_id, user_id)
);

CREATE TABLE IF NOT EXISTS post_likes (
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  author_id  TEXT NOT NULL REFERENCES users(id),
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  likes      INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'visible',
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reviews_book ON reviews(book_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_author ON reviews(author_id);

CREATE TABLE IF NOT EXISTS review_likes (
  review_id  TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (review_id, user_id)
);

CREATE TABLE IF NOT EXISTS booklists (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  creator_id  TEXT NOT NULL REFERENCES users(id),
  likes       INTEGER NOT NULL DEFAULT 0,
  saves       INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  tags        TEXT NOT NULL DEFAULT '[]',
  status      TEXT NOT NULL DEFAULT 'visible'
);
CREATE INDEX IF NOT EXISTS idx_booklists_created ON booklists(created_at DESC);

CREATE TABLE IF NOT EXISTS booklist_items (
  list_id  TEXT NOT NULL REFERENCES booklists(id) ON DELETE CASCADE,
  book_id  TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  recommendation TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (list_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_booklist_by_book ON booklist_items(book_id, list_id);
CREATE TABLE IF NOT EXISTS featured_lists (
  list_id TEXT PRIMARY KEY REFERENCES booklists(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS booklist_likes (
  list_id    TEXT NOT NULL REFERENCES booklists(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (list_id, user_id)
);

CREATE TABLE IF NOT EXISTS booklist_saves (
  list_id    TEXT NOT NULL REFERENCES booklists(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (list_id, user_id)
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (follower_id, following_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  actor_id   TEXT,
  link       TEXT,
  book_id    TEXT,
  created_at TEXT NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0,
  read_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, is_read);
CREATE TABLE IF NOT EXISTS notice_order (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id TEXT NOT NULL UNIQUE REFERENCES notifications(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS notice_order_insert AFTER INSERT ON notifications BEGIN
  INSERT INTO notice_order(notice_id) VALUES(new.id);
END;
CREATE TABLE IF NOT EXISTS notice_read_versions (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS notice_unread_again AFTER UPDATE OF is_read ON notifications
WHEN old.is_read=1 AND new.is_read=0 BEGIN
  INSERT INTO notice_read_versions(user_id,version) VALUES(new.user_id,1)
    ON CONFLICT(user_id) DO UPDATE SET version=version+1;
END;

CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  like_enabled   INTEGER NOT NULL DEFAULT 1,
  comment_enabled INTEGER NOT NULL DEFAULT 1,
  follow_enabled INTEGER NOT NULL DEFAULT 1,
  update_enabled INTEGER NOT NULL DEFAULT 1,
  system_enabled INTEGER NOT NULL DEFAULT 1,
  level_enabled  INTEGER NOT NULL DEFAULT 1,
  mention_enabled INTEGER NOT NULL DEFAULT 1,
  review_enabled INTEGER NOT NULL DEFAULT 1,
  creation_enabled INTEGER NOT NULL DEFAULT 1,
  support_enabled INTEGER NOT NULL DEFAULT 1,
  management_enabled INTEGER NOT NULL DEFAULT 1,
  retention_days INTEGER NOT NULL DEFAULT 0,
  quiet          INTEGER NOT NULL DEFAULT 0,
  quiet_start    TEXT NOT NULL DEFAULT '23:00',
  quiet_end      TEXT NOT NULL DEFAULT '08:00',
  email_digest   INTEGER NOT NULL DEFAULT 0,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shelf_items (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id  TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  pinned   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, book_id)
);

CREATE TABLE IF NOT EXISTS shelf_preferences (
  user_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  reading_state TEXT CHECK(reading_state IN ('planned','reading','finished')),
  notify INTEGER NOT NULL DEFAULT 1 CHECK(notify IN (0,1)),
  PRIMARY KEY (user_id,book_id),
  FOREIGN KEY (user_id,book_id) REFERENCES shelf_items(user_id,book_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS shelf_silenced ON shelf_preferences(book_id,user_id) WHERE notify=0;
CREATE TABLE IF NOT EXISTS chapter_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  seen_version TEXT NOT NULL,
  PRIMARY KEY(user_id,chapter_id)
);
CREATE INDEX IF NOT EXISTS reads_by_date ON chapter_reads(user_id,read_at DESC);
CREATE INDEX IF NOT EXISTS reads_by_chapter ON chapter_reads(chapter_id);

CREATE TABLE IF NOT EXISTS reading_progress (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id      TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_id   TEXT,
  chapter_index INTEGER NOT NULL DEFAULT 0,
  percent      REAL NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, book_id)
);

CREATE TABLE IF NOT EXISTS reading_anchors (
  user_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  para_index INTEGER NOT NULL,
  para_offset REAL NOT NULL,
  PRIMARY KEY (user_id, book_id),
  FOREIGN KEY (user_id, book_id) REFERENCES reading_progress(user_id, book_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS history_items (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_id    TEXT,
  chapter_index INTEGER NOT NULL DEFAULT 0,
  chapter_title TEXT NOT NULL DEFAULT '',
  read_at       TEXT NOT NULL,
  PRIMARY KEY (user_id, book_id)
);

CREATE INDEX IF NOT EXISTS history_by_user ON history_items(user_id,read_at DESC,book_id);
CREATE TABLE IF NOT EXISTS bookmarks (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_id    TEXT NOT NULL,
  chapter_index INTEGER NOT NULL DEFAULT 0,
  chapter_title TEXT NOT NULL DEFAULT '',
  excerpt       TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookmarks_chapter ON bookmarks(user_id, book_id, chapter_id);

CREATE TABLE IF NOT EXISTS bookmark_anchors (
  bookmark_id TEXT PRIMARY KEY REFERENCES bookmarks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('start','text','comic')),
  item_index INTEGER NOT NULL CHECK(item_index >= 0),
  text_offset INTEGER NOT NULL CHECK(text_offset >= 0),
  chapter_version TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_id    TEXT NOT NULL,
  chapter_index INTEGER NOT NULL DEFAULT 0,
  chapter_title TEXT NOT NULL DEFAULT '',
  para_index    INTEGER NOT NULL DEFAULT 0,
  text          TEXT NOT NULL DEFAULT '',
  thought       TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS note_anchors (
  note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
  start_offset INTEGER NOT NULL CHECK(start_offset >= 0),
  end_offset INTEGER NOT NULL CHECK(end_offset > start_offset)
);

CREATE TABLE IF NOT EXISTS danmaku (
  id         TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  para_index INTEGER NOT NULL DEFAULT 0,
  text       TEXT NOT NULL,
  color      TEXT,
  author_id  TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'visible'
);
CREATE INDEX IF NOT EXISTS idx_danmaku_chapter ON danmaku(chapter_id, para_index);

CREATE TABLE IF NOT EXISTS chapter_ratings (
  chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  good       INTEGER NOT NULL DEFAULT 0,
  normal     INTEGER NOT NULL DEFAULT 0,
  bad        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chapter_rating_votes (
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (chapter_id, user_id)
);

CREATE TABLE IF NOT EXISTS reading_logs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS votes (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  amount     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_votes_day ON votes(user_id, day);

CREATE TABLE IF NOT EXISTS book_urges (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_urges_day ON book_urges(user_id, day);

CREATE TABLE IF NOT EXISTS exp_logs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  amount     INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exp_logs_user ON exp_logs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS daily_exp (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  task_key TEXT NOT NULL,
  amount  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, task_key)
);

CREATE TABLE IF NOT EXISTS growth_tasks (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_key   TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, task_key)
);

CREATE TABLE IF NOT EXISTS checkins (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  reward     INTEGER NOT NULL DEFAULT 0,
  streak     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS topics (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  posts_count INTEGER NOT NULL DEFAULT 0,
  heat        REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS promos (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  badge      TEXT NOT NULL DEFAULT '',
  title      TEXT NOT NULL,
  subtitle   TEXT NOT NULL DEFAULT '',
  description TEXT,
  cta        TEXT NOT NULL DEFAULT '',
  href       TEXT NOT NULL DEFAULT '/',
  icon       TEXT NOT NULL DEFAULT 'Sparkles',
  book_id    TEXT,
  image      TEXT,
  position   TEXT NOT NULL DEFAULT 'home',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1,
  starts_at  TEXT,
  ends_at    TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS promo_requests (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  slot        TEXT NOT NULL,
  date_range  TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL DEFAULT '',
  contact     TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promo_requests_status ON promo_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS promo_slots (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  position    TEXT NOT NULL,
  duration    TEXT NOT NULL DEFAULT '',
  quota       TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS credits (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS draft_versions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  illustrations TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chapter_versions (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  illustrations TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chapter_versions ON chapter_versions(chapter_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_draft_versions ON draft_versions(user_id, book_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS drafts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  content    TEXT NOT NULL DEFAULT '',
  illustrations TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, book_id)
);

CREATE TABLE IF NOT EXISTS creator_manuscripts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  illustrations TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'scheduled', 'published', 'failed')),
  scheduled_at TEXT,
  published_chapter_id TEXT REFERENCES chapters(id),
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_creator_manuscripts_due ON creator_manuscripts(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_creator_manuscripts_owner ON creator_manuscripts(user_id, book_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chapter_revisions (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  chapter_id TEXT REFERENCES chapters(id),
  base_version TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  pages TEXT NOT NULL DEFAULT '[]',
  illustrations TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS revisions_by_chapter ON chapter_revisions(chapter_id,created_at DESC);
CREATE TRIGGER IF NOT EXISTS immutable_revision BEFORE UPDATE ON chapter_revisions BEGIN
  SELECT RAISE(ABORT,'修订一经保存不能改写');
END;
CREATE TABLE IF NOT EXISTS chapter_publications (
  chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL UNIQUE REFERENCES chapter_revisions(id),
  published_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS clear_previous_publication AFTER UPDATE OF title, updated_at, status ON chapters BEGIN
  DELETE FROM chapter_publications WHERE chapter_id = old.id;
END;
CREATE TABLE IF NOT EXISTS recycled_publications (
  chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL UNIQUE REFERENCES chapter_revisions(id),
  published_at TEXT NOT NULL,
  recycled_at TEXT NOT NULL
);
${EDITORIAL_TABLE}
CREATE INDEX IF NOT EXISTS editorial_queue ON editorial_submissions(status,created_at,id);
CREATE INDEX IF NOT EXISTS editorial_author ON editorial_submissions(author_id,book_id,created_at DESC);
CREATE INDEX IF NOT EXISTS editorial_due ON editorial_submissions(status,scheduled_at);
CREATE TABLE IF NOT EXISTS editorial_events (
  id INTEGER PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES editorial_submissions(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  internal TEXT NOT NULL DEFAULT '',
  checks TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS editorial_event_history ON editorial_events(submission_id,id);
CREATE INDEX IF NOT EXISTS editorial_event_actor ON editorial_events(actor_id,submission_id);
CREATE TABLE IF NOT EXISTS outline_changes (
  submission_id TEXT PRIMARY KEY REFERENCES editorial_submissions(id),
  payload TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS immutable_outline BEFORE UPDATE ON outline_changes BEGIN
  SELECT RAISE(ABORT,'目录变更已提交');
END;
CREATE TABLE IF NOT EXISTS paused_books (
  book_id TEXT PRIMARY KEY REFERENCES books(id),
  paused_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id         TEXT PRIMARY KEY,
  tag        TEXT NOT NULL DEFAULT '公告',
  text       TEXT NOT NULL,
  href       TEXT,
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id          TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'pending',
  handled_by  TEXT,
  handled_at  TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_pending ON reports(reporter_id, target_type, target_id, status);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         TEXT PRIMARY KEY,
  actor_id   TEXT,
  action     TEXT NOT NULL,
  target_type TEXT,
  target_id  TEXT,
  detail     TEXT,
  ip         TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS search_logs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT,
  query      TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reader_settings TEXT NOT NULL DEFAULT '{}',
  ui_settings     TEXT NOT NULL DEFAULT '{}',
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_books_public_category_hot ON books(visibility, category, hot DESC);
CREATE INDEX IF NOT EXISTS idx_books_public_status_rating ON books(visibility, status, rating DESC, rating_count DESC);
CREATE INDEX IF NOT EXISTS idx_books_public_updated ON books(visibility, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_chapter_status_para ON comments(chapter_id, target_type, status, para_index);
CREATE INDEX IF NOT EXISTS idx_comments_hot_paragraphs ON comments(target_type, status, likes DESC) WHERE reply_to_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_type ON notifications(user_id, is_read, type);
CREATE INDEX IF NOT EXISTS idx_search_logs_created_query ON search_logs(created_at DESC, query);

-- 段评精选按作品 + 热度排序
CREATE INDEX IF NOT EXISTS idx_comments_hot_by_book
  ON comments(book_id, likes DESC, created_at DESC, id DESC)
  WHERE target_type = 'paragraph' AND status = 'visible' AND reply_to_id IS NULL;
-- 书单热门列表（先过滤状态，再按喜欢/收藏/ID 稳定排序）
CREATE INDEX IF NOT EXISTS idx_booklists_hot
  ON booklists(status, likes DESC, saves DESC, id);
-- 未读通知按时间分页
CREATE INDEX IF NOT EXISTS idx_notifications_unread_recent
  ON notifications(user_id, is_read, created_at DESC, id);
-- 首页连载热门榜
CREATE INDEX IF NOT EXISTS idx_books_public_serial_hot
  ON books(visibility, status, hot DESC);
-- 书库默认人气排序（visibility='public' ORDER BY hot, views, id）
CREATE INDEX IF NOT EXISTS idx_books_public_hot_views
  ON books(visibility, hot DESC, views DESC, id);
-- 按作品反查收藏（收藏数、更新通知）
CREATE INDEX IF NOT EXISTS idx_shelf_items_book
  ON shelf_items(book_id, user_id);

CREATE TABLE IF NOT EXISTS upload_assets (
  hash TEXT PRIMARY KEY,
  storage_key TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES users(id),
  size INTEGER NOT NULL,
  purpose TEXT NOT NULL,
  created_at TEXT NOT NULL,
  unreferenced_since TEXT
);
CREATE INDEX IF NOT EXISTS idx_upload_assets_orphans ON upload_assets(unreferenced_since);

CREATE TABLE IF NOT EXISTS comic_uploads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL REFERENCES upload_assets(url) ON DELETE CASCADE,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  PRIMARY KEY(user_id, url)
);
CREATE TABLE IF NOT EXISTS comic_assets (
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  url TEXT NOT NULL REFERENCES upload_assets(url),
  PRIMARY KEY(url, chapter_id)
);
CREATE TABLE IF NOT EXISTS submission_assets (
  submission_id TEXT NOT NULL REFERENCES editorial_submissions(id) ON DELETE CASCADE,
  url TEXT NOT NULL REFERENCES upload_assets(url),
  PRIMARY KEY(url, submission_id)
);
CREATE INDEX IF NOT EXISTS submission_media ON submission_assets(submission_id);
CREATE INDEX IF NOT EXISTS chapter_media ON comic_assets(chapter_id);

CREATE TABLE IF NOT EXISTS profile_banners (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL REFERENCES upload_assets(url) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS profile_banner_asset ON profile_banners(url);

CREATE TABLE IF NOT EXISTS comment_uploads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL REFERENCES upload_assets(url) ON DELETE CASCADE,
  saved_at TEXT,
  PRIMARY KEY(user_id, url)
);
CREATE INDEX IF NOT EXISTS idx_comment_upload_url ON comment_uploads(url, saved_at);
CREATE TABLE IF NOT EXISTS comment_media (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  url TEXT NOT NULL REFERENCES upload_assets(url) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('image', 'sticker')),
  PRIMARY KEY(comment_id, position)
);
CREATE INDEX IF NOT EXISTS idx_comment_media_url ON comment_media(url);
CREATE TABLE IF NOT EXISTS comment_faces (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  url TEXT NOT NULL,
  PRIMARY KEY(comment_id, position)
);
CREATE VIEW IF NOT EXISTS all_comment_media AS
  SELECT comment_id, position, url, kind FROM comment_media
  UNION ALL SELECT comment_id, position, url, 'sticker' FROM comment_faces;
CREATE TABLE IF NOT EXISTS comment_submissions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  PRIMARY KEY(user_id, request_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS books_fts USING fts5(title, author, synopsis, category, tags, tokenize='trigram');

CREATE TRIGGER IF NOT EXISTS books_fts_insert AFTER INSERT ON books BEGIN
  INSERT INTO books_fts(rowid, title, author, synopsis, category, tags)
    VALUES(new.rowid, new.title, new.author, new.synopsis, new.category, '');
END;
CREATE TRIGGER IF NOT EXISTS books_fts_delete AFTER DELETE ON books BEGIN
  DELETE FROM books_fts WHERE rowid = old.rowid;
END;
CREATE TRIGGER IF NOT EXISTS books_fts_update AFTER UPDATE OF title, author, synopsis, category ON books BEGIN
  UPDATE books_fts SET title = new.title, author = new.author, synopsis = new.synopsis, category = new.category WHERE rowid = new.rowid;
END;
CREATE TRIGGER IF NOT EXISTS books_fts_tag_insert AFTER INSERT ON book_tags BEGIN
  UPDATE books_fts SET tags = (SELECT group_concat(tag, ' ') FROM book_tags WHERE book_id = new.book_id)
    WHERE rowid = (SELECT rowid FROM books WHERE id = new.book_id);
END;
CREATE TRIGGER IF NOT EXISTS books_fts_tag_delete AFTER DELETE ON book_tags BEGIN
  UPDATE books_fts SET tags = COALESCE((SELECT group_concat(tag, ' ') FROM book_tags WHERE book_id = old.book_id), '')
    WHERE rowid = (SELECT rowid FROM books WHERE id = old.book_id);
END;
CREATE TRIGGER IF NOT EXISTS books_fts_tag_update AFTER UPDATE ON book_tags BEGIN
  UPDATE books_fts SET tags = COALESCE((SELECT group_concat(tag, ' ') FROM book_tags WHERE book_id = old.book_id), '')
    WHERE rowid = (SELECT rowid FROM books WHERE id = old.book_id);
  UPDATE books_fts SET tags = COALESCE((SELECT group_concat(tag, ' ') FROM book_tags WHERE book_id = new.book_id), '')
    WHERE rowid = (SELECT rowid FROM books WHERE id = new.book_id);
END;
`
