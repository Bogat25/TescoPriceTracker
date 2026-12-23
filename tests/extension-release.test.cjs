// Run with node --test tests/*.test.cjs
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "extension");
const { themeCss, unixLines } = require(path.join(root, "build.js"));
const { STORES, checkPackages, compare, keyState } = require(path.join(root, "publish.js"));

const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const notes = JSON.parse(fs.readFileSync(path.join(root, "release", "notes.json"), "utf8"));

/** Answers the store's requests in order and records what it was asked. */
function fakeStore(t, answers) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method ?? "GET", headers: options.headers ?? {}, body: options.body });
    const { status = 200, json = {}, headers = {} } = answers.shift() ?? assert.fail(`unexpected request to ${url}`);
    return new Response(status === 204 ? null : JSON.stringify(json), { status, headers });
  });
  return calls;
}
const context = (env) => ({ env, version: "9.9.9", notes: { en: "New", hu: "Új" }, zip: Buffer.from("zip"), wait: async () => {}, log() {} });

test("the packages can be built and have release notes for this version", () => {
  assert.deepEqual(checkPackages(Object.values(STORES), manifest.version, notes, {}), []);
  const [problem] = checkPackages([STORES.chrome], "9.9.9", notes, {});
  assert.match(problem, /notes\.json/);
  assert.match(checkPackages([STORES.chrome], manifest.version, notes, { WEBSITE_URL: "http://localhost" })[0], /WEBSITE_URL/);
});

test("each browser gets the manifest it needs", () => {
  checkPackages(Object.values(STORES), manifest.version, notes, {});
  const built = (platform) => JSON.parse(fs.readFileSync(path.join(root, "dist", platform, "manifest.json"), "utf8"));
  assert.equal(built("chrome").browser_specific_settings, undefined);
  assert.deepEqual(built("chrome"), built("edge"));
  // Firefox knows the add-on by this ID. Another one would be a new add-on without the current users.
  assert.equal(built("firefox").browser_specific_settings.gecko.id, "tesco-price-tracker@example.com");
  assert.equal(built("firefox").background.service_worker, undefined);
  assert.ok(manifest.description.length <= 132, "Chrome allows 132 characters");
});

test("the theme is the website's own and fails loudly when that changes shape", () => {
  const site = fs.readFileSync(path.join(root, "..", "frontend", "src", "styles.css"), "utf8");
  const css = themeCss(site);
  for (const [, color] of site.matchAll(/^ {2}--(?:brand|accent|surface-card|text-primary): (.+);$/gm)) assert.ok(css.includes(color));
  assert.ok(!css.includes(":root"), "must not reach Tesco's own page");
  assert.throws(() => themeCss(site.replaceAll("--brand:", "--main:")), /--brand/);
});

test("a Windows checkout gives the same package", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tpt-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.mkdirSync(path.join(dir, "content"));
  fs.writeFileSync(path.join(dir, "content", "a.js"), "one\r\ntwo\r\n");
  fs.writeFileSync(path.join(dir, "icon.png"), "\r\n");
  unixLines(dir);
  assert.equal(fs.readFileSync(path.join(dir, "content", "a.js"), "utf8"), "one\ntwo\n");
  assert.equal(fs.readFileSync(path.join(dir, "icon.png"), "utf8"), "\r\n");
});

test("Chart.js is the unchanged official file, as Mozilla's reviewers are told", () => {
  checkPackages([STORES.firefox], manifest.version, notes, {});
  const file = fs.readFileSync(path.join(root, "dist", "firefox", "content", "chart.umd.min.js"));
  assert.equal(crypto.createHash("sha256").update(file).digest("hex"), "48444a82d4edcb5bec0f1965faacdde18d9c17db3063d042abada2f705c9f54a");
});

test("status says whether keys are missing, wrong or working", async (t) => {
  const env = { FIREFOX_API_KEY: "k", FIREFOX_API_SECRET: "very-secret" };
  assert.match(await keyState(STORES.firefox, { FIREFOX_API_KEY: "k" }), /no FIREFOX_API_SECRET$/);
  fakeStore(t, [{ status: 401, json: { detail: "Unknown JWT iss" } }, { json: { results: [{ version: "1.0.0", file: { status: "public" } }] } }]);
  const refused = await keyState(STORES.firefox, env);
  assert.match(refused, /do NOT work: 401 .*Unknown JWT iss/);
  assert.ok(!refused.includes("very-secret"));
  assert.match(await keyState(STORES.firefox, env), /^keys work, nothing/);
  assert.match(await keyState(STORES.edge, { EDGE_PRODUCT_ID: "p", EDGE_CLIENT_ID: "c", EDGE_API_KEY: "a" }), /during an upload/);
});

test("versions are compared as numbers", () => {
  assert.equal(compare("1.10.0", "1.9.9"), 1);
  assert.equal(compare("1.2", "1.2.0"), 0);
  assert.equal(compare("1.2.1", "1.5.0"), -1);
});

