import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createVoiceHandler } from './http.js';
import { createNightLineGameStore } from './night-line-game.js';
import { createSessionService } from './sessions.js';

async function post(handler, url, body) {
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const request = Object.assign(Readable.from(data ? [data] : []), {
    method: 'POST', url, complete: true,
    headers: data ? { 'content-type': 'application/json', 'content-length': data.length } : {},
  });
  const response = Object.assign(new EventEmitter(), {
    setHeader() {},
    writeHead(status) { this.statusCode = status; return this; },
    end(text) {
      this.value = JSON.parse(text);
      this.writableEnded = true;
      this.emit('finish');
    },
  });
  await handler(request, response);
  return { status: response.statusCode, body: response.value };
}

test('a Night Line call only sends its approved briefing before the player confirms it', async () => {
  const spoken = [];
  let stopped = 0;
  const service = createSessionService({
    appId: 'a'.repeat(32),
    certificate: 'b'.repeat(32),
    baseURL: 'https://voice.example.test',
    createAgent: () => ({
      async start() {},
      async speak(text) { spoken.push(text); },
      async stop() { stopped++; },
    }),
  });
  const handler = createVoiceHandler({
    nightLineGame: createNightLineGameStore(),
    service,
    authorize: () => 'player',
  });
  const incoming = await post(handler, '/night-line/games');
  assert.equal(incoming.status, 201);
  assert.equal(incoming.body.phase, 'ringing');
  assert.equal(incoming.body.briefing, null);
  const gameURL = '/night-line/games/' + incoming.body.id;
  const callId = incoming.body.call.id;
  const dispatch = { captionMode: 'relay', gameId: incoming.body.id, callId };
  assert.ok((await post(handler, '/voice/sessions', dispatch)).status >= 400);
  const answered = await post(handler, gameURL + '/action', { type: 'answer', callId });
  assert.equal(answered.body.phase, 'connected');
  assert.equal(answered.body.challenge, null);
  const reserved = await post(handler, '/voice/sessions', dispatch);
  assert.equal(reserved.status, 201);
  const voiceId = reserved.body.id;
  const voiceURL = '/voice/sessions/' + voiceId;
  assert.equal((await post(handler, voiceURL + '/start')).status, 200);
  assert.equal((await post(handler, gameURL + '/brief', { callId, voiceId, text: 'arbitrary' })).status, 400);
  assert.deepEqual((await post(handler, gameURL + '/brief', { callId, voiceId })).body, { queued: true });
  assert.deepEqual(spoken, [answered.body.briefing.text]);
  assert.equal((await post(handler, gameURL + '/action', { type: 'confirm', callId })).body.phase, 'playing');
  assert.ok((await post(handler, gameURL + '/brief', { callId, voiceId })).status >= 400);
  assert.deepEqual((await post(handler, voiceURL + '/stop')).body, { stopped: true });
  assert.equal(stopped, 1);
});

