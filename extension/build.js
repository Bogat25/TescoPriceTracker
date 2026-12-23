// Builds the extension for each browser into dist/<browser> and dist/*.zip.
//
//   node build.js                 every browser
//   node build.js chrome firefox  only these
//
// The colours, the font and its license come from the website (frontend/), so
// the extension always looks like it. Addresses can be changed in .env, see
// .env.example. Nothing in there is needed for a normal build.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const FRONTEND = path.join(__dirname, "..", "frontend");
const OUT = path.join(__dirname, "dist");
const PARTS = ["background", "content", "popup", "shared", "icons"];

// CRC-32, needed for the zip files.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Zip writer without dependencies. Firefox requires forward slashes in paths.
// Every file is dated 1980-01-01, so the same source always gives the same zip.
const DOS_DATE = (1 << 5) | 1;

function createZip(sourceDir, zipPath) {
  const localBlocks = [];
  const centralDir  = [];
  let offset = 0;

  function walk(dir, base) {
    for (const name of fs.readdirSync(dir).sort()) {
      const full      = path.join(dir, name);
      const entryPath = base ? `${base}/${name}` : name;   // ← always forward slash
      if (fs.statSync(full).isDirectory()) {
        walk(full, entryPath);
      } else {
        const raw        = fs.readFileSync(full);
        const deflated   = zlib.deflateRawSync(raw, { level: 9 });
        const useDeflate = deflated.length < raw.length;
        const fileData   = useDeflate ? deflated : raw;
        const method     = useDeflate ? 8 : 0;
        const crc        = crc32(raw);
        const nameBytes  = Buffer.from(entryPath, "utf8");

        // Local file header (30 bytes + name)
        const lh = Buffer.alloc(30 + nameBytes.length);
        lh.writeUInt32LE(0x04034b50, 0);
        lh.writeUInt16LE(20,         4);
        lh.writeUInt16LE(0x0800,     6);   // UTF-8 flag
        lh.writeUInt16LE(method,     8);
        lh.writeUInt16LE(0,         10);
        lh.writeUInt16LE(DOS_DATE,  12);
        lh.writeUInt32LE(crc,       14);
        lh.writeUInt32LE(fileData.length, 18);
        lh.writeUInt32LE(raw.length,      22);
        lh.writeUInt16LE(nameBytes.length, 26);
        lh.writeUInt16LE(0,         28);
        nameBytes.copy(lh, 30);

        localBlocks.push(lh, fileData);

        // Central directory entry (46 bytes + name)
        const cd = Buffer.alloc(46 + nameBytes.length);
        cd.writeUInt32LE(0x02014b50,  0);
        cd.writeUInt16LE(20,          4);
        cd.writeUInt16LE(20,          6);
        cd.writeUInt16LE(0x0800,      8);
        cd.writeUInt16LE(method,     10);
        cd.writeUInt16LE(0,          12);
        cd.writeUInt16LE(DOS_DATE,   14);
        cd.writeUInt32LE(crc,        16);
        cd.writeUInt32LE(fileData.length, 20);
        cd.writeUInt32LE(raw.length,      24);
        cd.writeUInt16LE(nameBytes.length, 28);
        cd.writeUInt16LE(0,          30);
        cd.writeUInt16LE(0,          32);
        cd.writeUInt16LE(0,          34);
        cd.writeUInt16LE(0,          36);
        cd.writeUInt32LE(0,          38);
        cd.writeUInt32LE(offset,     42);
        nameBytes.copy(cd, 46);

        offset += lh.length + fileData.length;
        centralDir.push(cd);
      }
    }
  }

  walk(sourceDir, "");

  const cdBuf = Buffer.concat(centralDir);
  const eocd  = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50,        0);
  eocd.writeUInt16LE(0,                 4);
  eocd.writeUInt16LE(0,                 6);
  eocd.writeUInt16LE(centralDir.length, 8);
  eocd.writeUInt16LE(centralDir.length, 10);
  eocd.writeUInt32LE(cdBuf.length,      12);
  eocd.writeUInt32LE(offset,            16);
  eocd.writeUInt16LE(0,                 20);

  fs.writeFileSync(zipPath, Buffer.concat([...localBlocks, cdBuf, eocd]));
}

const ADDRESSES = {
  API_BASE_URL: "https://price-tracker.gavaller.com/api/tesco",
  ALERTS_API_URL: "https://price-tracker.gavaller.com/api/alerts",
  AUTH_GATEWAY_URL: "https://gateway.gavaller.com",
  WEBSITE_URL: "https://price-tracker.gavaller.com",
};

