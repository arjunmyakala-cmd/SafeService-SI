import { createStore } from './store.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const runtime = process.env.SAFESERVICE_DATA_DIR || fileURLToPath(new URL('../../test/.runtime/', import.meta.url));
const store = createStore(path.join(runtime, 'community.sqlite'));
store.purge();
const [action = 'list', id] = process.argv.slice(2);
if (action === 'list') {
  console.log(JSON.stringify(store.db.prepare("SELECT id,area,category,title,detail,status,created FROM reports WHERE status IN ('pending','flagged') ORDER BY created").all(), null, 2));
  console.log('Flags:', JSON.stringify(store.db.prepare('SELECT report_id,reason,created FROM flags').all(), null, 2));
} else if (['approve', 'reject'].includes(action) && /^[a-f0-9-]{36}$/.test(id || '')) {
  if (action === 'approve') store.db.prepare("UPDATE reports SET status='approved' WHERE id=?").run(id);
  else store.db.prepare('DELETE FROM reports WHERE id=?').run(id);
  store.db.prepare('DELETE FROM flags WHERE report_id=?').run(id);
  console.log('Review saved. Approval publishes an unverified community report, not an officially verified claim.');
} else { console.error('Usage: node public/service/moderate.mjs [list|approve ID|reject ID]'); process.exitCode = 1; }
store.close();
