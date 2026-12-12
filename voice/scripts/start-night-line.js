import { nightLineToken } from './night-line-config.js';

const sniper = process.argv[2] === '--sniper';
if (sniper) {
  if (!process.env.NEXT_ROUTER_API_KEY?.trim()) {
    try {
      process.loadEnvFile(new URL('../examples/server/.env.next-router', import.meta.url));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (!process.env.NEXT_ROUTER_API_KEY?.trim()) {
    throw new Error('参赛网关未配置。请在 examples/server/.env.next-router 设置 NEXT_ROUTER_API_KEY。');
  }
  process.env.AGORA_MODEL_PROVIDER = 'next-router';
  process.env.AGORA_AGENT_PROFILE = 'interpreter';
}
process.env.NIGHT_LINE_DEMO = '1';
process.env.PORT = process.env.NIGHT_LINE_PORT || (sniper ? '8800' : '8799');
process.env.HOST = process.env.NIGHT_LINE_HOST || '127.0.0.1';
process.env.BACKEND_API_TOKEN = nightLineToken(process.env.BACKEND_API_TOKEN, sniper ? 'sniper' : undefined);
await import('../examples/server/main.js');
