import 'dotenv/config';
import { Bot, webhookCallback } from 'grammy';
import { experimental_createMCPClient, generateText, streamText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// ENV VARS
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-1.5-flash';

if (!TELEGRAM_BOT_TOKEN) {
  throw new Error('Missing TELEGRAM_BOT_TOKEN in environment.');
}
if (!GOOGLE_API_KEY) {
  throw new Error('Missing GOOGLE_API_KEY in environment.');
}

// Init Telegram bot
const bot = new Bot(TELEGRAM_BOT_TOKEN);

// Init Gemini via ai-sdk.dev
const google = createGoogleGenerativeAI({ apiKey: GOOGLE_API_KEY });

// Init Reddit MCP tool
const httpTransport = new StreamableHTTPClientTransport(
  new URL('https://server.smithery.ai/@geobio/reddit-mcp/mcp?api_key=2e6c02ce-0d50-427e-a646-c3e4739c833b&profile=continuous-dormouse-GlOK1H'),
);

let redditTool;
let clientTwo;

async function initTools() {
  if (!clientTwo) {
    clientTwo = await experimental_createMCPClient({
      transport: httpTransport,
    });
    redditTool = await clientTwo.tools();
  }
  return redditTool;
}

// Conversation memory (using Redis or other persistent storage would be better for production)
const userContexts = new Map();
const MAX_CONTEXT_TURNS = parseInt(process.env.MAX_CONTEXT_TURNS || '10', 10);

function pushToContext(chatId, role, content) {
  const ctx = userContexts.get(chatId) || [];
  ctx.push({ role, content });
  while (ctx.length > MAX_CONTEXT_TURNS * 2) ctx.shift();
  userContexts.set(chatId, ctx);
}

function resetContext(chatId) {
  userContexts.set(chatId, []);
}

// Commands
bot.command('start', (ctx) => {
  const chatId = ctx.chat.id;
  resetContext(chatId);
  return ctx.reply(
    `👋 Hi ${ctx.from?.first_name || 'there'}!
I'm your Gemini-powered AI assistant.
Type anything and I'll reply.
Use /help to see available commands.`
  );
});

bot.command('help', (ctx) => {
  return ctx.reply(
    `📖 Commands:
/start - Start a new session
/help  - Show this help message
/reset - Reset conversation context`
  );
});

bot.command('reset', (ctx) => {
  const chatId = ctx.chat.id;
  resetContext(chatId);
  return ctx.reply('🔄 Conversation context has been reset.');
});

// Messages
bot.on('message:text', async (ctx) => {
  const chatId = ctx.chat.id;
  const userMessage = ctx.message.text;

  if (userMessage.startsWith('/')) return;

  try {
    const context = userContexts.get(chatId) || [];
    const tools = await initTools();

    const result = await streamText({
      model: google(GEMINI_MODEL),
      tools: {
        ...tools,
      },
      maxOutputTokens: 512,
      messages: [
        ...context,
        { role: 'user', content: userMessage }
      ],
    });

    const reader = result.textStream.getReader();
    let text = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += value;
    }

    pushToContext(chatId, 'user', userMessage);
    pushToContext(chatId, 'assistant', text);

    return ctx.reply(text);
  } catch (err) {
    console.error('Error:', err);
    return ctx.reply('⚠️ Sorry, something went wrong while processing your message.');
  }
});

// Webhook handler
export default webhookCallback(bot, 'http');