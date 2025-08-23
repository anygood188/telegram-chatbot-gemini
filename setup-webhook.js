import 'dotenv/config';
import { Bot } from 'grammy';

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEBHOOK_URL = process.env.WEBHOOK_URL; // Your Vercel domain + /api/webhook

if (!TELEGRAM_BOT_TOKEN) {
  console.error('Missing TELEGRAM_BOT_TOKEN in environment.');
  process.exit(1);
}

if (!WEBHOOK_URL) {
  console.error('Missing WEBHOOK_URL in environment. Set it to your deployed URL (e.g., https://yourapp.vercel.app/api/webhook)');
  process.exit(1);
}

// Validate webhook URL format
if (!WEBHOOK_URL.startsWith('https://')) {
  console.error('❌ Webhook URL must start with https:// - HTTP is not allowed by Telegram');
  console.error(`Current URL: ${WEBHOOK_URL}`);
  process.exit(1);
}

if (!WEBHOOK_URL.includes('.vercel.app/api/webhook')) {
  console.warn('⚠️  Warning: URL format looks unusual. Expected format: https://yourapp.vercel.app/api/webhook');
  console.warn(`Current URL: ${WEBHOOK_URL}`);
}

const bot = new Bot(TELEGRAM_BOT_TOKEN);

async function setupWebhook() {
  try {
    // First, delete any existing webhook
    await bot.api.deleteWebhook({ drop_pending_updates: true });
    console.log('🗑️ Cleared existing webhook');

    // Set the new webhook
    await bot.api.setWebhook({
      url: WEBHOOK_URL,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true
    });

    console.log('✅ Webhook set successfully!');
    console.log(`📍 Webhook URL: ${WEBHOOK_URL}`);

    // Verify webhook info
    const webhookInfo = await bot.api.getWebhookInfo();
    console.log('📊 Webhook info:', {
      url: webhookInfo.url,
      has_custom_certificate: webhookInfo.has_custom_certificate,
      pending_update_count: webhookInfo.pending_update_count,
      last_error_date: webhookInfo.last_error_date,
      last_error_message: webhookInfo.last_error_message
    });

  } catch (error) {
    console.error('❌ Failed to set webhook:', error.message);
    process.exit(1);
  }
}

setupWebhook();