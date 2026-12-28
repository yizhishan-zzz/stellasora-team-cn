-- 星塔旅人配队站 · Cloudflare D1 (SQLite) schema
-- 应用于生产 D1 与本地 Vite mock；所有时间使用 UTC ISO 字符串。
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_teams_sort ON teams(sort_order, id);
CREATE INDEX IF NOT EXISTS idx_teams_updated ON teams(updated_at);

-- 旅人加点、纹章、更新日志、维护人员致谢等文档型覆盖层。
CREATE TABLE IF NOT EXISTS site_documents (
  name TEXT PRIMARY KEY,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  updated_at TEXT NOT NULL
);

-- 更新日志配图 / 维护人员头像（单张由 API 限制在 1.5 MiB 内）。
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO app_meta(key, value) VALUES ('schema_version', '1');
