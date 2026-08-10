import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';

let instance = null;

/**
 * Connexion SQLite unique pour tout le process.
 * WAL + foreign_keys : indispensables, better-sqlite3 ne les active pas seul.
 */
export function getDb() {
  if (instance) return instance;

  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
  instance = new Database(config.dbFile);
  instance.pragma('journal_mode = WAL');
  instance.pragma('foreign_keys = ON');
  instance.pragma('busy_timeout = 5000');
  return instance;
}

export function closeDb() {
  if (instance) {
    instance.close();
    instance = null;
  }
}
