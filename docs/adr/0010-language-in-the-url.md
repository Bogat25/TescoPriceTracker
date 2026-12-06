# 10. The language is part of the URL

**Status:** accepted, 2026-12-06

## Context

The site has a complete Hungarian translation, but the language came from a
cookie, or on a first visit from the browser. Every page had one URL, and what
it showed depended on who asked. Search engines crawl without cookies and with
an English browser, so they only ever saw the English site. The people the site
is for search in Hungarian, for Hungarian product names, and a Hungarian page
that no search engine has seen cannot be found.

## Decision

**English at the root, Hungarian under `/hu`.** `/products/1` and
`/hu/products/1` are the same page in two languages. The existing URLs, which
the browser extension and earlier search results point to, stay as they are.

**One build, two base hrefs.** nginx serves `index.hu.html` for every page under
`/hu/`. It is written after `ng build` by `scripts/localize-index.mjs` and
differs only in `<base href="/hu/">`, `<html lang="hu">` and the default head
text. Angular resolves every router link against the base, so the app stays
inside `/hu/` without a prefix in any template, and `TranslationService` reads
the language from the base href. Files the page loads relative to it
(`/hu/main-*.js`) are rewritten to the shared files.

**The URL wins over the cookie.** A Hungarian address always renders
Hungarian, because a search result or a shared link chose it. On an English
address, a visitor whose cookie says Hungarian, or whose browser does on a
first visit, is sent to the Hungarian address of the same page. Choosing a
language in the sidebar sets the cookie and opens the other address.

**Search engines get both, linked.** Each page declares its canonical URL in
its own language and `hreflang` alternates for `en`, `hu` and `x-default`
(English). The sitemaps list both addresses of every page and product.

## Consequences

- Switching language reloads the page, because the base href changes.
- The sitemaps are twice as long: 20,000 URLs per product file, still well
  under the 50,000 limit.
- A new page route needs its Hungarian title and description in its route
  data (`data.hu`), and a matching pattern in both nginx route lists.
- Angular's default title strategy is switched off. `SeoService` sets every
  title, in the page's language.
