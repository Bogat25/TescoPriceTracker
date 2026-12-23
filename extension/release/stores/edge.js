// Microsoft Edge Add-ons API v1.1:
// https://learn.microsoft.com/microsoft-edge/extensions/update/api/using-addons-api
const { poll, request } = require("../http.js");

const ID = "hmackcokbogndgnjhicbkbmefmpmlbin";
const API = "https://api.addons.microsoftedge.microsoft.com/v1/products";

/** Waits for an upload or a submission. Both answer with an address to ask for the result. */
async function finish(wait, what, headers, url) {
  const result = await poll(wait, what, async () => {
    const { json } = await request(url, { headers });
    return json.status === "InProgress" ? null : json;
  });
  if (result.status !== "Succeeded") {
    const details = [result.errorCode, result.message, ...(result.errors ?? []).map((error) => error.message ?? JSON.stringify(error))];
    throw new Error(`${what} failed: ${details.filter(Boolean).join(", ")}`);
  }
}

// The Location header holds only the ID of the operation.
const operation = (response) => {
  const id = response.headers.get("location")?.split("/").pop();
  if (!id) throw new Error("Microsoft did not say which operation to follow. Look at the dashboard.");
  return id;
};

module.exports = {
  name: "Microsoft Edge Add-ons",
  package: "edge",
  keys: ["EDGE_PRODUCT_ID", "EDGE_CLIENT_ID", "EDGE_API_KEY"],
  listing: `https://microsoftedge.microsoft.com/addons/detail/${ID}`,
  dashboard: "https://partner.microsoft.com/dashboard/microsoftedge/overview",

  async live() {
    return (await request(`https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${ID}`)).json?.version ?? null;
  },

  async upload({ env, zip, version, wait, log }) {
    const headers = { Authorization: `ApiKey ${env.EDGE_API_KEY}`, "X-ClientID": env.EDGE_CLIENT_ID };
    const submissions = `${API}/${env.EDGE_PRODUCT_ID}/submissions`;
    log("uploading");
    const draft = operation(await request(`${submissions}/draft/package`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/zip" }, body: zip,
    }));
    await finish(wait, "The upload", headers, `${submissions}/draft/package/operations/${draft}`);
    log("sending it for review");
    const submission = operation(await request(submissions, { method: "POST", headers }));
    await finish(wait, "The submission", headers, `${submissions}/operations/${submission}`);
    return `${version} sent for review`;
  },
};
