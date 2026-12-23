# Releasing the browser extension

One version, one command, three stores. `publish.js` builds the packages, checks them and sends them for review. The stores then publish the update themselves, usually within a few days.

## Every release

1. In a branch, raise `version` in `manifest.json` and write what is new in `release/notes.json` (same version number, English and Hungarian). Merge it to `master`.
2. On your own computer, in an up to date copy of `master`:

   ```
   cd extension
   node publish.js
   ```

3. It shows the release notes and asks before it sends anything. Answer `y`.
4. Later, see how far it got:

   ```
   node publish.js status
   ```

A store without keys in `.env` is not skipped silently. The command prints where to upload the file by hand, so the first release also works without any setup.

| Command | What it does |
| --- | --- |
| `node publish.js status` | Which version is live in each store and whether its keys work. For Chrome and Firefox also what is waiting for review. Edge can only test its keys during an upload |
| `node publish.js check` | Builds and checks the packages, sends nothing |
| `node publish.js` | Sends this version to every store |
| `node publish.js firefox edge` | Only to these stores |
| `node publish.js --yes` | Does not ask first, used by `deploy.sh --publish-extension` |

The command refuses to send anything when

- the files differ from `master` on GitHub,
- the release notes are for another version,
- a file named in the manifest is missing from the package,
- `.env` points the extension at other addresses than the public site.

It leaves out a store where this version is already live. If one store fails, the others still go out, and running the command again repeats only what is missing.

## Keys, once per store

Copy `.env.example` to `.env` and fill in the store part. `.env` and the Google key file are ignored by Git. Never commit them and never send them to anyone.

### Chrome

1. In [Google Cloud](https://console.cloud.google.com/apis/library/chromewebstore.googleapis.com) choose or create a project and enable the **Chrome Web Store API**.
2. Under [Service accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) create an account. It needs no roles. Open it, then **Keys**, **Add key**, **Create new key**, **JSON**. Save the file as `extension/chrome-service-account.json`.
3. In the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) add the email address in the **Service account** section. It takes only one.
4. In the same dashboard under **Publisher**, **Settings** copy the **Publisher ID** to `CHROME_PUBLISHER_ID`.

### Edge

1. In [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/publishapi) open **Publish API**, enable the new experience and choose **Create API credentials**.
2. Copy the client ID to `EDGE_CLIENT_ID` and the API key to `EDGE_API_KEY`. The key expires, the page shows when. Then create a new one.
3. Open the extension's overview page and copy the **Product ID** to `EDGE_PRODUCT_ID`.

### Firefox

1. Open [Manage API keys](https://addons.mozilla.org/developers/addon/api/key/), confirm the email address and choose **Generate new credentials**.
2. Copy the JWT issuer to `FIREFOX_API_KEY` and the JWT secret to `FIREFOX_API_SECRET`. The secret is shown only once.

## What still needs a click

The stores do not offer everything through their interfaces.

- **Descriptions and screenshots.** The texts are in `release/listing.md`, the pictures in `ExtensionImages/`. Update them in each dashboard when they change.
- **Privacy answers.** Change them in each dashboard, and in the website's privacy policy, when the extension starts to send something new. For Firefox the answer is part of `manifest.json`, under `data_collection_permissions`.

The Firefox ID `tesco-price-tracker@example.com` looks like a placeholder, but it is the ID of the live add-on. Never change it. With another ID the current users would get no more updates.

## Other browsers

- **Brave, Vivaldi, Opera, Arc and other Chromium browsers** install the extension from the Chrome Web Store. Nothing extra to do.
- **Firefox for Android** uses the same Firefox package.
- **Opera's own store** has no interface for uploads. Use the Chrome package at [addons.opera.com/developer](https://addons.opera.com/developer/).
- **Safari** needs a Mac with Xcode, which converts the Chrome package with `xcrun safari-web-extension-converter dist/chrome`, and a paid Apple developer account.

To add a store to the command, add one file to `release/stores/`. It says which package it uses (`package`), which keys it needs (`keys`), where people find it (`listing`, `dashboard`), how to read the live version (`live`) and how to send a new one (`upload`). `edge.js` is the shortest example. If the browser needs its own manifest, add it to `PLATFORMS` and `manifestFor` in `build.js`.