test('the sniper campaign requires two live briefings and only reveals intel after its shot', async () => {
  const started = [];
  const stopped = [];
  const spoken = [];
  const context = [];
  let failPlayback = true;
  const service = createSessionService({
    appId: 'a'.repeat(32),
    certificate: 'b'.repeat(32),
    baseURL: 'https://voice.example.test',
    createAgent: ({ sessionId, dispatchBriefing }) => ({
      async start() { started.push(sessionId); context.push(dispatchBriefing); },
      async speak(text) {
        if (failPlayback) { failPlayback = false; throw new Error('playback unavailable'); }
        spoken.push({ sessionId, text });
      },
      async stop() { stopped.push(sessionId); },
    }),
  });
  const handler = createVoiceHandler({ service, nightLineGame: createNightLineGameStore(), authorize: () => 'player' });
  const send = (url, body) => post(handler, url, body);
  const opened = await send('/night-line/games', { campaign: 'sniper' });
  assert.equal(opened.status, 201);
  const first = opened.body;
  assert.equal(first.campaign, 'sniper');
  assert.equal(first.phase, 'ringing');
  assert.equal(first.briefing, null);
  assert.equal(first.intel, null);
  const gameURL = `/night-line/games/${first.id}`;
  const act = (type, fields) => send(gameURL + '/action', { type, ...fields });
  const ringAction = (type, mission) => act(type, { callId: mission.call.id });
  const missionAction = (type, mission, fields) => act(type, {
    missionId: mission.missionId, missionNumber: mission.missionNumber, ...fields,
  });
  const shot = (mission, optionId) => missionAction('fire', mission, { optionId, step: 1 });
  const voiceFor = async (mission) => {
    const { body } = await send('/voice/sessions', { gameId: first.id, callId: mission.call.id });
    assert.equal((await send(`/voice/sessions/${body.id}/start`)).status, 200);
    return body.id;
  };
  const brief = (mission, voiceId) => send(gameURL + '/brief', { callId: mission.call.id, voiceId });

  assert.equal((await shot(first, 'left')).status, 409);
  assert.equal((await ringAction('answer', first)).body.briefing.target, '乌鸦');
  const firstVoice = await voiceFor(first);
  assert.equal((await brief(first, firstVoice)).status, 502);
  assert.deepEqual((await ringAction('confirm', first)).body, { error: 'BRIEF_NOT_QUEUED' });
  assert.equal((await brief(first, firstVoice)).body.queued, true);
  const scope = (await ringAction('confirm', first)).body;
  assert.equal(scope.phase, 'playing');
  assert.equal(scope.intel, null);
  assert.equal((await send(`/voice/sessions/${firstVoice}/stop`)).body.stopped, true);
  assert.equal((await missionAction('next', first)).status, 409);
  assert.equal((await shot(first, 'center')).body.intel, null);
  const recovered = (await shot(first, 'left')).body;
  assert.equal(recovered.phase, 'report');
  assert.equal(recovered.intel.code, '雾灯');

  const second = (await missionAction('next', first)).body;
  assert.equal(second.phase, 'ringing');
  assert.notEqual(second.call.id, first.call.id);
  assert.equal(second.intel, null);
  assert.equal(second.briefing, null);
  assert.equal((await ringAction('answer', first)).status, 409);
  const secondBrief = (await ringAction('answer', second)).body.briefing;
  assert.equal(secondBrief.target, '灰影');
  assert.match(secondBrief.text, /雾灯/);
  assert.equal((await brief(second, firstVoice)).status, 410);
  const secondVoice = await voiceFor(second);
  assert.equal((await brief(second, secondVoice)).body.queued, true);
  assert.equal((await ringAction('confirm', second)).body.phase, 'playing');
  assert.equal((await send(`/voice/sessions/${secondVoice}/stop`)).body.stopped, true);
  assert.equal((await shot(first, 'left')).status, 409);
  const secondReport = (await shot(second, 'right')).body;
  assert.equal(secondReport.intel.code, '灯塔');
  assert.equal(secondReport.briefing.text, secondBrief.text);
  assert.equal((await missionAction('next', second)).body.phase, 'finished');
  assert.equal((await missionAction('restart', second)).body.missionNumber, 1);
  assert.equal((await shot(first, 'left')).status, 409);
  assert.equal((await missionAction('next', second)).status, 409);
  assert.deepEqual(started, [firstVoice, secondVoice]);
  assert.deepEqual(stopped, started);
  assert.deepEqual(spoken.map(({ sessionId }) => sessionId), started);
  assert.match(spoken[0].text, /乌鸦/);
  assert.equal(spoken[1].text, secondBrief.text);
  assert.deepEqual(context, spoken.map(({ text }) => text));
});

