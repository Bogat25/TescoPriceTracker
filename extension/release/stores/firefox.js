// Firefox add-ons API v5: https://mozilla.github.io/addons-server/topics/api/addons.html
const crypto = require("node:crypto");
const { jwt, poll, request } = require("../http.js");

const SLUG = "tesco-price-tracker";
const API = "https://addons.mozilla.org/api/v5/addons";

// Reviewers must be able to check where third-party and generated files come from.
const REVIEW_NOTES = `content/chart.umd.min.js is the unchanged file from the official Chart.js 4.5.1 release:
https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js
shared/theme.css and env/config.js are written by our build script (node extension/build.js) from plain text, nothing is minified.
The panel appears on any product page, for example https://bevasarlas.tesco.hu/shop/hu-HU/products/105344258
An account is only needed for price alerts.`;

// Every request needs its own token.
function authorization(env) {
  const now = Math.floor(Date.now() / 1000);
  const token = jwt("HS256", { iss: env.FIREFOX_API_KEY, jti: crypto.randomUUID(), iat: now, exp: now + 240 },
    (body) => crypto.createHmac("sha256", env.FIREFOX_API_SECRET).update(body).digest("base64url"));
  return { Authorization: `JWT ${token}` };
}

module.exports = {
  name: "Firefox Add-ons",
  package: "firefox",
  keys: ["FIREFOX_API_KEY", "FIREFOX_API_SECRET"],
  listing: `https://addons.mozilla.org/firefox/addon/${SLUG}/`,
  dashboard: `https://addons.mozilla.org/developers/addon/${SLUG}/versions/submit/`,

  async live() {
    return (await request(`${API}/addon/${SLUG}/`)).json?.current_version?.version ?? null;
  },

  async review(env) {
    const { json } = await request(`${API}/addon/${SLUG}/versions/?filter=all_without_unlisted`, { headers: authorization(env) });
    const newest = json.results?.[0];
    return newest && newest.file.status !== "public" ? `${newest.version} ${newest.file.status}` : null;
  },

  async upload({ env, zip, version, notes, wait, log }) {
    log("uploading");
    const form = new FormData();
    form.append("channel", "listed");
    form.append("upload", new Blob([zip], { type: "application/zip" }), `tesco-price-tracker-${version}.zip`);
    const { json: { uuid } } = await request(`${API}/upload/`, { method: "POST", headers: authorization(env), body: form });
    log("waiting for Mozilla's automatic checks");
    const checked = await poll(wait, "The check", async () => {
      const { json } = await request(`${API}/upload/${uuid}/`, { headers: authorization(env) });
      return json.processed ? json : null;
    });
    if (!checked.valid) {
      const problems = (checked.validation?.messages ?? []).filter((message) => message.type === "error").map((message) => message.message);
      throw new Error(`Mozilla's checks failed: ${problems.join(", ") || checked.url}`);
    }
    log("sending it for review");
    await request(`${API}/addon/${SLUG}/versions/`, {
      method: "POST",
      headers: { ...authorization(env), "Content-Type": "application/json" },
      body: JSON.stringify({ upload: uuid, release_notes: { "en-US": notes.en, hu: notes.hu }, approval_notes: REVIEW_NOTES }),
    });
    return `${version} sent for review`;
  },
};
