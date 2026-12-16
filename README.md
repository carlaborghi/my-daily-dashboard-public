# My Daily Dashboard

**One page that answers "what needs my attention today?"** It brings together several calendars and inboxes, sorts new email by urgency and explains every decision it makes.

![Today view: next event, daily summary and agenda](docs/images/today-desktop.png)

> All screenshots use fictional demo data. The interface is in Spanish (Argentina).

## The problem

Work and personal life are spread across Google Calendar, Gmail, iCloud Calendar and iCloud Mail. Conflicts between calendars are easy to miss, and due dates get buried among newsletters.

## What it does

- **Today:** next event, agenda, overlapping events and new email grouped as *urgent*, *important* or *read later*.
- **Week:** workload per day, emails waiting for a reply and payment due dates found in email. It goes up to 12 weeks back and 12 weeks ahead.
- **Morning summary:** an optional Telegram message with only what is new.
- **News:** updates from the Anthropic blog, the Claude API release notes and the Claude Code changelog.
- **Multiple users:** user and admin roles. Users see only their own data. Admins can also see each user's connected accounts, email rules and a preview of their daily message.

<p>
  <img src="docs/images/week-desktop.png" alt="Week view with workload per day" width="70%">
  <img src="docs/images/today-mobile-dark.png" alt="Today view on mobile, in dark mode" width="26%">
</p>

## Product decisions

| Decision | Why | Trade-off |
|---|---|---|
| Fixed rules before AI | Predictable, free to run and easy to test | Less nuance than a language model |
| Every email shows why it was classified that way | Users can understand a result and correct it with their own rules | More text on screen |
| Read-only access to Google and iCloud | The app cannot change or send anything from those accounts | Replies happen in the original app |
| Free tiers only | Running costs stay at zero | One scheduled job per day and a limit of 12 serverless functions |
| Summaries are deleted after 14 days | Keeps as little personal data as possible | No long-term history |

## How it was built

I built this product with [Claude Code](https://claude.com/claude-code), in small increments that each went through a pull request. This repository is a clean public copy, without the private project's history. It includes the setup that guides the agent:

- [`CLAUDE.md`](CLAUDE.md): scope, limits, code patterns and dated product decisions.
- [`.claude/hooks`](.claude/hooks): blocks commits to `main` and runs the tests before every commit.
- [`.claude/agents`](.claude/agents): a security reviewer and a production checker, both read-only.
- [`.claude/skills`](.claude/skills): step-by-step guides for recurring tasks, such as database migrations.

The app itself does not use AI yet. See the [roadmap](#roadmap).

## Try the demo

You need Node.js 22 or later. The demo needs no accounts and no database.

```bash
npm install
DEMO=1 APP_PASSWORD=demo SESSION_SECRET=$(openssl rand -hex 32) npm run dev
```

Open http://localhost:3000 and sign in with any email and the password `demo`.

To connect real accounts, follow the [setup guide](docs/SETUP.es.md) (in Spanish).

## Architecture

| Layer | Technology |
|---|---|
| Front end | HTML, CSS and JavaScript modules, with no framework or build step |
| Back end | Vercel Functions and a daily scheduled job, on Node.js 22 |
| Database | Supabase (Postgres), accessed only from the server |
| Integrations | Google Calendar, Gmail, iCloud (CalDAV and IMAP), Telegram |
| Quality | 129 automated tests, run by GitHub Actions on every pull request |

If one source fails, the others still load.

## Security and privacy

- Google tokens and iCloud app passwords are encrypted with AES-256-GCM.
- User passwords are stored as salted scrypt hashes.
- Repeated failed sign-ins are blocked by account and by IP address.
- Row Level Security is enabled on the database, with no public policies.
- A strict Content Security Policy blocks inline scripts and external resources.

## Roadmap

- Two-way Telegram: alerts during the day and replies to the agent.
- Claude to prioritize, summarize and suggest replies.

## License

Released under the [MIT License](LICENSE).

## Author

**Carla Borghi**, Product Owner · [GitHub](https://github.com/carlaborghi)
