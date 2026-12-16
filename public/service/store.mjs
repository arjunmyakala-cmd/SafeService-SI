import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { cleanText, DAY } from './domain.mjs';

export function createStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, owner TEXT NOT NULL, area TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS flags(report_id TEXT NOT NULL, owner TEXT NOT NULL, reason TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(report_id,owner));`);
  const purge = () => {
    db.prepare('DELETE FROM reports WHERE created < ?').run(new Date(Date.now() - 30 * DAY).toISOString());
    db.exec('DELETE FROM flags WHERE report_id NOT IN (SELECT id FROM reports)');
  };
  return {
    db, purge,
    list(area, owner) {
      purge();
      return db.prepare("SELECT id,category,title,detail,status,created,(owner = ?) AS mine FROM reports WHERE area = ? AND (status = 'approved' OR owner = ?) ORDER BY created DESC LIMIT 50").all(owner, area, owner);
    },
    submit(area, owner, input) {
      if (!['environment', 'roads', 'community', 'other'].includes(input.category) || typeof input.title !== 'string' || input.title.trim().length < 5 || input.title.length > 100 || typeof input.detail !== 'string' || input.detail.trim().length < 20 || input.detail.length > 1200 || input.consent !== true) throw new Error('Choose a category, enter a title (5–100 characters) and details (20–1200 characters), and agree to save this report.');
      purge();
      if (db.prepare('SELECT count(*) AS n FROM reports WHERE owner = ?').get(owner).n >= 20) throw new Error('You can keep up to 20 reports. Delete an older report first.');
      const id = randomUUID();
      db.prepare('INSERT INTO reports(id,owner,area,category,title,detail,created) VALUES(?,?,?,?,?,?,?)').run(id, owner, area, input.category, cleanText(input.title, 100), cleanText(input.detail, 1200), new Date().toISOString());
      return { id, status: 'pending' };
    },
    flag(id, owner, reason) {
      if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) throw new Error('Explain the concern in 5–300 characters.');
      const row = db.prepare("SELECT id FROM reports WHERE id=? AND status='approved'").get(id);
      if (!row) return false;
      db.prepare('INSERT OR IGNORE INTO flags VALUES(?,?,?,?)').run(id, owner, cleanText(reason, 300), new Date().toISOString());
      db.prepare("UPDATE reports SET status='flagged' WHERE id=?").run(id);
      return true;
    },
    remove(id, owner) { const result = db.prepare('DELETE FROM reports WHERE id=? AND owner=?').run(id, owner); db.exec('DELETE FROM flags WHERE report_id NOT IN (SELECT id FROM reports)'); return result.changes > 0; },
    erase(owner) { db.prepare('DELETE FROM reports WHERE owner=?').run(owner); db.prepare('DELETE FROM flags WHERE owner=?').run(owner); db.exec('DELETE FROM flags WHERE report_id NOT IN (SELECT id FROM reports)'); },
    close() { db.close(); }
  };
}
