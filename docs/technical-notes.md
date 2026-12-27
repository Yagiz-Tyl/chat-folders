# Technical notes

Plain JavaScript on Manifest V3, with no build step and no runtime dependencies.

- **Few permissions.** The extension asks for `storage` and `unlimitedStorage`, and runs only on `chatgpt.com` and `claude.ai`.
- **Encrypted at rest.** Folders are sealed with AES-256-GCM, using a key that cannot be exported.
- **One owner for the data.** Only the background service worker can open the store. The panel asks it for each change, and changes run one at a time, so two tabs cannot overwrite each other.
- **Closed to the page.** The panel sits in a closed shadow root and stops typing, paste and drag events before the site can see them.
- **One file per moving part.** Everything that depends on how the two sites are built is in [`src/sites.js`](../src/sites.js).

The 34 automated [tests](../tests) run the extension in real Chromium against sample pages. They cover encryption, undo, damaged data, two open tabs and 5,000 chats.

## Installing

For the copyright holder and people with written permission.

1. Put this folder somewhere permanent. If it moves, Chrome treats it as a new extension and your folders no longer show, so download a backup first.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the folder.
3. Refresh any open ChatGPT and Claude tabs.

To update, replace the files in the same folder, press the reload icon on the extension's card in `chrome://extensions`, then refresh your tabs. Do the same when going back to an older version. If you skip the reload and restart Chrome, the panel stays hidden until you press it. Nothing is deleted.

## Running the tests

With Node 22:

```sh
npm install --no-save playwright && npx playwright install chromium
node --test tests/*.test.mjs
```
