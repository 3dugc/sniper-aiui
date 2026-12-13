#!/usr/bin/env bash
set -euo pipefail
image=${1:?Usage: bash scripts/check-image.sh IMAGE}
container=$(docker run --rm --detach --platform linux/amd64 --network none \
  -e AGORA_APP_ID=00000000000000000000000000000001 \
  -e AGORA_APP_CERTIFICATE=00000000000000000000000000000002 \
  -e AGORA_WHIP_BASE_URL=https://whip.example.invalid \
  -e BACKEND_API_TOKEN=disposable-offline-smoke-credential \
  -e NEXT_ROUTER_API_KEY=disposable-offline-model-credential \
  "$image")
trap 'docker stop -t 5 "$container" >/dev/null || true' EXIT

docker exec -i "$container" node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { nightLineToken } from './scripts/night-line-config.js';

assert.notEqual(process.getuid(), 0);
for (const path of ['examples/server/.env.shengwang', 'examples/server/.env.next-router', 'examples/sniper-phone', 'pages']) {
  assert.equal(existsSync(path), false, path);
}
const base = 'http://127.0.0.1:8800';
let health;
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    health = await (await fetch(base + '/healthz')).json();
    break;
  } catch {
    await sleep(250);
  }
}
assert.equal(health?.ready, true);
assert.equal(health.modelProvider, 'next-router');
assert.equal(health.streetCalls, true);
const token = nightLineToken(process.env.BACKEND_API_TOKEN, 'sniper');
async function post(path, body, status, authorized = true) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authorized && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, path);
  return response.json();
}
const games = '/night-line/games';
await post(games, { campaign: 'sniper' }, 401, false);
const game = await post(games, { campaign: 'sniper' }, 201);
assert.equal(game.phase, 'ringing');
assert.equal(game.briefing, null);
const callId = game.call.id;
const action = games + '/' + game.id + '/action';
const connected = await post(action, { type: 'answer', callId }, 200);
assert.equal(connected.briefing.title, '两盏灯');
await post(action, { type: 'confirm', callId }, 409);
const session = await post('/voice/sessions', { gameId: game.id, callId, captionMode: 'relay' }, 201);
assert.equal(session.captionMode, 'unavailable');
assert.ok(session.whip.token);
const stopped = await post('/voice/sessions/' + session.id + '/stop', undefined, 200);
assert.equal(stopped.stopped, true);
const street = await post(games, { campaign: 'street', order: ['courier', 'clockmaker'] }, 201);
const incoming = await post(games + '/' + street.id + '/action', { type: 'answer', callId: street.call.id, extraSeconds: 45 }, 200);
assert.equal(incoming.briefing.target, '送信员');
assert.match(incoming.briefing.text, /电话线.*90秒.*护目镜/);
assert.doesNotMatch(incoming.briefing.text, /玩家|游戏|修钟师/);
console.log('Verified container health, auth, street and legacy calls, briefing gate and WHIP reservation cleanup.');
NODE
