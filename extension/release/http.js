// What the three store modules share.

/** fetch() that fails with the store's own explanation. Never prints the request, it holds the keys. */
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(120_000) });
  const text = await response.text();
  if (!response.ok) {
    const { origin, pathname } = new URL(url);
    throw new Error(`${response.status} from ${origin}${pathname}\n${text.slice(0, 1500)}`);
  }
  let json = null;
  try { json = JSON.parse(text); } catch { /* some answers are XML or empty */ }
  return { json, text, headers: response.headers };
}

const base64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

/** A signed token as Google and Mozilla expect it. `sign` gets the text to sign. */
function jwt(alg, claims, sign) {
  const body = `${base64url({ alg, typ: "JWT" })}.${base64url(claims)}`;
  return `${body}.${sign(body)}`;
}

/** Asks again every five seconds until `check` returns something, for at most ten minutes. */
async function poll(wait, what, check) {
  for (let i = 0; i < 120; i++) {
    const result = await check();
    if (result) return result;
    await wait(5000);
  }
  throw new Error(`${what} is still not finished after ten minutes. Look at the store's dashboard.`);
}

module.exports = { jwt, poll, request };
