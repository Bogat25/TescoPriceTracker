// Writes index.hu.html next to index.html after `ng build`.
//
// nginx serves it for every page under /hu/. Its <base href="/hu/"> keeps the
// router inside the Hungarian site, so every link the app renders gets the /hu
// prefix and TranslationService reads the language from it. Its head carries
// Hungarian defaults for link previews and for crawlers that do not run the app.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const browser = join(process.cwd(), 'dist', 'tesco_website', 'browser');
const html = readFileSync(join(browser, 'index.html'), 'utf8');

const title = 'Price Tracker: élelmiszerárak, ártörténet és árfigyelés';
const description =
  'Hasonlítsd össze a magyar áruházak élelmiszerárait, kövesd az ártörténetet és az akciókat, és állíts be ingyenes árcsökkenés-értesítőt.';

const replacements = [
  [/<html lang="en"/, '<html lang="hu"'],
  [/<base href="\/">/, '<base href="/hu/">'],
  [/<title>[^<]*<\/title>/, `<title>${title}</title>`],
  [/(<meta name="description" content=")[^"]*"/, `$1${description}"`],
  [/(<meta property="og:title" content=")[^"]*"/, `$1${title}"`],
  [/(<meta property="og:description" content=")[^"]*"/, `$1${description}"`],
  [/(<meta property="og:url" content=")[^"]*"/, '$1https://price-tracker.gavaller.com/hu"'],
  [/(<meta name="twitter:title" content=")[^"]*"/, `$1${title}"`],
  [/(<meta name="twitter:description" content=")[^"]*"/, `$1${description}"`],
];

let localized = html;
for (const [pattern, replacement] of replacements) {
  if (!pattern.test(localized)) throw new Error(`index.html no longer matches ${pattern}`);
  localized = localized.replace(pattern, replacement);
}
writeFileSync(join(browser, 'index.hu.html'), localized);
console.log('Wrote index.hu.html');
