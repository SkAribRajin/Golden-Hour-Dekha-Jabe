# Golden Hour

Stolen money moves from bank to bank in minutes, and then it is cash. Golden Hour is one AI service for all banks of Byte City. It reads
customers' messages in Bangla, Banglish and English, follows the money across the banks, and asks the right bank to freeze it under that
bank's own rules. Bank officers can follow every step and see why it was taken.

Built by team Dekha Jabe for the final of the Byte City AI Hackathon, RUET CSE Fest 2K27.

- [How it works, with diagrams](docs/architecture.md)
- [Who may see what, and why](docs/access-rules.md)

## What the AI does, and what code does

| AI | Code |
| --- | --- |
| Reads messages, scanned files and bank documents | Follows the money, adds up amounts, keeps time |
| Judges whether it was theft, and each account's role | Checks that every cited fact, payment and account exists |
| Writes the answers to customers and reports to banks | Applies the bank's rule, asks for freezes, decides who sees what |

The AI can't freeze anything by itself. It must cite numbered facts from bank records, and a wrong answer goes back to it.

## Run it on your computer

You need Node.js 24 or newer, Docker, and a free API key from Google AI Studio. Claude and Groq keys are optional backups.

1. Start the Test Runner. On Windows, write it on one line without the `\` signs.
   ```
   docker run --rm -p 127.0.0.1:12027:12027 --add-host=host.docker.internal:host-gateway \
     naim145/byte-city-test-runner
   ```
2. Open http://localhost:12027 and register with the address `http://host.docker.internal:9000/events`.
3. Copy `.env.example` to `.env`, and fill in the key you got, your AI keys and an admin login. Without `DATABASE_URL`, records are kept in the
   local folder `.data`.
4. Build the website, then start the server:
   ```
   cd frontend
   npm ci
   npm run build
   cd ../backend
   npm ci
   npm start
   ```
5. Open http://localhost:9000, sign in as the admin, and start `test-1` in the Test Runner.

To stop the server press Ctrl+C. To restart it run `npm start` again: it continues unfinished cases and fetches the events it missed.
After a new website build, restart the server too.

While you change the website, `npm run dev` in `frontend/` shows it at http://localhost:5180.

## Run it online

One server runs everything, with a Postgres database.

| Setting | Value |
| --- | --- |
| Build | `cd frontend && npm ci --include=dev && npm run build && cd ../backend && npm ci` |
| Start | `cd backend && npm start` |
| Health check | `/health` |
| Environment | Every name in `.env.example`, and `NODE_ENV=production` |

## Tests

```
cd backend && npm run check && npm test
cd frontend && npm run check
```

## Check the optional tasks

| Task | How to see it |
| --- | --- |
| Linked cases | When two victims' money reaches the same account in one run, both cases show "Linked cases" on the right. No practice scenario has this, so an automatic test covers it: in `backend/`, run `node --test test/two-victims.test.ts` |
| Money map | Open any theft case. "Where the money went" shows each bank and what was frozen. Press Replay to watch it happen |
| Officer corrections | As a bank officer, open a case and choose "This decision is wrong". A later, similar case shows the step "Used officer correction" or "Weighed officer correction" |
| Private logs | Search the server's log for a phone number. [`redact.ts`](backend/src/privacy/redact.ts) hides them before anything is logged |

## Built with

- **AI models in the service:** Google Gemini 3.5 Flash-Lite and 3.1 Flash-Lite, with Anthropic Claude Haiku 5.5 and OpenAI gpt-oss-120b on Groq as backups.
- **Backend:** Node.js, TypeScript, Fastify, Postgres (`pg`), PGlite, zod, unpdf.
- **Website:** React, Vite, Tailwind CSS, React Router, TanStack Query, Lucide icons.
- **Fonts:** Oxanium, IBM Plex Sans, IBM Plex Mono, Noto Sans Bengali.
- **AI coding assistant:** Claude Code.
- **Data:** the fictional banks, people and documents come from the organisers' Test Runner.
- **Design reference:** the look was inspired by [daoism.systems](https://daoism.systems). No code or pictures were taken from it.