test('street calls review each outcome, brief the actual next deal, and require a new live briefing', async () => {
  const conversations = [];
  const service = createSessionService({
    appId: 'a'.repeat(32), certificate: 'b'.repeat(32),
    baseURL: 'https://voice.example.test', maxSessions: 2,
    createAgent: ({ dispatchBriefing, stationRecord }) => ({
      async start() { conversations.push({ prompt: dispatchBriefing, stationRecord }); },
      async speak(text) { conversations.at(-1).spoken = text; },
      async stop() { conversations.at(-1).ended = true; },
    }),
  });
  const handler = createVoiceHandler({ service, nightLineGame: createNightLineGameStore(), authorize: () => 'player' });
  const rounds = [
    {
      order: ['courier'], text: /雨后站台.*电话线.*30秒.*送信员.*护目镜.*三角章/, record: /首次接线/,
      result: { outcome: 'success', done: 1, total: 1, score: 325, misses: 0 },
    },
    {
      order: ['conductor', 'clockmaker'], text: /认对了.*45秒.*2张.*值班员.*大檐帽/, record: /全部完成.*325分/,
      result: { outcome: 'wrong', done: 1, total: 2, score: 75, misses: 1 },
    },
    {
      order: ['bookseller', 'violinist', 'painter'], text: /认错人.*60秒.*3张.*旧书商.*披肩/, record: /完成1张.*75分/,
      result: { outcome: 'misses', done: 0, total: 3, score: -75, misses: 3 },
    },
    {
      order: ['composer'], text: /三次落空.*30秒.*作曲家.*耳罩/, record: /三次落空.*负75分/,
      result: { outcome: 'timeout', done: 0, total: 1, score: 0, misses: 0 },
    },
    { order: ['raincoat', 'stationer'], text: /时间用完了.*45秒.*雨披客.*兜帽/, record: /时间用完了.*0分/ },
  ];
  const opened = await post(handler, '/night-line/games', { campaign: 'street', order: rounds[0].order });
  assert.equal(opened.status, 201);
  let state = opened.body;
  const gameId = state.id;
  const gameURL = '/night-line/games/' + gameId;
  const act = (type, fields) => post(handler, gameURL + '/action', { type, ...fields });
  for (const [i, round] of rounds.entries()) {
    assert.equal(state.phase, 'ringing');
    assert.equal(state.campaign, 'street');
    assert.equal(state.missionNumber, i + 1);
    assert.equal(state.missionCount, null);
    assert.equal(state.briefing, null);
    const callId = state.call.id;
    const { missionId, missionNumber } = state;
    const { briefing } = (await act('answer', { callId })).body;
    assert.match(briefing.text, round.text);
    assert.doesNotMatch(briefing.text, /游戏|玩家|开局|关卡|得分|\d分|声网|欢迎/);
    assert.match(briefing.text, /挂断后.*秒.*收到/);
    assert.doesNotMatch(JSON.stringify(briefing), /修钟师|琴手|画家|记录员/);
    assert.equal((await act('confirm', { callId })).body.error, 'BRIEF_NOT_QUEUED');
    const { id: voiceId } = (await post(handler, '/voice/sessions', { gameId, callId })).body;
    const voiceURL = '/voice/sessions/' + voiceId;
    assert.equal((await post(handler, voiceURL + '/start')).status, 200);
    assert.equal((await post(handler, gameURL + '/brief', { callId, voiceId })).body.queued, true);
    const playing = (await act('confirm', { callId })).body;
    assert.equal(playing.phase, 'playing');
    assert.equal(playing.challenge, null);
    assert.equal(playing.call, null);
    assert.equal((await post(handler, voiceURL + '/stop')).body.stopped, true);
    const { stationRecord, ...call } = conversations[i];
    assert.match(stationRecord, round.record);
    assert.deepEqual(call, { prompt: briefing.text, spoken: briefing.text, ended: true });
    if (!round.result) break;
    const next = { missionId, missionNumber, order: rounds[i + 1].order, result: round.result };
    const callback = await act('next', next);
    assert.equal(callback.status, 200);
    assert.notEqual(callback.body.call.id, callId);
    assert.equal((await act('next', next)).status, 409);
    assert.equal((await act('confirm', { callId })).status, 409);
    state = (await post(handler, gameURL + '/state')).body;
    assert.deepEqual(state, callback.body);
  }
});

