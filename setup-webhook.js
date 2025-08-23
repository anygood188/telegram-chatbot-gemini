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

const bot = new Bot(TELEGRAM_BOT_TOKEN);

async function setupWebhook() {
  try {
    console.log('🔧 Setting up webhook...');
    
    // First, delete any existing webhook
    await bot.api.deleteWebhook({ drop_pending_updates: true });
    console.log('🗑️ Cleared existing webhook');

    // Wait a moment for the deletion to process
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Set the new webhook with specific update types
    await bot.api.setWebhook({
      url: WEBHOOK_URL,
      allowed_updates: ['message', 'callback_query'], // Only listen to messages and callback queries
      drop_pending_updates: true, // Clear any pending updates
      max_connections: 40, // Limit concurrent connections
      secret_token: process.env.WEBHOOK_SECRET || undefined // Optional: add webhook secret for security
    });

    console.log('✅ Webhook set successfully!');
    console.log(`📍 Webhook URL: ${WEBHOOK_URL}`);

    // Wait a moment before checking
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Verify webhook info
    const webhookInfo = await bot.api.getWebhookInfo();
    console.log('📊 Webhook info:');
    console.log(`   URL: ${webhookInfo.url}`);
    console.log(`   Custom certificate: ${webhookInfo.has_custom_certificate}`);
    console.log(`   Pending updates: ${webhookInfo.pending_update_count}`);
    console.log(`   Max connections: ${webhookInfo.max_connections}`);
    console.log(`   Allowed updates: ${webhookInfo.allowed_updates?.join(', ') || 'all'}`);
    
    if (webhookInfo.last_error_date) {
      console.log(`   Last error: ${new Date(webhookInfo.last_error_date * 1000).toISOString()}`);
      console.log(`   Last error message: ${webhookInfo.last_error_message}`);
    }

    // Test the webhook endpoint
    console.log('\n🧪 Testing webhook endpoint...');
    try {
      const response = await fetch(WEBHOOK_URL, {
        method: 'GET',
        headers: { 'User-Agent': 'Webhook-Setup-Test' }
      });
      
      if (response.ok) {
        console.log('✅ Webhook endpoint is accessible');
      } else {
        console.log(`⚠️ Webhook endpoint returned status: ${response.status}`);
      }
    } catch (fetchError) {
      console.log(`⚠️ Could not test webhook endpoint: ${fetchError.message}`);
    }

    console.log('\n🎉 Setup complete! Your bot should now receive updates via webhook.');
    
  } catch (error) {
    console.error('❌ Failed to set webhook:', error.message);
    
    // Additional error details for debugging
    if (error.error_code) {
      console.error(`   Error code: ${error.error_code}`);
    }
    if (error.description) {
      console.error(`   Description: ${error.description}`);
    }
    
    process.exit(1);
  }
}

setupWebhook();