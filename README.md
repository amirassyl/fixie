# Fixie

**Focus + pixie.** A tiny companion in your browser that protects your thinking.

Built at JAPAN BY CHOICE: Global Builders Hackathon (Beppu, December 19–20, 2026).

## Status

- [x] Closes distracting tabs (from Tablin)
- [x] Pauses chatbot prompts that hand over your thinking and suggests a better one (ChatGPT,
      Claude, Gemini; in English and Japanese)
- [x] Speeds up clearly each time you come back (up to 6×)
- [x] Focus sessions that run until you stop them
- [ ] New characters: dot, fairy frog, walking fish
- [ ] Goal and thinking score

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/`.

Run all checks with `npm run check`, and the real-Chrome tests with `npm run test:e2e` and
`npm run test:e2e:coach`.

## Prompt coach

1. A quick check in the browser decides whether a prompt hands over the thinking. Everything else is
   sent normally and goes nowhere else.
2. A paused prompt goes to a small server ([server/](server/)), which asks the OpenAI API for a
   better version. Fixie's server doesn't store it.
3. You choose: use it, edit it, or send your own anyway.

If the server is slow, unreachable or turned off in Settings, Fixie uses a built-in suggestion. The
server address is `COACH_ENDPOINT` in `src/shared/constants.ts`; while it is empty, only built-in
suggestions are used.

## Built on Tablin

Fixie started from [Tablin](https://github.com/Krishiv-Vaid/tablin) by Krishiv Vaid, used under the
[MIT License](LICENSE). The tab-closing engine, focus timer, achievements and original character
come from Tablin, and its commits are kept in this repository's history. Everything after the
commit "chore: start Fixie from Tablin" was made for the hackathon. The original README is in
[docs/TABLIN-README.md](docs/TABLIN-README.md).