/** Settings from extension/.env. Store keys may also come from the shell. */
function loadEnv() {
  const file = path.join(__dirname, ".env");
  const env = {};
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (match) env[match[1]] = match[2];
    }
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (value && /^(CHROME|EDGE|FIREFOX)_/.test(key)) env[key] = value;
  }
  return env;
}

/** The addresses to build with, and which of them differ from the public site. */
function addresses(env) {
  const values = Object.fromEntries(Object.entries(ADDRESSES).map(([key, value]) => [key, env[key] || value]));
  return { values, changed: Object.keys(ADDRESSES).filter((key) => values[key] !== ADDRESSES[key]) };
}

// Layout sizes of the website that mean nothing inside the extension.
const SITE_ONLY = /^--(page-|sidebar-|font-mono)/;

/** The website's design tokens, limited to the extension's own elements. */
function themeCss(siteCss) {
  const block = (selector) => {
    const start = siteCss.indexOf(`\n${selector} {`);
    if (start < 0) throw new Error(`frontend/src/styles.css has no "${selector}" block any more`);
    const body = siteCss.slice(siteCss.indexOf("{", start) + 1, siteCss.indexOf("\n}", start));
    const lines = body.split("\n").map((line) => line.trim())
      .filter((line) => /^(--[\w-]+|color-scheme):.+;$/.test(line) && !SITE_ONLY.test(line));
    return lines.map((line) => `  ${line}`).join("\n");
  };
  const light = block(":root");
  const dark = block("[data-theme='dark']");
  for (const token of ["--brand", "--on-brand", "--accent", "--surface-card", "--surface-bg", "--text-primary",
    "--text-secondary", "--text-muted", "--text-up", "--text-down", "--border-color", "--hover-bg", "--input-bg"]) {
    if (!light.includes(`${token}:`)) throw new Error(`frontend/src/styles.css no longer sets ${token}`);
  }
  return `/* Written by build.js from frontend/src/styles.css. */\n.tpt-theme {\n${light}\n}\n`
    + `.tpt-theme[data-theme='dark'] {\n${dark}\n}\n`;
}

function manifestFor(platform) {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  if (platform === "firefox") {
    delete manifest.minimum_chrome_version;
    manifest.background = { scripts: ["background/background.js"], type: "module" };
  } else {
    delete manifest.browser_specific_settings;
  }
  return manifest;
}

/** Git on Windows can change line endings. The stores must get the same files from every computer. */
function unixLines(dir) {
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    if (!/\.(js|css|html|json|txt)$/.test(name)) continue;
    const file = path.join(dir, name);
    const text = fs.readFileSync(file, "utf8");
    if (text.includes("\r\n")) fs.writeFileSync(file, text.replaceAll("\r\n", "\n"));
  }
}

function build(platform) {
  const dir = path.join(OUT, platform);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const part of PARTS) fs.cpSync(path.join(__dirname, part), path.join(dir, part), { recursive: true });

  const write = (name, content) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  };
  const { values } = addresses(loadEnv());
  write("env/config.js", `// Written by build.js.\nexport default Object.freeze(${JSON.stringify(values, null, 2)});\n`);
  write("shared/theme.css", themeCss(fs.readFileSync(path.join(FRONTEND, "src", "styles.css"), "utf8").replace(/\r/g, "")));
  for (const font of ["inter.woff2", "Inter-OFL.txt"]) {
    write(`fonts/${font}`, fs.readFileSync(path.join(FRONTEND, "public", "fonts", font)));
  }
  write("manifest.json", JSON.stringify(manifestFor(platform), null, 2));
  unixLines(dir);

  const zip = zipPath(platform);
  createZip(dir, zip);
  return zip;
}

const PLATFORMS = ["chrome", "edge", "firefox"];
const zipPath = (platform) => path.join(OUT, `tesco-price-tracker-${platform}.zip`);

module.exports = { PLATFORMS, addresses, build, loadEnv, themeCss, unixLines, zipPath };

if (require.main === module) {
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((name) => !PLATFORMS.includes(name));
  if (unknown.length) {
    console.error(`Unknown browser: ${unknown.join(", ")}. Choose from ${PLATFORMS.join(", ")}.`);
    process.exit(1);
  }
  for (const platform of wanted.length ? wanted : PLATFORMS) {
    console.log(`${platform.padEnd(8)} ${path.relative(process.cwd(), build(platform))}`);
  }
}