test('street recovery retains a reviewed deal through missed calls and rejects invalid input without advancing', async () => {
  let now = 0;
  const store = createNightLineGameStore({ now: () => now });
  const handler = createVoiceHandler({ nightLineGame: store, authorize: () => 'player' });
  const create = (data) => post(handler, '/night-line/games', { campaign: 'street', ...data });
  const order = ['full-cap'];
  const previous = { outcome: 'timeout', total: 2, done: 0, misses: 1, score: -25 };
  for (const invalid of [[], null, ['courier', 'courier'], ['courier', 'barista', 'painter', 'vendor'],
    ['__proto__'], ['constructor'], ['临时指令'], [['courier']]]) {
    assert.equal((await create({ order: invalid })).status, 400);
  }
  assert.equal((await create({ campaign: 'sniper', order })).status, 400);
  assert.equal((await create({ order, text: '临时指令' })).status, 400);
  assert.equal((await create({ order, previous: { ...previous, outcome: '临时指令' } })).status, 400);
  const { id, call } = (await create({ order, previous })).body;
  const act = (type, fields) => post(handler, '/night-line/games/' + id + '/action', { type, ...fields });
  now += 26_000;
  assert.equal(store.read(id, 'player').phase, 'missed');
  const redial = (await act('redial', { callId: call.id })).body;
  const callId = redial.call.id;
  assert.notEqual(callId, call.id);
  assert.equal((await act('answer', { callId: call.id })).status, 409);
  for (const extraSeconds of [-2, 3, 32, null, '10']) {
    assert.equal((await act('answer', { callId, extraSeconds })).status, 400);
  }
  const connected = (await act('answer', { callId, extraSeconds: 8 })).body;
  assert.match(connected.briefing.text, /时间用完了.*38秒.*平檐旅客/);
  assert.equal(connected.briefing.seconds, 38);
  assert.deepEqual((await act('answer', { callId })).body.briefing, connected.briefing);
  assert.throws(() => store.markBriefQueued(id, 'player', callId), { code: 'CALL_CHANGED' });
  const reservation = await store.prepareVoice(id, 'player', callId);
  assert.match(reservation.stationRecord, /负25分/);
  reservation.attach('test', () => {});
  store.markBriefQueued(id, 'player', callId, 'test');
  const playing = (await act('confirm', { callId })).body;
  const { missionNumber, missionId } = playing;
  const valid = { outcome: 'timeout', total: 1, done: 0, misses: 0, score: 0 };
  for (const result of [null, undefined, previous, { ...valid, score: '0' }, { ...valid, done: 1 },
    { ...valid, outcome: 'success' }, { ...valid, outcome: 'misses' }, { ...valid, text: '临时指令' }]) {
    assert.equal((await act('next', { missionNumber, missionId, result, order: ['painter'] })).status, 400);
  }
  assert.equal((await act('select', { step: 1, optionId: 'diamond' })).status, 409);
  assert.equal((await act('fire', { missionNumber, missionId, step: 1, optionId: 'left' })).status, 409);
  assert.deepEqual(store.read(id, 'player'), playing);
});

function streetLine({ speak = async () => {}, maxSessions = 2 } = {}) {
  const active = new Set();
  const service = createSessionService({
    appId: 'a'.repeat(32), certificate: 'b'.repeat(32), baseURL: 'https://voice.example.test', maxSessions,
    createAgent: ({ sessionId }) => ({
      async start() { active.add(sessionId); },
      speak,
      async stop() { active.delete(sessionId); },
    }),
  });
  const store = createNightLineGameStore();
  const handler = createVoiceHandler({ service, nightLineGame: store, authorize: () => 'player' });
  const voice = (id, op) => post(handler, `/voice/sessions/${id}/${op}`);
  const open = async () => {
    const { body } = await post(handler, '/night-line/games', { campaign: 'street', order: ['courier'] });
    const gameId = body.id, callId = body.call.id;
    const url = '/night-line/games/' + gameId;
    const act = (type) => post(handler, url + '/action', type === 'close' ? { type } : { type, callId });
    const reserve = () => post(handler, '/voice/sessions', { gameId, callId });
    const brief = (voiceId) => post(handler, url + '/brief', { callId, voiceId });
    assert.equal((await act('answer')).status, 200);
    return { gameId, act, reserve, brief };
  };
  return { open, voice, service, store, active };
}

