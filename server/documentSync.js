const fs = require("node:fs");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");

function createDocumentSync({ directory, fetchDocument = globalThis.fetch, notify = () => {} }) {
  let running;

  async function synchronize(urls) {
    const pending = new Map();
    for (const url of urls) {
      try {
        const address = new URL(url);
        const resource = address.pathname.split("/upload/")[1];
        if (address.protocol !== "https:" || !resource) continue;
        const name = resource.replaceAll("/", "_");
        if (name === "." || name === "..") continue;
        const destination = path.join(directory, name);
        if (!(fs.statSync(destination, { throwIfNoEntry: false })?.size > 0)) pending.set(destination, address);
      } catch {
        // A legacy or missing attachment URL has no cache path.
      }
    }
    if (!pending.size) return { saved: 0, failed: 0 };
    await fs.promises.mkdir(directory, { recursive: true });
    let saved = 0;
    let failed = 0;
    for (const [destination, address] of pending) {
      const temporary = destination + ".part";
      try {
        const response = await fetchDocument(address, { signal: AbortSignal.timeout(20000), redirect: "error" });
        if (!response.ok || !response.body || response.headers.get("content-type")?.startsWith("text/html")) {
          await response.body?.cancel();
          throw new Error("The document could not be downloaded.");
        }
        await pipeline(response.body, fs.createWriteStream(temporary));
        if (!(await fs.promises.stat(temporary)).size) throw new Error("The document was empty.");
        await fs.promises.rename(temporary, destination);
        saved++;
      } catch {
        await fs.promises.rm(temporary, { force: true });
        failed++;
      }
    }
    const result = { saved, failed };
    notify(result);
    return result;
  }

  return urls => {
    if (!running) running = synchronize(urls).finally(() => { running = undefined; });
    return running;
  };
}

module.exports = { createDocumentSync };
