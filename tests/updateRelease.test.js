const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdir, mkdtemp, writeFile, rm } = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createPackage } = require("@electron/asar");
const { verifyUpdateRelease, verifyPackagedAppIdentity } = require("../scripts/verify-update-release");
const { build } = require("../package.json");

test("release validation checks the Windows application ID in the packaged manifest", async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ullal-packaged-identity-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, "app");
  const archive = path.join(directory, "app.asar");
  await mkdir(source);
  const manifest = path.join(source, "package.json");
  await writeFile(manifest, JSON.stringify({ name: "e-jamaat", version: "1.0.8" }));
  await createPackage(source, archive);
  assert.throws(() => verifyPackagedAppIdentity(archive), /appUserModelId/);

  await writeFile(manifest, JSON.stringify({ name: "e-jamaat", version: "1.0.8", appUserModelId: build.appId }));
  const fixedArchive = path.join(directory, "fixed.asar");
  await createPackage(source, fixedArchive);
  assert.doesNotThrow(() => verifyPackagedAppIdentity(fixedArchive));
});

test("release validation rejects a portable executable overwriting the setup artifact", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ejamaat-release-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = "Ullal-Updates-Setup-1.0.4.exe";
  const installer = Buffer.from("installer contents");
  const sha512 = createHash("sha512").update(installer).digest("base64");
  await writeFile(path.join(directory, filename), installer);
  await writeFile(path.join(directory, `${filename}.blockmap`), "blockmap");
  // JSON is also valid YAML and exercises the same metadata parser.
  const metadata = {
    version: "1.0.4", path: filename, sha512,
    files: [{ url: filename, size: installer.length, sha512 }],
  };
  await writeFile(path.join(directory, "latest.yml"), JSON.stringify(metadata));
  assert.equal(await verifyUpdateRelease(directory, "1.0.4"), filename);

  await writeFile(path.join(directory, filename), "portable");
  await assert.rejects(verifyUpdateRelease(directory, "1.0.4"), /size mismatch/);
  await writeFile(path.join(directory, filename), Buffer.alloc(installer.length));
  await assert.rejects(verifyUpdateRelease(directory, "1.0.4"), /SHA-512 mismatch/);
  await writeFile(path.join(directory, filename), installer);
  metadata.path = "Ullal-Updates-Portable-1.0.4.exe";
  await writeFile(path.join(directory, "latest.yml"), JSON.stringify(metadata));
  await assert.rejects(verifyUpdateRelease(directory, "1.0.4"), /NSIS installer/);
});
