# Gemini Telegram Bot (ai-sdk.dev)

A minimal Telegram bot that streams responses from Google **Gemini** using **[ai-sdk.dev](https://ai-sdk.dev)**.

## Features
- Streaming replies (live-typing effect)
- Commands: `/start`, `/help`, `/reset`
- Simple per-user conversation memory (in-memory)

## Prerequisites
- Node.js 18+
- A Telegram Bot Token (create via **@BotFather**)
- A Google AI Studio API key (for Gemini)

## Setup

```bash
npm install
cp .env.example .env
# then edit .env with your keys
```

## Run

```bash
npm run dev   # auto-restart on change (Node --watch)
# or
npm start
```

## Environment Variables

See `.env.example`:

- `TELEGRAM_BOT_TOKEN` – your Telegram bot token from BotFather
- `GOOGLE_API_KEY` – Google AI Studio API key
- `GEMINI_MODEL` – optional, default `gemini-1.5-flash` (try `gemini-1.5-pro` for higher quality)
- `MAX_CONTEXT_TURNS` – optional, how many user/assistant turns to keep (default 10)

## Deploy (Docker)

```bash
docker build -t gemini-telegram-bot .
docker run --rm -it --env-file .env gemini-telegram-bot
```

## Notes
- Memory is in-memory; it resets when the process restarts.
- For persistence, plug in a database (e.g., Redis) and store `messages` per `chatId`.
