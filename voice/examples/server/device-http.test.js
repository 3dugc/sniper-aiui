import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpVoiceBackend } from '../../sdk/http-backend.js';

test('device HTTP requests pass their deadlines to the Ink runtime', async () => {
  const requests = [];
  const backend = createHttpVoiceBackend({
    baseURL: 'http://127.0.0.1:8796',
    authorization: 'Bearer test-device',
    fetch: async (url, options) => {
      requests.push({ path: new URL(url).pathname, timeout: options.timeout });
      if (url.endsWith('/start')) return Response.json({ agent: 'running' });
      return Response.json({ revision: 1, status: 'connected', messages: [] });
    },
  });
  const sessionId = '4f1d9cc0-b071-41e3-bf8d-f8ce3a612121';
  await backend.startAgent({ sessionId });
  await backend.getCaptions({ sessionId, after: 0 });
  assert.deepEqual(requests, [
    { path: `/voice/sessions/${sessionId}/start`, timeout: 20_000 },
    { path: `/voice/sessions/${sessionId}/captions`, timeout: 15_000 },
  ]);
});

test('cloud startup errors stay distinct from local backend connection failures', async () => {
  const backend = createHttpVoiceBackend({
    baseURL: 'http://127.0.0.1:8796',
    authorization: 'Bearer test-device',
    fetch: async () => Response.json({ error: 'AGENT_START_FAILED' }, { status: 502 }),
  });
  await assert.rejects(backend.startAgent({ sessionId: '4f1d9cc0-b071-41e3-bf8d-f8ce3a612121' }), {
    code: 'AGENT',
  });
});
