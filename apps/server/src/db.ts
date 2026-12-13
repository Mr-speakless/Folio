import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { config, dbPath } from './config.ts'

/**
 * Schema migrations, applied in order and tracked with PRAGMA user_version.
 * Never edit a shipped migration: append a new one.
 * JSON columns hold flexible metadata; anything we filter or join on is a real column.
 */
const MIGRATIONS: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    context TEXT NOT NULL DEFAULT '',
    cover_asset_id TEXT,
    next_asset_no INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE scenes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    intention TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    meta TEXT NOT NULL DEFAULT '{}',
    UNIQUE (project_id, code)
  );

  CREATE TABLE shots (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    scene_id TEXT REFERENCES scenes(id) ON DELETE SET NULL,
    code TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    intention TEXT NOT NULL DEFAULT '',
    script TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    meta TEXT NOT NULL DEFAULT '{}',
    UNIQUE (project_id, code)
  );

  CREATE TABLE library_items (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    meta TEXT NOT NULL DEFAULT '{}',
    UNIQUE (project_id, code)
  );

  CREATE TABLE generations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    mode TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    prompt_parts TEXT NOT NULL DEFAULT '{}',
    params TEXT NOT NULL DEFAULT '{}',
    executor TEXT NOT NULL,
    status TEXT NOT NULL,
    scene_id TEXT REFERENCES scenes(id) ON DELETE SET NULL,
    shot_id TEXT REFERENCES shots(id) ON DELETE SET NULL,
    library_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
    rerun_of TEXT REFERENCES generations(id) ON DELETE SET NULL,
    parent_asset_id TEXT,
    resolves TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    provider_task_id TEXT,
    credits REAL,
    error TEXT,
    requested_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX generations_project ON generations(project_id, status);
  CREATE INDEX generations_shot ON generations(shot_id);

  CREATE TABLE assets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    kind TEXT NOT NULL,
    file TEXT NOT NULL,
    mime TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_sec REAL,
    title TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    status_before_superseded TEXT,
    origin TEXT NOT NULL,
    imported_from TEXT,
    generation_id TEXT REFERENCES generations(id) ON DELETE SET NULL,
    parent_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
    replaces TEXT NOT NULL DEFAULT '[]',
    scene_id TEXT REFERENCES scenes(id) ON DELETE SET NULL,
    shot_id TEXT REFERENCES shots(id) ON DELETE SET NULL,
    library_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
    round TEXT,
    liked INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (project_id, code)
  );
  CREATE INDEX assets_shot ON assets(shot_id);
  CREATE INDEX assets_scene ON assets(scene_id);
  CREATE INDEX assets_parent ON assets(parent_id);
  CREATE INDEX assets_generation ON assets(generation_id);

  CREATE TABLE generation_inputs (
    generation_id TEXT NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
    asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (generation_id, asset_id, role)
  );
  CREATE INDEX generation_inputs_asset ON generation_inputs(asset_id);

  CREATE TABLE slots (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    owner_type TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    role TEXT NOT NULL,
    asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX slots_owner ON slots(owner_type, owner_id);

  CREATE TABLE comments (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    body TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    resolved_by TEXT REFERENCES assets(id) ON DELETE SET NULL
  );
  CREATE INDEX comments_asset ON comments(asset_id);
  `,
]

let db: DatabaseSync | null = null

export function getDb(): DatabaseSync {
  if (db) return db
  fs.mkdirSync(config.dataDir, { recursive: true })
  db = new DatabaseSync(dbPath())
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  migrate(db)
  return db
}

function migrate(d: DatabaseSync) {
  const current = Number((d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version)
  for (let v = current; v < MIGRATIONS.length; v++) {
    tx(d, () => {
      d.exec(MIGRATIONS[v])
      d.exec(`PRAGMA user_version = ${v + 1}`)
    })
  }
}

/** Run fn in a transaction (node:sqlite has no helper for it). */
export function tx<T>(d: DatabaseSync, fn: () => T): T {
  d.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    d.exec('COMMIT')
    return out
  } catch (err) {
    d.exec('ROLLBACK')
    throw err
  }
}

export const now = () => new Date().toISOString()
export const newId = () => crypto.randomUUID()
export const json = (v: unknown) => JSON.stringify(v ?? null)
export const parse = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== 'string') return fallback
  try {
    return JSON.parse(s) as T
  } catch {
    return fallback
  }
}
