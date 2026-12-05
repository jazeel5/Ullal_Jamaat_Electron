const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createDocumentSync } = require("../server/documentSync");

test("document sync only confirms downloaded files, preserves retryable failures and stays quiet on an empty queue", async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ullal-doc-sync-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const reports = [];
  let calls = 0;
  let success = false;
  const sync = createDocumentSync({
    directory,
    notify: result => reports.push(result),
    fetchDocument: async url => {
      calls++;
      return url.pathname.endsWith("missing.jpg") && !success
        ? new Response("Not found", { status: 404 })
        : new Response("test document", { headers: { "content-type": "image/jpeg" } });
    },
  });
  const good = "https://example.test/image/upload/qa/ok.jpg";
  const missing = "https://example.test/image/upload/qa/missing.jpg";
  assert.deepEqual(await sync([]), { saved: 0, failed: 0 });
  assert.deepEqual(reports, []);
  assert.deepEqual(await sync([good, good, missing]), { saved: 1, failed: 1 });
  assert.deepEqual(fs.readdirSync(directory), ["qa_ok.jpg"]);
  assert.equal(calls, 2);
  success = true;
  assert.deepEqual(await sync([good, missing]), { saved: 1, failed: 0 });
  assert.equal(calls, 3);
  assert.deepEqual(await sync([good, missing]), { saved: 0, failed: 0 });
  assert.deepEqual(reports, [{ saved: 1, failed: 1 }, { saved: 1, failed: 0 }]);
});
