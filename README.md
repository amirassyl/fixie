# Fixie

**Focus + pixie.** A tiny companion in your browser that protects your thinking.

Built at JAPAN BY CHOICE: Global Builders Hackathon (Beppu, December 19–20, 2026).

## Status

- [x] Closes distracting tabs (from Tablin)
- [x] Pauses chatbot prompts that hand over your thinking and suggests a better one (ChatGPT,
      Claude, Gemini; in English and Japanese)
- [x] Speeds up clearly each time you come back (up to 6×)
- [x] Blurs the page as Fixie gets closer, and from the start on the third visit
- [x] Focus sessions that run until you stop them
- [x] Recall: a review page asks about earlier work after Fixie closes a tab
- [x] Three characters: a dot, a fairy frog and a walking fish
- [ ] Goal and thinking score

## Install

1. Download `fixie-0.1.0.zip` from the
   [latest release](https://github.com/amirassyl/fixie/releases/latest) and unzip it.
2. Open `chrome://extensions` in Chrome on a computer and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder. Keep the folder: Chrome runs Fixie from it.

## Build it yourself

Needs Node.js 20 or newer.

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/`.

Tuning options (speed, size, timing per site) live in a hidden Lab: click the version number at the
bottom of Settings five times. **Reset the Lab** puts them back.

Run all checks with `npm run check`, and the real-Chrome tests with `npm run test:e2e` and
`npm run test:e2e:coach`.

## Prompt coach

1. A quick check in the browser decides whether a prompt hands over the thinking. Everything else is
   sent normally and goes nowhere else.
2. A paused prompt goes to a small server ([server/](server/)), which asks the OpenAI API for a
   better version. Fixie's server doesn't store it.
3. The better version replaces yours in the chat box, unsent. Press Enter to send it, type to edit
   it, or press Undo to get your own back and send that.

If the server is slow, unreachable or turned off in Settings, Fixie uses a built-in suggestion. The
server address is `COACH_ENDPOINT` in `src/shared/constants.ts`; while it is empty, only built-in
suggestions are used.

## Recall

1. When you send a message Fixie paused, it keeps one question about the idea behind it. The
   question and key point come with the rewrite; without the server, a built-in question is used.
2. The next time Fixie closes a distracting tab, a review page opens in its place and asks it.
   If no question is due, the tab just closes.
3. "Got it" brings it back after 1, 3, 7, then 21 days. "Not yet" brings it back in 10 minutes.

Questions stay in this browser. Turn recall off or delete them in Settings. What you type
on the review page is never saved or sent.

## Built on Tablin

Fixie started from [Tablin](https://github.com/Krishiv-Vaid/tablin) by Krishiv Vaid, used under the
[MIT License](LICENSE). The tab-closing engine, focus timer, achievements and original character
come from Tablin, and its commits are kept in this repository's history. Everything after the
commit "chore: start Fixie from Tablin" was made for the hackathon. The original README is in
[docs/TABLIN-README.md](docs/TABLIN-README.md).