test('closing a street visit reclaims its game and voice slots even during a burst of reopens', async () => {
  const { open, voice, store, active } = streetLine({ maxSessions: 1 });
  for (let i = 0; i < 100; i++) {
    const { gameId, act, reserve } = await open();
    const { body: { id } } = await reserve();
    assert.equal((await voice(id, 'start')).status, 200);
    assert.throws(() => store.act(gameId, 'other', { type: 'close' }), { status: 404 });
    assert.equal(active.size, 1);
    assert.deepEqual((await act('close')).body, { closed: true });
    assert.deepEqual((await act('close')).body, { closed: true });
    assert.equal(active.size, 0);
    assert.equal((await voice(id, 'renew')).status, 410);
    assert.throws(() => store.read(gameId, 'player'), { status: 404 });
  }
});

test('only closed or expired games free capacity, and live voice sessions retain their slots', async () => {
  let now = 0;
  const store = createNightLineGameStore({ now: () => now });
  const create = () => store.create('player', { campaign: 'street', order: ['courier'] });
  const games = Array.from({ length: 48 }, create);
  assert.throws(create, { code: 'GAME_LIMIT' });
  store.act(games[0].id, 'player', { type: 'close' });
  create();
  now += 2 * 60 * 60 * 1000 - 1;
  assert.throws(create, { code: 'GAME_LIMIT' });
  now++;
  create();
  assert.throws(() => store.read(games[1].id, 'player'), { status: 404 });

  const { open } = streetLine({ maxSessions: 1 });
  const first = await open(), second = await open();
  assert.equal((await first.reserve()).status, 201);
  assert.equal((await second.reserve()).body.error, 'SESSION_LIMIT');
  await first.act('close');
  assert.equal((await second.reserve()).status, 201);
  await second.act('close');
});

test('reconnecting retires a lost voice session and a delayed replay cannot unlock the new one', async () => {
  let delay;
  const entered = Promise.withResolvers();
  const { open, voice, active } = streetLine({
    maxSessions: 1,
    async speak() { if (delay) { entered.resolve(); await delay.promise; } },
  });
  const { act, reserve, brief } = await open();
  const first = (await reserve()).body.id;
  await voice(first, 'start');
  assert.equal((await brief(first)).status, 200);
  delay = Promise.withResolvers();
  const replay = brief(first);
  await entered.promise;
  const second = (await reserve()).body.id;
  delay.resolve();
  assert.equal((await replay).status, 409);
  assert.equal((await voice(first, 'renew')).status, 410);
  assert.equal((await act('confirm')).body.error, 'BRIEF_NOT_QUEUED');
  await voice(second, 'start');
  assert.deepEqual([...active], [second]);
  assert.equal((await brief(second)).status, 200);
  // The device stops media and confirms in parallel. Either request can win.
  assert.equal((await voice(second, 'stop')).status, 200);
  assert.equal((await act('confirm')).body.phase, 'playing');
  assert.equal(active.size, 0);
});

test('confirm shuts down voice if the device stop was lost and late starts cannot revive a hung-up call', async () => {
  const { open, voice, active } = streetLine();
  const first = await open();
  const a = (await first.reserve()).body.id;
  await voice(a, 'start');
  await first.brief(a);
  assert.equal((await first.act('confirm')).body.phase, 'playing');
  assert.equal((await voice(a, 'renew')).status, 410);
  assert.equal(active.size, 0);
  const second = await open();
  const b = (await second.reserve()).body.id;
  assert.equal((await second.act('hangup')).body.phase, 'missed');
  assert.equal((await voice(b, 'start')).status, 410);
  assert.equal(active.size, 0);
});

test('a reservation that completes after the player exits is stopped before delivery', async () => {
  const { open, voice, service } = streetLine();
  const { act, reserve } = await open();
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  const create = service.createSession;
  service.createSession = async (...args) => {
    const session = create(...args);
    entered.resolve(session.id);
    await resume.promise;
    return session;
  };
  const pending = reserve();
  const voiceId = await entered.promise;
  assert.equal((await act('close')).status, 200);
  resume.resolve();
  assert.equal((await pending).status, 409);
  assert.equal((await voice(voiceId, 'start')).status, 410);
});
