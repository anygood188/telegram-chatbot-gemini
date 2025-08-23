import 'dotenv/config';
import express from 'express';
import { Bot, webhookCallback } from 'grammy';
import { streamText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-1.5-flash';

if (!TELEGRAM_BOT_TOKEN) {
  console.error('Missing TELEGRAM_BOT_TOKEN in environment.');
  process.exit(1);
}
if (!GOOGLE_API_KEY) {
  console.error('Missing GOOGLE_API_KEY in environment.');
  process.exit(1);
}

// Init Telegram bot
const bot = new Bot(TELEGRAM_BOT_TOKEN);
console.log('📱 Telegram bot initialized for webhook');

// Init Gemini via ai-sdk.dev
const google = createGoogleGenerativeAI({ apiKey: GOOGLE_API_KEY });
console.log(`🤖 Gemini initialized with model: ${GEMINI_MODEL}`);

// In-memory storage for user contexts
const userContexts = new Map();
const MAX_CONTEXT_TURNS = parseInt(process.env.MAX_CONTEXT_TURNS || '10', 10);

function pushToContext(chatId, role, content) {
  const ctx = userContexts.get(chatId) || [];
  ctx.push({ role, content });
  // Trim oldest messages to cap memory
  while (ctx.length > MAX_CONTEXT_TURNS * 2) ctx.shift();
  userContexts.set(chatId, ctx);
  console.log(`💾 Chat ${chatId}: Added ${role} message (context size: ${ctx.length})`);
}

function resetContext(chatId) {
  userContexts.set(chatId, []);
}

// Commands
bot.command('start', (ctx) => {
  const chatId = ctx.chat.id;
  console.log(`🎬 Start command from chat ${chatId} (user: ${ctx.from?.username || 'unknown'})`);
  resetContext(chatId);
  ctx.reply(
    `👋 Hi ${ctx.from?.first_name || 'there'}!
I'm your Gemini-powered AI assistant.
Type anything and I'll reply.
Use /help to see available commands.`
  );
});

bot.command('help', (ctx) => {
  ctx.reply(
    `📖 Commands:
/start - Start a new session
/help  - Show this help message
/reset - Reset conversation context`
  );
});

bot.command('reset', (ctx) => {
  const chatId = ctx.chat.id;
  resetContext(chatId);
  ctx.reply('🔄 Conversation context has been reset.');
});

// Messages
bot.on('message:text', async (ctx) => {
  const chatId = ctx.chat.id;
  const userMessage = ctx.message.text;
  console.log(`📥 Received message from chat ${chatId}: ${userMessage.substring(0, 50)}${userMessage.length > 50 ? '...' : ''}`);

  // Ignore commands (handled by command handlers)
  if (userMessage.startsWith('/')) return;

  try {
    const context = userContexts.get(chatId) || [];

    console.log(`🎯 Requesting Gemini response for chat ${chatId}`);
    
    // Stream response
    const result = streamText({
      model: google(GEMINI_MODEL),
      maxOutputTokens: 512,
      messages: [
        { role: 'system', content: 'You are a helpful, concise assistant inside a Telegram bot. Keep answers compact unless asked.' },
        ...context,
        { role: 'user', content: userMessage }
      ],
    });

    const reader = result.textStream.getReader();
    let text = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      text += value;
    }

    // Save to context
    pushToContext(chatId, 'user', userMessage);
    pushToContext(chatId, 'assistant', text);

    // Reply with final text
    await ctx.reply(text);
    console.log(`📤 Sent response to chat ${chatId}`);

  } catch (err) {
    console.error('❌ Gemini streaming error:', err);
    console.error('Error details:', {
      chatId,
      messageLength: userMessage.length,
      errorName: err.name,
      errorMessage: err.message
    });
    await ctx.reply('⚠️ Sorry, something went wrong while processing your request.');
  }
});

// Error handling
bot.catch((err) => {
  console.error('Bot error occurred:', err);
});

// Create Express app
const app = express();

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Webhook endpoint using grammy's callback
app.use('/api/webhook', webhookCallback(bot, 'express'));

// Default route
app.get('/', (req, res) => {
  res.json({
    message: 'Gemini Telegram Bot Webhook',
    endpoints: {
      webhook: '/api/webhook',
      health: '/api/health'
    }
  });
});

// For Vercel serverless functions
export default app;

// For local development
if (process.env.NODE_ENV !== 'production') {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`🚀 Express server running on port ${PORT}`);
    console.log(`📡 Webhook URL: http://localhost:${PORT}/api/webhook`);
  });
}