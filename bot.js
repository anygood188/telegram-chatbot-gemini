import 'dotenv/config';
import { Bot } from 'grammy';
import { experimental_createMCPClient, generateText,streamText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";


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
console.log('📱 Telegram bot initialized');

// Init Gemini via ai-sdk.dev
const google = createGoogleGenerativeAI({ apiKey: GOOGLE_API_KEY });
console.log(`🤖 Gemini initialized with model: ${GEMINI_MODEL}`);



const userContexts = new Map();
const MAX_CONTEXT_TURNS = parseInt(process.env.MAX_CONTEXT_TURNS || '10', 10); // number of role:content pairs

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
  const chatId = ctx.chat.id;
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

    // Placeholder
    // const sentMessage = await ctx.reply('💭 Thinking...');

    console.log(`🎯 Requesting Gemini response for chat ${chatId}`);
    // Stream response

    
const result = streamText({
  model: google(GEMINI_MODEL),
        tools: {
        // google_search: google.tools.googleSearch({})
      },
  maxOutputTokens: 512,
   messages: [
        { role: 'system', content: 'You are a helpful, concise assistant inside a Telegram bot. Keep answers compact unless asked.' },
        ...context,
        { role: 'user', content: userMessage }
      ],
});

const reader = result.textStream.getReader();
let text = ''
while (true) {
  const { done, value } = await reader.read();
  if (done) {
    break;
  }
  text += value;
}



    // const { text } = await generateText({
    //   model: google(GEMINI_MODEL),
    //   tools: {
    //     ...toolSetOne,
    //     // google_search: google.tools.googleSearch({})
    //   },
    //   messages: [
    //     // { role: 'system', content: 'You are a helpful, concise assistant inside a Telegram bot. Keep answers compact unless asked.' },
    //     ...context,
    //     { role: 'user', content: userMessage }
    //   ],
    // });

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
    await ctx.reply('⚠️ Sorry, something went wrong while streaming Gemini.');
  }
});

// Graceful shutdown
const shutdown = () => {
  console.log('Shutting down...');
  bot.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Start the bot
bot.start();
console.log('🤖 Telegram bot with Gemini is running...');
