// Releases the extension to the browser stores.
//
//   node publish.js status                 which version is live in each store, and whether the keys work
//   node publish.js check                  build and check the packages, send nothing
//   node publish.js                        send this version to every store
//   node publish.js firefox edge           only to these
//   node publish.js --yes                  do not ask before sending
//
// A store without keys in .env gets the steps for uploading by hand instead.
// Each store is one file in release/stores. How to get the keys: RELEASING.md.

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");
const { addresses, build, loadEnv, zipPath } = require("./build.js");

const STORES = Object.fromEntries(fs.readdirSync(path.join(__dirname, "release", "stores")).sort()
  .map((file) => [path.basename(file, ".js"), require(`./release/stores/${file}`)]));

const readJson = (...name) => JSON.parse(fs.readFileSync(path.join(__dirname, ...name), "utf8"));
const missingKeys = (store, env) => store.keys.filter((key) => !env[key]);
const message = (error) => error.cause?.message ?? error.message;

/** 1 when a is newer than b, -1 when it is older, 0 when they are the same. */
function compare(a, b) {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/** Every file the manifest and its pages name, so a renamed file cannot ship half broken. */
function referencedFiles(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const files = [
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon), manifest.action.default_popup,
    ...(manifest.background.scripts ?? [manifest.background.service_worker]),
    ...manifest.content_scripts.flatMap((script) => [...script.js, ...script.css]),
    ...manifest.web_accessible_resources.flatMap((entry) => entry.resources),
  ];
  const popup = manifest.action.default_popup;
  const html = fs.readFileSync(path.join(dir, popup), "utf8");
  for (const [, link] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) files.push(path.posix.join(path.posix.dirname(popup), link));
  return [...new Set(files)];
}

/** Builds the packages and returns what is wrong with them. */
function checkPackages(stores, version, notes, env) {
  const problems = [];
  if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`The version in manifest.json must look like 1.2.3, it is ${version}`);
  if (notes.version !== version) problems.push(`release/notes.json describes ${notes.version}, manifest.json is ${version}`);
  if (!notes.en?.trim() || !notes.hu?.trim()) problems.push("release/notes.json needs text in both languages");
  const { changed } = addresses(env);
  if (changed.length) problems.push(`.env changes ${changed.join(", ")}, a release must use the public addresses`);
  for (const platform of new Set(stores.map((store) => store.package))) {
    const zip = build(platform);
    const dir = path.join(path.dirname(zip), platform);
    for (const file of referencedFiles(dir)) {
      if (!fs.existsSync(path.join(dir, file))) problems.push(`${platform}: ${file} is missing`);
    }
  }
  return problems;
}

/** Only reviewed code goes to visitors: the files must be the same as on GitHub's master. */
function checkSource() {
  const git = (...args) => execFileSync("git", args, { cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const sources = [".", "../frontend/src/styles.css", "../frontend/public/fonts"];
  try {
    git("fetch", "--quiet", "origin", "master");
  } catch {
    return ["Could not fetch origin/master to compare with"];
  }
  const changed = [
    ...git("diff", "--name-only", "origin/master", "--", ...sources).split("\n"),
    ...git("ls-files", "--others", "--exclude-standard", "--", ".").split("\n"),
  ].filter(Boolean);
  return changed.length ? [`These files differ from master on GitHub, merge or pull first: ${changed.join(", ")}`] : [];
}

/** Whether this store's keys are there and accepted, and what is waiting for review. */
async function keyState(store, env) {
  const missing = missingKeys(store, env);
  if (missing.length) return `no keys yet, .env has no ${missing.join(", ")}`;
  if (!store.review) return "keys are filled in, this store can only test them during an upload";
  try {
    return `keys work, ${await store.review(env) ?? "nothing is waiting for review"}`;
  } catch (error) {
    return `keys do NOT work: ${message(error).replace(/\s+/g, " ")}`;
  }
}

async function status(stores, version, env) {
  console.log(`This folder: ${version}\n`);
  for (const store of stores) {
    const live = await store.live().catch((error) => `unknown (${message(error)})`);
    console.log(`${store.name.padEnd(24)} ${String(live ?? "not listed").padEnd(8)}  ${store.listing}`);
    console.log(`${" ".repeat(25)}${await keyState(store, env)}`);
  }
}

function manualSteps(store, version, env) {
  console.log(`\n${store.name}: no ${missingKeys(store, env).join(", ")} in .env, so upload ${version} by hand:
  1. Open ${store.dashboard}
  2. Upload ${zipPath(store.package)}
  3. Paste the texts from release/notes.json, and from release/listing.md if they changed
  4. Send it for review`);
}

async function release(names, { yes }) {
  const env = loadEnv();
  const { version } = readJson("manifest.json");
  const notes = readJson("release", "notes.json");
  const stores = names.map((name) => STORES[name]);

  const problems = [...checkPackages(stores, version, notes, env), ...checkSource()];
  if (problems.length) throw new Error(problems.join("\n"));

  const waiting = [];
  for (const store of stores) {
    const live = await store.live();
    if (live && compare(version, live) <= 0) console.log(`${store.name}: ${live} is already live, nothing to send`);
    else waiting.push(store);
  }
  const automatic = waiting.filter((store) => !missingKeys(store, env).length);
  const byHand = waiting.filter((store) => missingKeys(store, env).length);

  let failed = false;
  if (automatic.length) {
    console.log(`\nVersion ${version}\n\n${notes.en}\n\n${notes.hu}\n`);
    if (!yes) {
      const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
      const answer = await prompt.question(`Send ${version} to ${automatic.map((store) => store.name).join(", ")}? (y/N) `);
      prompt.close();
      if (!/^y(es)?$/i.test(answer.trim())) {
        console.log("Nothing was sent.");
        return;
      }
    }
    for (const store of automatic) {
      const log = (text) => console.log(`${store.name}: ${text}`);
      try {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        log(await store.upload({ env, version, notes, log, wait, zip: fs.readFileSync(zipPath(store.package)) }));
      } catch (error) {
        // One store being down must not stop the others. Running the command again skips the finished ones.
        failed = true;
        log(`FAILED: ${message(error)}`);
      }
    }
  }
  for (const store of byHand) manualSteps(store, version, env);
  if (failed) process.exitCode = 1;
}

async function main(args) {
  const names = args.filter((arg) => !arg.startsWith("--") && arg !== "status" && arg !== "check");
  const unknown = [...names.filter((name) => !STORES[name]), ...args.filter((arg) => arg.startsWith("--") && arg !== "--yes")];
  if (unknown.length) throw new Error(`Unknown: ${unknown.join(", ")}. Stores: ${Object.keys(STORES).join(", ")}`);
  const chosen = names.length ? names : Object.keys(STORES);
  const stores = chosen.map((name) => STORES[name]);
  const { version } = readJson("manifest.json");

  if (args.includes("status")) return status(stores, version, loadEnv());
  if (args.includes("check")) {
    const problems = checkPackages(stores, version, readJson("release", "notes.json"), loadEnv());
    if (problems.length) throw new Error(problems.join("\n"));
    for (const store of stores) console.log(`${store.name.padEnd(24)} ${zipPath(store.package)}`);
    console.log(`Version ${version} is ready.`);
    return;
  }
  return release(chosen, { yes: args.includes("--yes") });
}

module.exports = { STORES, checkPackages, compare, keyState, referencedFiles };

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(message(error));
    process.exitCode = 1;
  });
}
