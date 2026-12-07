const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { Worker, isMainThread, workerData } = require('node:worker_threads');

const rowId = row => String(row?._id ?? row?.familyData?._id ?? '');

async function patchFile({ filename, householdId, rows }) {
  let existing;
  try {
    existing = JSON.parse(await fs.readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (!Array.isArray(existing)) throw new Error('Invalid household directory cache.');
  const updated = existing.filter(row => rowId(row) !== householdId).concat(rows);
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(updated), { mode: 0o600 });
    await fs.rename(temporary, filename);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

if (!isMainThread) {
  // Work on the cached directories off the Electron main thread. They can be
  // large enough for JSON serialization to delay unrelated IPC operations.
  patchFile(workerData).catch(() => { process.exitCode = 1; });
}

function patchReviewedHouseholdCache(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: data });
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code === 0) resolve();
      else reject(new Error('The reviewed household could not be saved to the directory cache.'));
    });
  });
}

module.exports = { patchReviewedHouseholdCache };
