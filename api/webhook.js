import 'dotenv/config';
import express from 'express';
import { Bot } from 'grammy';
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

// Initialize bot with lazy initialization for serverless
let bot;
let botInfo;

async function getBot() {
  if (!bot) {
    // For serverless, we need to fetch bot info and create the bot instance
    console.log('🔄 Initializing bot for serverless...');
    
    // Fetch bot info first
    const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`);
    if (!response.ok) {
      throw new Error(`Failed to fetch bot info: ${response.statusText}`);
    }
    botInfo = (await response.json()).result;
    console.log(`📱 Bot info fetched: @${botInfo.username}`);
    
    // Create bot with known bot info to avoid additional API calls
    bot = new Bot(TELEGRAM_BOT_TOKEN, { botInfo });
    
    // Set up bot handlers
    setupBotHandlers(bot);
    
    console.log('✅ Bot initialized for serverless environment');
  }
  return bot;
}

function setupBotHandlers(bot) {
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
}

// Create Express app
const app = express();

// Add JSON parsing middleware
app.use(express.json({ limit: '10mb' }));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    bot: botInfo ? `@${botInfo.username}` : 'not initialized'
  });
});

// Custom webhook handler with validation
app.post('/api/webhook', async (req, res) => {
  try {
    // Get initialized bot instance
    const botInstance = await getBot();

    // Log incoming request details
    console.log('📨 Webhook request received:', {
      method: req.method,
      contentType: req.get('Content-Type'),
      hasBody: !!req.body,
      userAgent: req.get('User-Agent'),
      ip: req.ip || req.connection.remoteAddress
    });

    // Validate request has body
    if (!req.body) {
      console.warn('⚠️ Empty request body received');
      return res.status(200).json({ ok: true, message: 'Empty body ignored' });
    }

    const update = req.body;

    // Validate it's a proper Telegram update
    if (!update || typeof update.update_id === 'undefined') {
      console.warn('⚠️ Invalid update format - missing update_id:', update);
      return res.status(200).json({ ok: true, message: 'Invalid update format ignored' });
    }

    console.log('📋 Processing update:', {
      update_id: update.update_id,
      hasMessage: !!update.message,
      hasCallbackQuery: !!update.callback_query,
      type: update.message ? 'message' : update.callback_query ? 'callback_query' : 'other'
    });

    // Filter out non-message/callback_query updates
    if (!update.message && !update.callback_query) {
      console.log('ℹ️ Ignoring non-message update:', { update_id: update.update_id });
      return res.status(200).json({ ok: true, message: 'Update ignored' });
    }

    // Process the update with grammy
    await botInstance.handleUpdate(update);
    
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('❌ Webhook error:', error);
    
    // Send success response to Telegram even on error to prevent retries
    res.status(200).json({ 
      ok: false, 
      error: 'Internal error occurred',
      timestamp: new Date().toISOString()
    });
  }
});

// Handle GET requests to webhook (for testing/validation)
app.get('/api/webhook', (req, res) => {
  res.json({
    message: 'Telegram Bot Webhook Endpoint',
    status: 'active',
    bot: botInfo ? `@${botInfo.username}` : 'not initialized',
    timestamp: new Date().toISOString()
  });
});

// Default route
app.get('/', (req, res) => {
  res.json({
    message: 'Gemini Telegram Bot Webhook',
    endpoints: {
      webhook: '/api/webhook',
      health: '/api/health'
    },
    bot: botInfo ? `@${botInfo.username}` : 'not initialized'
  });
});

// 404 handler
app.use('*', (req, res) => {
  console.log(`🔍 404 - Path not found: ${req.method} ${req.originalUrl}`);
  res.status(404).json({ error: 'Not found' });
});

// For Vercel serverless functions
export default app;

// For local development
if (process.env.NODE_ENV !== 'production') {
  const PORT = process.env.PORT || 3000;
  
  // Initialize bot for local development
  getBot().then(() => {
    app.listen(PORT, () => {
      console.log(`🚀 Express server running on port ${PORT}`);
      console.log(`📡 Webhook URL: http://localhost:${PORT}/api/webhook`);
    });
  }).catch(console.error);
}