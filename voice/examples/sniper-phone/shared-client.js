const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let sdkLoad;

function loadAgora() {
  if (globalThis.AgoraRTC) return Promise.resolve(globalThis.AgoraRTC);
  if (!sdkLoad) {
    sdkLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('./vendor/agora-rtc.js', import.meta.url);
      script.onload = () => globalThis.AgoraRTC ? resolve(globalThis.AgoraRTC) : reject(new Error('RTC_SDK_UNAVAILABLE'));
      script.onerror = () => reject(new Error('RTC_SDK_UNAVAILABLE'));
      document.head.append(script);
    }).catch((error) => { sdkLoad = undefined; throw error; });
  }
  return sdkLoad;
}

export function createNightLineClient({ backendURL }, { campaign = 'sniper' } = {}) {
  const baseURL = backendURL.replace(/\/$/, '');
  const games = '/night-line/games';
  const voices = '/voice/sessions';
  let ringing;

  function stopBriefing() {
    if (!ringing) return;
    const { tone, audio } = ringing;
    ringing = undefined;
    try { tone?.stop(); } catch { /* The ringtone was already ending. */ }
    void audio.close().catch(() => {});
  }

  async function post(path, body, signal = AbortSignal.timeout(20_000), keepalive = false) {
    const response = await fetch(baseURL + path, {
      method: 'POST', signal, keepalive,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json();
    if (!response.ok) {
      const error = new Error(payload.error || 'CALL_REQUEST_FAILED');
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function openVoice({ gameId, callId, onVoiceState }) {
    const controller = new AbortController();
    const { signal } = controller;
    let reservation;
    let rtc;
    let client;
    let audioTrack;
    let microphone;
    let microphoneSource;
    let audio;
    let destination;
    let uplink;
    let microphoneChange;
    let startPromise;
    let stopPromise;
    let endRequest;
    let join;
    let live = false;
    let leaseTimer;
    const voicePath = (action) => voices + '/' + reservation.id + '/' + action;
    const endReservation = () => reservation && (endRequest ||= post(voicePath('stop'), undefined, undefined, true));

    function fail(error) {
      if (signal.aborted) return;
      onVoiceState?.('unavailable', error);
      void stop();
    }

    function scheduleRenewal(lease) {
      if (signal.aborted || !lease?.renewAfterMs) return;
      leaseTimer = setTimeout(async () => {
        try {
          const result = await post(voicePath('renew'), undefined, signal);
          scheduleRenewal(result.lease);
        } catch (error) { fail(error); }
      }, lease.renewAfterMs);
    }

    function releaseMicrophone() {
      microphoneSource?.disconnect();
      microphoneSource = undefined;
      for (const track of microphone?.getTracks() ?? []) track.stop();
      microphone = undefined;
    }

    async function replay() {
      signal.throwIfAborted();
      const response = await post(`${games}/${gameId}/brief`, { callId, voiceId: reservation.id }, signal);
      if (response.queued !== true) throw new Error('BRIEF_NOT_QUEUED');
      const until = Date.now() + 20_000;
      while (Date.now() < until) {
        signal.throwIfAborted();
        if (audioTrack?.isPlaying && audioTrack.getVolumeLevel() > 0.003) return;
        await delay(120);
      }
      throw new Error('NO_REMOTE_AUDIO');
    }

    async function startCall() {
      onVoiceState?.('connecting');
      try {
        audio = new AudioContext();
        await audio.resume();
        signal.throwIfAborted();
        rtc = await loadAgora();
        signal.throwIfAborted();
        rtc.setLogLevel(3);
        rtc.setArea({ areaCode: ['CHINA'] });
        reservation = await post(voices, { gameId, callId });
        signal.throwIfAborted();
        // The reservation's combined RTC/RTM token authorizes this short-lived string account.
        const { appId, channel, userId, agentUserId, token } = reservation.rtm;
        client = rtc.createClient({ mode: 'live', codec: 'vp8' });
        client.on('connection-state-change', (state) => {
          if (live && state === 'DISCONNECTED') fail(new Error('RTC_DISCONNECTED'));
        });
        client.on('user-left', (user) => {
          if (live && String(user.uid) === agentUserId) fail(new Error('RTC_AGENT_LEFT'));
        });
        client.on('user-published', async (user, mediaType) => {
          if (signal.aborted || mediaType !== 'audio' || String(user.uid) !== agentUserId) return;
          try {
            await client.subscribe(user, 'audio');
            if (signal.aborted || !user.audioTrack) return;
            audioTrack = user.audioTrack;
            audioTrack.play();
          } catch { /* The playback deadline reports an absent stream. */ }
        });
        await client.setClientRole('host');
        signal.throwIfAborted();
        join = client.join(appId, channel, token, userId);
        await Promise.race([join, delay(12_000).then(() => { throw new Error('RTC_JOIN_TIMEOUT'); })]);
        signal.throwIfAborted();
        // Establish a stable, silent uplink without opening the user's microphone.
        destination = audio.createMediaStreamDestination();
        const silence = audio.createConstantSource();
        silence.offset.value = 0;
        silence.connect(destination);
        silence.start();
        uplink = rtc.createCustomAudioTrack({ mediaStreamTrack: destination.stream.getAudioTracks()[0] });
        await client.publish(uplink);
        signal.throwIfAborted();
        await post(voicePath('start'), undefined, signal);
        signal.throwIfAborted();
        onVoiceState?.('connected');
        await replay();
        if (!signal.aborted) {
          live = true;
          scheduleRenewal(reservation.lease);
          onVoiceState?.('live');
        }
      } catch (error) { fail(error); }
    }

    async function toggleMicrophone(enabled) {
      if (!enabled) {
        releaseMicrophone();
      } else if (enabled && !microphone) {
        signal.throwIfAborted();
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
        });
        try {
          signal.throwIfAborted();
          const source = audio.createMediaStreamSource(stream);
          source.connect(destination);
          microphone = stream;
          microphoneSource = source;
        } catch (error) {
          for (const track of stream.getTracks()) track.stop();
          throw error;
        }
      }
    }

    function setMicEnabled(enabled) {
      return microphoneChange ||= toggleMicrophone(enabled).finally(() => { microphoneChange = undefined; });
    }

    function stop() {
      if (stopPromise) return stopPromise;
      controller.abort();
      clearTimeout(leaseTimer);
      releaseMicrophone();
      uplink?.close();
      if (audio) void audio.close().catch(() => {});
      audioTrack?.stop();
      stopPromise = Promise.resolve().then(async () => {
        await Promise.allSettled([
          ...(client ? [client.leave()] : []),
          ...(reservation ? [endReservation()] : []),
        ]);
      });
      return stopPromise;
    }

    return {
      start() {
        return startPromise ||= startCall().finally(() => {
          // A hang-up can occur while the local reservation or RTC join is still in flight.
          if (signal.aborted) {
            if (reservation) void endReservation().catch(() => {});
            if (join) void join.then(() => client.leave()).catch(() => {});
          }
        });
      },
      stop, replay, setMicEnabled,
    };
  }

  return {
    create: () => post(games, { campaign }),
    read: (id) => post(`${games}/${id}/state`),
    act: (id, body) => post(`${games}/${id}/action`, body),
    openVoice, stopBriefing,
    async ring() {
      stopBriefing();
      const audio = new AudioContext();
      const playback = { audio };
      ringing = playback;
      try {
        await audio.resume();
        if (ringing !== playback) return;
        const tone = audio.createOscillator();
        playback.tone = tone;
        const volume = audio.createGain();
        tone.frequency.value = 540;
        tone.connect(volume);
        volume.connect(audio.destination);
        const time = audio.currentTime;
        volume.gain.setValueAtTime(0.08, time);
        volume.gain.setValueAtTime(0, time + 0.15);
        volume.gain.setValueAtTime(0.07, time + 0.23);
        volume.gain.setValueAtTime(0, time + 0.39);
        tone.start();
        tone.stop(time + 0.4);
        await new Promise((resolve) => tone.addEventListener('ended', resolve, { once: true }));
      } finally { if (ringing === playback) stopBriefing(); }
    },
  };
}
