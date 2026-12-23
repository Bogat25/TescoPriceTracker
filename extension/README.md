# Tesco Price Tracker extension

Shows the price history of a product right on Tesco Hungary's product pages, and lets visitors set price alerts there. It looks like the [Price Tracker website](https://price-tracker.gavaller.com) and uses the same account.

## What it does

- A panel below the product with the current, lowest, highest and average price, the trend and a chart.
- 7, 30, 90 or 180 days or the full history. The default is 30 days ending on the last tracked date.
- Clubcard prices on or off. The numbers use the best eligible price of each day and skip days without a price. The trend compares the latest day with the first recorded price in the range.
- Download of the chosen range as CSV, with ISO dates and prices in forints.
- Price alerts by target price or percentage, with the same form as on the website.
- A popup with the account, the settings and the first five alerts.
- Hungarian and English, light and dark. On Tesco the language follows the page. The theme is shared by the panel and the popup.

It works on `https://bevasarlas.tesco.hu/shop/*/products/*` and `https://bevasarlas.tesco.hu/groceries/*/products/*`.

## Try it on your computer

It needs Node.js 20 or newer and no packages.

```
cd extension
node build.js
```

- **Chrome, Edge**: open `chrome://extensions` or `edge://extensions`, switch on developer mode, choose **Load unpacked** and select `extension/dist/chrome`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `extension/dist/firefox/manifest.json`.

After a change run `node build.js` again and reload the extension. The `extension/` folder itself cannot be loaded, because the colours and the font are added by the build.

Tests: `node --test tests/*.test.cjs` in the repository root.

## Same look as the website

The build takes the colours from `frontend/src/styles.css` and the font from `frontend/public/fonts`. When they change on the website, the next release of the extension has them too. If a colour the extension needs is renamed, the build stops and says which one.

Sizes and wording follow the website's components by hand:

| Extension | Website |
| --- | --- |
| Number tiles | `product-detail.scss` |
| Chart | `shared/history/` |
| Alert card | `shared/store-alert-form/` |
| Icons, logo, flags | `shared/icon.ts`, `shared/language-flag.ts` |

## Files

- `manifest.json`: for every browser. The build removes what a browser does not know.
- `background/`: requests to the API, login and alerts.
- `content/`: the panel on Tesco. `chart.umd.min.js` is the unchanged official file of Chart.js 4.5.1.
- `popup/`: the toolbar popup.
- `shared/ui.js`: icons and price format for both.
- `build.js`, `publish.js`, `release/`: packages and stores, see [RELEASING.md](RELEASING.md).

## License

See [LICENSE](../LICENSE).
