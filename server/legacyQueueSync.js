const fs = require('node:fs');
const path = require('node:path');

const copy = value => JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function readHouseholdQueue(queuePath) {
  if (!fs.existsSync(queuePath)) return [];
  const rows = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('The saved household queue is invalid. It has been preserved for recovery.');
  }
  return rows;
}

function legacyQueueStatus(userDataDir) {
  const adminPending = fs.existsSync(path.join(userDataDir, 'pending-admin-update.json'));
  try {
    return { households: readHouseholdQueue(path.join(userDataDir, 'local-insert.json')).length, adminPending };
  } catch {
    return { households: 0, adminPending, error: 'The saved household queue could not be read. It is still on this desktop.' };
  }
}

// Kept for older household drafts. New request decisions use the HTTP queue.
function createLegacyQueueSync({ userDataDir, upload, saveRecord, updateAdmin, makeId, cleanupDirectories = [] }) {
  const queuePath = path.join(userDataDir, 'local-insert.json');
  const adminPath = path.join(userDataDir, 'pending-admin-update.json');
  let running;
  const readQueue = () => readHouseholdQueue(queuePath);
  const writeQueue = rows => {
    const temporary = `${queuePath}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(rows, null, 2), 'utf8');
    fs.renameSync(temporary, queuePath);
  };
  const replace = (previous, next) => {
    const rows = readQueue();
    const index = rows.findIndex(row => same(row, previous));
    if (index < 0) throw new Error('This household was edited while synchronizing. Its newer draft is still queued.');
    if (next) rows[index] = next;
    else rows.splice(index, 1);
    writeQueue(rows);
  };
  const pendingReferences = value => {
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value.flatMap(pendingReferences);
    return value && typeof value === 'object' ? Object.values(value).flatMap(pendingReferences) : [];
  };
  const cleanup = files => {
    const references = new Set(pendingReferences(readQueue()));
    for (const file of files) {
      const resolved = path.resolve(file);
      const managed = cleanupDirectories.some(directory => resolved.startsWith(`${path.resolve(directory)}${path.sep}`));
      if (!managed || references.has(file)) continue;
      try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch { /* A saved remote record remains acknowledged; local cleanup can be retried separately. */ }
    }
  };
  async function sync() {
    const failures = [];
    let saved = 0;
    if (fs.existsSync(adminPath)) {
      const before = fs.readFileSync(adminPath, 'utf8');
      try {
        const pending = JSON.parse(before);
        if (!pending?.id || !pending?.data) throw new Error('The saved administrator update is invalid.');
        const result = await updateAdmin(pending.id, pending.data);
        if (result?.success !== true) throw new Error(result?.message || 'The administrator update was not saved.');
        if (fs.existsSync(adminPath) && fs.readFileSync(adminPath, 'utf8') === before) fs.unlinkSync(adminPath);
        else failures.push('A newer administrator edit is still queued.');
      } catch (error) { failures.push(error.message || 'The administrator update is still queued.'); }
    }
    const snapshot = readQueue();
    for (const initial of snapshot) {
      let row = copy(initial);
      try {
        const identified = copy(row);
        identified._id ||= makeId();
        if (Array.isArray(identified.members)) identified.members.forEach(member => { member._id ||= makeId(); });
        if (!same(row, identified)) { replace(row, identified); row = identified; }
        async function document(owner, field) {
          const value = owner[field];
          if (!value || /^https?:\/\//i.test(value)) return;
          if (typeof value !== 'string' || (!value.startsWith('data:') && !fs.existsSync(value))) throw new Error('A queued document is unavailable. The household and its files have been preserved.');
          const result = await upload(value);
          const url = typeof result === 'string' ? result : result?.secure_url;
          if (!url || !/^https?:\/\//i.test(url)) throw new Error('A queued document could not be uploaded. Please retry.');
          const previous = copy(row);
          owner[field] = url;
          if (!value.startsWith('data:')) row._legacySyncFiles = [...new Set([...(row._legacySyncFiles || []), value])];
          replace(previous, row);
        }
        await document(row, 'rationCardDoc');
        for (const member of row.members || []) {
          await document(member, 'aadhaarCardDoc');
          await document(member, 'deathCertificateDoc');
          for (const spouse of member.spouseDetails || []) {
            await document(spouse, 'idDocUrl');
            await document(spouse, 'marriageCertificateDocUrl');
          }
        }
        const payload = copy(row);
        delete payload._legacySyncFiles;
        const result = await saveRecord(payload);
        if (result?.success !== true) throw new Error(result?.message || 'The household was not saved.');
        replace(row, null);
        saved++;
        cleanup(row._legacySyncFiles || []);
      } catch (error) { failures.push(error.message || 'A household is still queued.'); }
    }
    const pending = readQueue().length;
    return { success: failures.length === 0 && pending === 0 && !fs.existsSync(adminPath), saved, pending, failures, message: failures.length ? `${failures.length} update(s) remain queued. ${failures[0]}` : 'Queued updates synchronized successfully.' };
  }
  return () => {
    if (!running) running = sync().catch(error => ({ success: false, message: error.message, failures: [error.message] })).finally(() => { running = undefined; });
    return running;
  };
}

module.exports = { createLegacyQueueSync, legacyQueueStatus };
