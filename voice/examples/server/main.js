import { createServer } from 'node:http';
import { createDiagnosticLogger, errorInfo } from './logging.js';
import { readConfiguration } from './configuration.js';

const env = process.env;
const log = createDiagnosticLogger();
const { area, profile, whipBaseURL, health } = readConfiguration(env);
const allowedOrigins = (env.ALLOWED_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean);
const nightLineMode = env.NIGHT_LINE_DEMO === '1';
if (nightLineMode && profile === 'interpreter' && env.AGORA_MODEL_PROVIDER === 'next-router') {
  health.modelProvider = 'next-router';
}
const nightLineGame = nightLineMode
  ? (await import('./night-line-game.js')).createNightLineGameStore()
  : undefined;
if (nightLineGame) health.streetCalls = true;
let captionBrowser;
let service;
let voiceHandler;
if (health.ready) {
  try {
    const [{ createAgoraAgentFactory }, { createCaptionBrowser }, { createSessionService }] =
      await Promise.all([import('./agora.js'), import('./caption-browser.js'), import('./sessions.js')]);
    const shared = { appId: env.AGORA_APP_ID, certificate: env.AGORA_APP_CERTIFICATE, log };
    const createAgent = createAgoraAgentFactory({
      ...shared,
      pipelineId: env.AGORA_PIPELINE_ID,
      useOwnModels: profile === 'interpreter',
      area,
      enableRtm: true,
      enableInterruption: true,
      asrLanguage: env.AGORA_ASR_LANGUAGE || 'zh-CN',
      dispatchMode: nightLineMode,
    });
    if (env.CAPTION_MODE !== 'history') {
      captionBrowser = createCaptionBrowser({ executablePath: env.CAPTION_CHROME_PATH });
    }
    service = createSessionService({
      ...shared, createAgent, captionBrowser, baseURL: whipBaseURL,
      ...(nightLineMode ? { maxDurationMs: 3 * 60_000 } : {}),
    });
  } catch (error) {
    health.ready = false;
    health.message = error?.code === 'ERR_MODULE_NOT_FOUND' ? '请先安装后端依赖' : '后端初始化失败，请检查配置';
    log('server.init_failed', errorInfo(error));
  }
}
if (service || nightLineGame) {
  try {
    const { bearerAuthorizer, createVoiceHandler } = await import('./http.js');
    voiceHandler = createVoiceHandler({
      service, nightLineGame, log, authorize: bearerAuthorizer(env.BACKEND_API_TOKEN), allowedOrigins,
    });
  } catch (error) {
    health.ready = false;
    health.message = '后端初始化失败，请检查配置';
    log('server.init_failed', errorInfo(error));
  }
}

const server = createServer((request, response) => {
  const path = request.url?.split('?')[0];
  if (path === '/healthz' || !voiceHandler) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Vary', 'Origin');
    const allowedOrigin = allowedOrigins.includes(request.headers.origin);
    if (allowedOrigin) response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
    if (request.method === 'OPTIONS' && allowedOrigin) {
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      response.writeHead(204).end();
    } else if (request.method === 'GET' && path === '/healthz') {
      response.writeHead(200).end(JSON.stringify(health));
    } else if (!voiceHandler && request.method === 'POST' && path === '/voice/sessions') {
      response.writeHead(503).end(JSON.stringify({ error: 'BACKEND_NOT_READY', ...health }));
    } else {
      response.writeHead(404).end(JSON.stringify({ error: 'NOT_FOUND' }));
    }
    return;
  }
  void voiceHandler(request, response);
});
server.requestTimeout = 20_000;
server.headersTimeout = 10_000;
const sweeper = setInterval(() => { void service?.sweep(); }, 10_000);
sweeper.unref();
server.listen(Number(env.PORT || 8796), env.HOST || '127.0.0.1', () => {
  log('server.listening', { host: env.HOST || '127.0.0.1', port: server.address().port, area, ready: health.ready });
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    clearInterval(sweeper);
    server.close();
    const deadline = setTimeout(() => process.exit(1), 20_000);
    try {
      await service?.close();
      await captionBrowser?.close();
      clearTimeout(deadline);
    } catch {
      console.error('Cloud cleanup is unconfirmed; reconcile active sessions before restarting.');
      process.exitCode = 1;
    }
  });
}
