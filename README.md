<p align="center">
  <img src="docs/cover.png" width="100%" alt="Your AI chats, finally filed. Chat Folders is a Chrome extension that sorts your ChatGPT and Claude chats into one set of folders. Its panel is shown next to a row of colored folders.">
</p>

# Chat Folders

Folders, tags and search for your ChatGPT and Claude chats, in one side panel. A folder can hold chats from both sites, so a project stays together wherever you asked the question. There is no account and no server: your folders stay in your browser, encrypted.

<sub>Chat Folders is an independent project. It is not made, endorsed or supported by OpenAI or Anthropic.</sub>

## See it work

![The panel lists eight unfiled chats, suggests folders for six of them, and files all six with one click.](docs/demo.gif)

List the chats on the page, check the suggested folders, and file them all with one click. The recording shows the real panel on a sample page with made-up chats.

## What it does

| Keep everything in folders | File many chats at once | Find a chat on either site |
| :---: | :---: | :---: |
| <img src="docs/panel-folders.png" width="260" alt="Panel with a pinned chat and the folders Cooking, Japan trip and Launch plan"> | <img src="docs/panel-suggestions.png" width="260" alt="Suggested folders, with a checkbox next to each chat"> | <img src="docs/panel-search-dark.png" width="260" alt="Dark panel filtered by the tag work, showing chats from ChatGPT and Claude"> |

- **Folders and subfolders** with colors, plus pinned chats at the top. File a chat with a click, or drag its link onto a folder.
- **Folder suggestions** based on the words in your chat titles and folders. They are worked out in your browser, without an AI service, and nothing moves until you approve it.
- **Search and tags** across both sites. Search looks at titles, tags and folder names, in any word order, and ignores capitals and accents. Type `#work` to search tags only.
- **Select several** chats to move or tag them together.
- **Ways back:** undo, up to 10 earlier copies of your folders, and a backup file you can download and restore.
- **English and Turkish.** A new install follows your browser: Turkish if it is set to Turkish, English otherwise. You can switch in the settings.
- **Out of the way:** hide the edge button and open the panel with <kbd>Option</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> on Windows). It follows light and dark mode.

## Privacy

| | |
| --- | --- |
| **Stored** | IDs, titles, folders, tags and pins of the chats you organize, plus your panel settings. Only in this browser profile. |
| **Read, not stored** | The address and title of the open chat while the panel is open. Chat titles loaded on the page, only when you press **Get my chats**. |
| **Not read** | Your messages, uploaded files, passwords, payment details, API keys and cookies. |
| **Sent anywhere** | Nothing. There is no server, analytics or tracking. |

Two limits worth knowing: the encryption key is kept in the same browser profile, so someone with access to your computer account could still reach your folders, and a backup file you download is not encrypted. The full policy is in [`privacy.html`](privacy.html), and in Turkish in [`gizlilik.html`](gizlilik.html).

## Under the hood

Plain JavaScript on Manifest V3, with no build step and no runtime dependencies.

- **Few permissions.** The extension asks for `storage` and `unlimitedStorage`, and runs only on `chatgpt.com` and `claude.ai`.
- **Encrypted at rest.** Folders are sealed with AES-256-GCM, using a key that cannot be exported.
- **One owner for the data.** Only the background service worker can open the store. The panel asks it for each change, and changes run one at a time, so two tabs cannot overwrite each other.
- **Closed to the page.** The panel sits in a closed shadow root and stops typing, paste and drag events before the site can see them.
- **One file per moving part.** Everything that depends on how the two sites are built is in [`src/sites.js`](src/sites.js).

The [tests](tests) run the extension in real Chromium, on sample pages, without contacting either site. They cover encryption, undo, damaged data, two open tabs and 5,000 chats.

## Status

Version 0.5.0, in active development.

- All 34 tests pass on sample pages. This version has not been confirmed on the live ChatGPT and Claude sites yet, including the new support for listing chats from project pages.
- It is not on the Chrome Web Store.

<details>
<summary><b>Installing and testing it</b> (for the copyright holder and people with written permission)</summary>

1. Put this folder somewhere permanent. If it moves, Chrome treats it as a new extension and your folders no longer show, so download a backup first.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the folder.
3. Refresh any open ChatGPT and Claude tabs.

To update, replace the files in the same folder, press the reload icon on the extension's card in `chrome://extensions`, then refresh your tabs. Do the same when going back to an older version. If you skip the reload and restart Chrome, the panel stays hidden until you press it. Nothing is deleted.

To run the tests with Node 22:

```sh
npm install --no-save playwright && npx playwright install chromium
node --test tests/*.test.mjs
```

</details>

## License

**This is not open source.** The code is public so you can read it and check what it does. Using, copying, changing, distributing or selling it needs written permission first. See [LICENSE](LICENSE).

Questions, feedback, or a request for permission? [Open an issue](https://github.com/Yagiz-Tyl/sohbet-klasorleri/issues). Issues are public, so leave out anything private.

Made by [Yagiz-Tyl](https://github.com/Yagiz-Tyl), with coding help from Claude.
