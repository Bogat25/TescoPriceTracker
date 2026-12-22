// Chrome Web Store API v2: https://developer.chrome.com/docs/webstore/using-api
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { jwt, poll, request } = require("../http.js");

const ID = "ogplfheldabgaoplofjndmbgfgpgplba";
const API = "https://chromewebstore.googleapis.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

async function connect(env) {
  const file = path.resolve(__dirname, "../..", env.CHROME_SERVICE_ACCOUNT_FILE);
  if (!fs.existsSync(file)) throw new Error(`CHROME_SERVICE_ACCOUNT_FILE does not exist: ${file}`);
  const account = JSON.parse(fs.readFileSync(file, "utf8"));
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt("RS256", {
    iss: account.client_email, scope: "https://www.googleapis.com/auth/chromewebstore", aud: TOKEN_URL, iat: now, exp: now + 3600,
  }, (body) => crypto.sign("RSA-SHA256", Buffer.from(body), account.private_key).toString("base64url"));
  const { json } = await request(TOKEN_URL, {
    method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const item = `publishers/${env.CHROME_PUBLISHER_ID}/items/${ID}`;
  const headers = { Authorization: `Bearer ${json.access_token}` };
  return {
    status: async () => (await request(`${API}/v2/${item}:fetchStatus`, { headers })).json,
    upload: async (zip) => (await request(`${API}/upload/v2/${item}:upload`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/zip" }, body: zip,
    })).json,
    publish: async () => (await request(`${API}/v2/${item}:publish`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ publishType: "DEFAULT_PUBLISH" }),
    })).json,
  };
}

const submitted = (status) => {
  const revision = status.submittedItemRevisionStatus;
  return revision && { state: revision.state, version: revision.distributionChannels?.[0]?.crxVersion ?? "?" };
};

module.exports = {
  name: "Chrome Web Store",
  package: "chrome",
  keys: ["CHROME_PUBLISHER_ID", "CHROME_SERVICE_ACCOUNT_FILE"],
  listing: `https://chromewebstore.google.com/detail/${ID}`,
  dashboard: "https://chrome.google.com/webstore/devconsole",

  async live() {
    const query = new URLSearchParams({ response: "updatecheck", prodversion: "140.0", acceptformat: "crx3", x: `id=${ID}&uc` });
    const { text } = await request(`https://clients2.google.com/service/update2/crx?${query}`);
    return text.match(/<updatecheck[^>]*\sversion="([\d.]+)"/)?.[1] ?? null;
  },

  async review(env) {
    const pending = submitted(await (await connect(env)).status());
    return pending ? `${pending.version} ${pending.state}` : null;
  },

  async upload({ env, zip, version, wait, log }) {
    const store = await connect(env);
    const pending = submitted(await store.status());
    if (pending?.state === "PENDING_REVIEW") {
      if (pending.version === version) return `${version} is already waiting for review`;
      throw new Error(`${pending.version} is still waiting for review. Cancel that review in the dashboard, or wait for it.`);
    }
    log("uploading");
    let state = (await store.upload(zip)).uploadState;
    if (state === "IN_PROGRESS") {
      state = await poll(wait, "The upload", async () => {
        const now = (await store.status()).lastAsyncUploadState;
        return now === "IN_PROGRESS" ? null : now;
      });
    }
    if (state !== "SUCCEEDED") throw new Error(`Google did not accept the package (${state}). The dashboard says why.`);
    log("sending it for review");
    const result = await store.publish();
    return `${version} sent, state ${result?.state ?? "unknown"}`;
  },
};
