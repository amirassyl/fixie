# Fixie coach server

A small Cloudflare Worker that turns a flagged prompt into a better one with the OpenAI API. It
exists so the OpenAI key never ships inside the extension.

- Accepts requests from browser extensions only, 2,000 characters at most. The origin check stops
  websites, not scripts, so the rate limits and the spending limit on the OpenAI project matter.
- Rate limited per network and overall.
- Doesn't store or log prompts, and asks OpenAI not to store the response (`store: false`).

```bash
cd server
npx wrangler secret put OPENAI_API_KEY   # paste the key when asked; never commit it
npx wrangler deploy
```

To run it locally, put `OPENAI_API_KEY=...` in `server/.dev.vars` (ignored by git) and run
`npx wrangler dev`.