test("Chrome: signs in, uploads, waits and publishes", async (t) => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tpt-")), "account.json");
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  fs.writeFileSync(file, JSON.stringify({ client_email: "a@b.c", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }));
  const env = { CHROME_PUBLISHER_ID: "pub", CHROME_SERVICE_ACCOUNT_FILE: file };
  const calls = fakeStore(t, [
    { json: { access_token: "token" } }, { json: { publishedItemRevisionStatus: { state: "PUBLISHED" } } },
    { json: { uploadState: "IN_PROGRESS" } }, { json: { lastAsyncUploadState: "IN_PROGRESS" } }, { json: { lastAsyncUploadState: "SUCCEEDED" } },
    { json: { state: "PENDING_REVIEW" } },
  ]);
  assert.match(await STORES.chrome.upload(context(env)), /PENDING_REVIEW/);
  const [header, claims, signature] = calls[0].body.get("assertion").split(".");
  assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url")));
  assert.match(calls[2].url, /\/upload\/v2\/publishers\/pub\/items\/[a-p]{32}:upload$/);
  assert.equal(calls[2].headers.Authorization, "Bearer token");
  assert.match(calls.at(-1).url, /:publish$/);
});

test("Chrome: a version that is already waiting is not sent twice", async (t) => {
  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tpt-")), "account.json");
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  fs.writeFileSync(file, JSON.stringify({ client_email: "a@b.c", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }));
  const env = { CHROME_PUBLISHER_ID: "pub", CHROME_SERVICE_ACCOUNT_FILE: file };
  const waiting = (crxVersion) => ({ json: { submittedItemRevisionStatus: { state: "PENDING_REVIEW", distributionChannels: [{ crxVersion }] } } });
  fakeStore(t, [{ json: { access_token: "x" } }, waiting("9.9.9"), { json: { access_token: "x" } }, waiting("9.9.8")]);
  assert.match(await STORES.chrome.upload(context(env)), /already waiting/);
  await assert.rejects(STORES.chrome.upload(context(env)), /9\.9\.8 is still waiting/);
});

test("Edge: follows the upload and the submission to the end", async (t) => {
  const env = { EDGE_PRODUCT_ID: "product", EDGE_CLIENT_ID: "client", EDGE_API_KEY: "key" };
  const calls = fakeStore(t, [
    { status: 202, headers: { location: "op-1" } }, { json: { status: "InProgress" } }, { json: { status: "Succeeded" } },
    { status: 202, headers: { location: "op-2" } }, { json: { status: "Failed", errorCode: "InProgressSubmission", message: "wait" } },
  ]);
  await assert.rejects(STORES.edge.upload(context(env)), /InProgressSubmission, wait/);
  assert.equal(calls[0].headers.Authorization, "ApiKey key");
  assert.equal(calls[0].headers["X-ClientID"], "client");
  assert.match(calls[1].url, /\/product\/submissions\/draft\/package\/operations\/op-1$/);
  assert.match(calls[4].url, /\/product\/submissions\/operations\/op-2$/);
});

test("Firefox: signs every request, waits for the checks and sends the notes", async (t) => {
  const env = { FIREFOX_API_KEY: "user:1", FIREFOX_API_SECRET: "secret" };
  const calls = fakeStore(t, [
    { status: 201, json: { uuid: "u-1" } }, { json: { processed: false } }, { json: { processed: true, valid: true } }, { status: 201 },
  ]);
  await STORES.firefox.upload(context(env));
  const tokens = calls.map((call) => call.headers.Authorization.replace("JWT ", ""));
  assert.equal(new Set(tokens).size, 4);
  const [header, claims, signature] = tokens[0].split(".");
  assert.equal(crypto.createHmac("sha256", "secret").update(`${header}.${claims}`).digest("base64url"), signature);
  assert.equal(calls[0].body.get("channel"), "listed");
  assert.deepEqual(JSON.parse(calls[3].body).release_notes, { "en-US": "New", hu: "Új" });
});

test("Firefox: failed checks stop the release with Mozilla's reasons", async (t) => {
  fakeStore(t, [{ json: { uuid: "u" } }, { json: { processed: true, valid: false, validation: { messages: [{ type: "error", message: "bad ID" }] } } }]);
  await assert.rejects(STORES.firefox.upload(context({ FIREFOX_API_KEY: "k", FIREFOX_API_SECRET: "s" })), /bad ID/);
});

test("a refused request names the address but never the key", async (t) => {
  fakeStore(t, [{ status: 401, json: { message: "no" } }]);
  const env = { EDGE_PRODUCT_ID: "product", EDGE_CLIENT_ID: "client", EDGE_API_KEY: "very-secret" };
  await assert.rejects(STORES.edge.upload(context(env)), (error) => /401/.test(error.message) && !error.message.includes("very-secret"));
});
