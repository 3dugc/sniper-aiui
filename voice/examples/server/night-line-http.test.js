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
