import { createAgoraVoiceSession, createHttpVoiceBackend } from '../../lib/agora-aiui/voice.js';

const sampleRate = 16000;

export function createNightLineClient(configuration, { campaign, briefingPcm = {} } = {}) {
  const baseURL = configuration.backendURL.replace(/\/$/, '');
  const voiceURL = baseURL + '/voice/sessions';
  let localSound;
  let activeVoice;

  async function request(path, body, { signal, timeout = 6500 } = {}) {
    const response = await fetch(baseURL + '/night-line/games' + path, {
      method: 'POST',
      headers: {
        Authorization: await configuration.authorization(),
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal, timeout, redirect: 'error', credentials: 'omit',
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      const error = new Error('Night Line request failed.');
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function releaseSound(playback) {
    if (localSound === playback) localSound = null;
    if (playback.source) playback.source.onended = null;
    try { playback.source?.stop(); } catch { /* The clip already ended. */ }
    if (playback.mic && playback.mic === activeVoice) playback.mic.setMicrophoneMuted(false);
    void playback.audio.close().catch(() => {});
  }

  function stopBriefing() {
    if (localSound) releaseSound(localSound);
  }

  async function playSamples(length, write, mic) {
    stopBriefing();
    const audio = new AudioContext();
    const playback = { audio, source: null, mic };
    mic?.setMicrophoneMuted(true);
    localSound = playback;
    try {
      await audio.resume();
      if (localSound !== playback) return;
      const buffer = audio.createBuffer(1, length, sampleRate);
      write(buffer.getChannelData(0));
      const source = audio.createBufferSource();
      playback.source = source;
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => releaseSound(playback);
      source.start();
    } catch (error) {
      if (localSound === playback) releaseSound(playback);
      throw error;
    }
  }

  function ring() {
    return playSamples(Math.floor(sampleRate * 0.66), (samples) => {
      for (let i = 0; i < samples.length; i++) {
        const time = i / sampleRate;
        const pulse = time < 0.24 ? time : time > 0.39 ? time - 0.39 : -1;
        if (pulse < 0 || pulse >= 0.24) continue;
        const envelope = Math.min(1, pulse / 0.02, (0.24 - pulse) / 0.04);
        samples[i] = envelope * 0.12 *
          (Math.sin(2 * Math.PI * 510 * time) + Math.sin(2 * Math.PI * 660 * time));
      }
    });
  }

  async function playBriefing(state) {
    if (state?.phase !== 'connected') throw new Error('The call has not been answered.');
    const encoded = briefingPcm[state.missionNumber];
    if (!encoded) throw new Error('The local briefing is unavailable.');
    const bytes = atob(encoded);
    await playSamples(bytes.length / 2, (samples) => {
      for (let i = 0; i < samples.length; i++) {
        const value = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
        samples[i] = (value < 32768 ? value : value - 65536) / 32768;
      }
    }, activeVoice);
  }

  function openVoice({ gameId, callId, onCaption, onVoiceState }) {
    const controller = new AbortController();
    const { signal } = controller;
    let session;
    let pollTimer;
    let revision = 0;
    let startPromise;
    let stopPromise;
    let briefPromise;
    let fallbackTimer;
    let usedFallback = false;
    const missionCall = campaign === 'sniper';
    const backend = createHttpVoiceBackend({
      baseURL,
      authorization: configuration.authorization,
      allowPrivateHttp: true,
      fetch(url, init) {
        if (url !== voiceURL) return fetch(url, init);
        return fetch(url, {
          ...init,
          headers: { ...init.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...JSON.parse(init.body || '{}'), gameId, callId }),
        });
      },
    });
    const voice = createAgoraVoiceSession({
      backend: {
        ...backend,
        async createSession(options) {
          const liveSession = await backend.createSession({ ...options, captionMode: 'relay' });
          session = liveSession;
          return liveSession;
        },
      },
      microphoneMode: 'full-duplex',
      timeout: 30_000,
    });
    if (missionCall) {
      voice.setMicrophoneMuted(true);
      voice.addEventListener('statechange', checkConnection);
    }

    function checkConnection() {
      const state = voice.getState();
      if (state.lifecycle === 'failed') fallback(state.error);
    }

    async function captions() {
      if (signal.aborted || !session) return;
      let delay = 500;
      let relayReady = false;
      try {
        if (session.captionMode === 'relay') {
          const frame = await backend.getCaptions({ sessionId: session.id, after: revision, signal });
          if (signal.aborted) return;
          if (frame.revision > revision && frame.messages.length) onCaption?.(frame.messages);
          revision = frame.revision;
          relayReady = frame.status === 'connected' || frame.status === 'connecting';
          if (relayReady) delay = 100;
        } else if (!missionCall) return;
      } catch { /* The relay can drop during a call. */ }
      if (missionCall && !relayReady && !signal.aborted) {
        delay = 3000;
        try {
          const messages = await voice.getTranscripts({ signal });
          if (!signal.aborted && messages.length) onCaption?.(messages, 'history');
        } catch { /* A missing caption must not interrupt audio. */ }
      }
      if (!signal.aborted) pollTimer = setTimeout(captions, delay);
    }

    async function announce() {
      if (signal.aborted || !session || voice.getState().lifecycle !== 'running')
        throw new Error('The dispatch call is not connected.');
      voice.setSpeakerMuted(false);
      const response = await request('/' + gameId + '/brief', { callId, voiceId: session.id }, { signal, timeout: 9000 });
      if (response?.queued !== true) throw new Error('The briefing could not be queued.');
      const deadline = Date.now() + (missionCall ? 20_000 : 6000);
      while (!signal.aborted && Date.now() < deadline) {
        if (voice.getAudioLevels().remote > -53) return;
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
      throw new Error('No cloud briefing audio was received.');
    }

    function replay() {
      if (!briefPromise) {
        briefPromise = announce()
          .then(() => {
            if (!signal.aborted) onVoiceState?.('live');
          })
          .catch((error) => {
            if (!missionCall) voice.setSpeakerMuted(true);
            throw error;
          })
          .finally(() => { briefPromise = null; });
      }
      return briefPromise;
    }

    function fallback(error) {
      if (signal.aborted || usedFallback) return;
      usedFallback = true;
      if (missionCall) void stop();
      else voice.setSpeakerMuted(true);
      onVoiceState?.('unavailable', error);
    }

    function start() {
      if (!startPromise) {
        startPromise = (async () => {
          if (signal.aborted) return;
          activeVoice = voice;
          onVoiceState?.('connecting');
          // The SDK applies its own startup timeout, including the microphone permission prompt.
          if (!missionCall) fallbackTimer = setTimeout(fallback, 8_000);
          try {
            await voice.start();
            if (signal.aborted) return;
            clearTimeout(fallbackTimer);
            void captions();
            if (!usedFallback) await replay();
          } catch (error) {
            fallback(error);
          } finally {
            clearTimeout(fallbackTimer);
          }
        })();
      }
      return startPromise;
    }

    function stop() {
      if (!stopPromise) {
        if (missionCall) voice.removeEventListener('statechange', checkConnection);
        controller.abort();
        clearTimeout(pollTimer);
        clearTimeout(fallbackTimer);
        if (activeVoice === voice) activeVoice = null;
        stopPromise = voice.stop().catch(() => {});
      }
      return stopPromise;
    }

    return { start, replay, stop, setMicEnabled: (enabled) => voice.setMicrophoneMuted(!enabled) };
  }

  return {
    create: () => request('', campaign ? { campaign } : undefined),
    read: (id) => request('/' + id + '/state'),
    act: (id, action) => request('/' + id + '/action', action),
    openVoice, playBriefing, stopBriefing, ring,
  };
}
