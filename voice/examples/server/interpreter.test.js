import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgoraAgentFactory } from './agora.js';
import { readConfiguration } from './configuration.js';
import { interpreterGreeting, interpreterInstructions } from './interpreter.js';

const demoEnv = {
  AGORA_APP_ID: 'a'.repeat(32),
  AGORA_APP_CERTIFICATE: 'b'.repeat(32),
  AGORA_WHIP_BASE_URL: 'https://voice.example.test',
  BACKEND_API_TOKEN: 'local-test-token-000000000000',
};

test('preflight lists only setting names and accepts either model profile', () => {
  const withoutKeys = readConfiguration(demoEnv).health;
  assert.deepEqual(withoutKeys.missing, ['MINIMAX_API_KEY']);
  assert.equal(withoutKeys.ready, false);
  assert.equal(JSON.stringify(withoutKeys).includes(demoEnv.AGORA_APP_CERTIFICATE), false);
  assert.equal(readConfiguration({ ...demoEnv, MINIMAX_API_KEY: 'test-minimax' }).health.ready, true);
  assert.equal(readConfiguration({ ...demoEnv, AGORA_PIPELINE_ID: 'test-pipeline' }).health.ready, true);
  assert.equal(readConfiguration({ ...demoEnv, AGORA_MODEL_PROVIDER: 'next-router', NEXT_ROUTER_API_KEY: 'test-router' }).health.ready, true);
  assert.deepEqual(readConfiguration({ ...demoEnv, AGORA_MODEL_PROVIDER: 'next-router' }).health.missing, ['NEXT_ROUTER_API_KEY']);
  assert.deepEqual(readConfiguration({ ...demoEnv, AGORA_APP_ID: 'invalid' }).health.invalid, ['AGORA_APP_ID']);
});

test('the sniper dialogue uses the designated speech provider and the current briefing', async (t) => {
  let sent;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent = JSON.parse(options.body);
    return Response.json({ agent_id: 'test-agent' });
  });
  const factory = createAgoraAgentFactory({
    appId: demoEnv.AGORA_APP_ID, certificate: demoEnv.AGORA_APP_CERTIFICATE, area: 'CN',
    useOwnModels: true, dispatchMode: true,
    modelEnv: { AGORA_MODEL_PROVIDER: 'next-router', NEXT_ROUTER_API_KEY: 'test-router' },
  });
  await factory({ sessionId: 'test', channel: 'test-channel', uid: 'player', botUid: 'dispatcher',
    maxDurationSeconds: 60, dispatchBriefing: '前往能源站查阅调度底稿。' }).start();
  assert.equal(sent.properties.tts.vendor, 'generic_http');
  assert.equal(sent.properties.tts.params.response_format, 'pcm');
  assert.equal(sent.properties.tts.params.sample_rate, 24000);
  assert.match(sent.properties.llm.system_messages[0].content, /前往能源站查阅调度底稿。/);
});

for (const profile of ['interpreter', 'pipeline']) {
  test(`the ${profile} profile sends an interruptible interpreter with RTM captions`, async (t) => {
    const calls = [];
    const originalOrigin = process.env.AGORA_AGENTS_API_BASE_URL;
    process.env.AGORA_AGENTS_API_BASE_URL = 'https://convoai.example.test';
    t.after(() => {
      if (originalOrigin === undefined) delete process.env.AGORA_AGENTS_API_BASE_URL;
      else process.env.AGORA_AGENTS_API_BASE_URL = originalOrigin;
    });
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      calls.push({ path: new URL(url).pathname, body: options.body ? JSON.parse(options.body) : null });
      return Response.json({ agent_id: 'test-agent' });
    });
    const factory = createAgoraAgentFactory({
      appId: demoEnv.AGORA_APP_ID, certificate: demoEnv.AGORA_APP_CERTIFICATE,
      useOwnModels: profile === 'interpreter', pipelineId: 'test-pipeline',
      modelEnv: { MINIMAX_API_KEY: 'test-shared-key' }, area: 'CN',
      asrLanguage: 'zh-CN', enableRtm: true, enableInterruption: true,
    });
    const agent = factory({ sessionId: 'test', channel: 'test-channel', uid: 'person', botUid: 'bot', maxDurationSeconds: 60 });
    assert.equal(calls.length, 0);
    await agent.start();
    assert.match(calls[0].path, /\/join$/);
    const { properties, pipeline_id: pipelineId } = calls[0].body;
    assert.equal(properties.llm.system_messages[0].content, interpreterInstructions);
    assert.equal(properties.llm.greeting_message, interpreterGreeting);
    assert.deepEqual(properties.interruption, { enable: true });
    assert.equal(properties.advanced_features.enable_rtm, true);
    assert.equal(properties.parameters.data_channel, 'rtm');
    assert.deepEqual(properties.remote_rtc_uids, ['person']);
    assert.equal(properties.asr.language, 'zh-CN');
    if (profile === 'pipeline') {
      assert.equal(pipelineId, 'test-pipeline');
      assert.equal(properties.tts, undefined);
      assert.equal(properties.llm.api_key, undefined);
    } else {
      assert.equal(pipelineId, undefined);
      assert.equal(properties.llm.api_key, 'test-shared-key');
      assert.equal(properties.tts.params.key, 'test-shared-key');
    }
    await agent.stop();
    await agent.stop();
    assert.equal(calls.length, 2);
    assert.match(calls[1].path, /\/leave$/);
  });
}

test('station voice, private notes and the fallback stay on the station call only', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(JSON.parse(options.body).properties);
    return Response.json({ agent_id: 'test-agent' });
  });
  const factory = createAgoraAgentFactory({
    appId: demoEnv.AGORA_APP_ID, certificate: demoEnv.AGORA_APP_CERTIFICATE, area: 'CN',
    useOwnModels: true, dispatchMode: true,
    modelEnv: { AGORA_MODEL_PROVIDER: 'next-router', NEXT_ROUTER_API_KEY: 'test-router' },
  });
  const common = { channel: 'test-channel', uid: 'player', botUid: 'dispatcher', maxDurationSeconds: 60 };
  await factory({ ...common, sessionId: 'station', dispatchBriefing: '挂断后，你有45秒。', stationRecord: '上次记录负25分。' }).start();
  await factory({ ...common, sessionId: 'legacy', dispatchBriefing: '两盏灯' }).start();
  const [station, legacy] = calls;
  assert.equal(station.tts.params.voice, 'Vincent');
  assert.equal(station.tts.params.response_format, 'pcm');
  assert.equal(station.llm.greeting_message, undefined);
  assert.match(station.llm.failure_message, /杂音/);
  const instruction = station.llm.system_messages[0].content;
  assert.match(instruction, /暗房/);
  assert.match(instruction, /这是不是游戏.*只答“我是夜线。钟楼下的暗房里，只有我接电话。”/);
  assert.match(instruction, /上次记录负25分。.*挂断后，你有45秒。/s);
  assert.match(instruction, /纸鹤.*萤火虫.*维修单/s);
  assert.equal(legacy.tts.params.voice, 'Cherry');
  assert.doesNotMatch(legacy.llm.system_messages[0].content, /暗房|负25分/);
});
