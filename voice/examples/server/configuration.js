function configured(value) {
  return typeof value === 'string' && value.trim() !== '' && !/^(?:replace[-_]|your[-_]|<)/i.test(value.trim());
}

function isHttpsURL(value, originOnly = false) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash &&
      (!originOnly || url.pathname === '/');
  } catch {
    return false;
  }
}

export function readConfiguration(env) {
  const area = env.AGORA_AREA || 'CN';
  const profile = env.AGORA_AGENT_PROFILE || (configured(env.AGORA_PIPELINE_ID) ? 'pipeline' : 'interpreter');
  const missing = [];
  const invalid = [];
  const requireSetting = (name, valid) => {
    const value = env[name];
    if (!configured(value)) missing.push(name);
    else if (valid && !valid(value)) invalid.push(name);
  };
  requireSetting('AGORA_APP_ID', (value) => /^[\da-f]{32}$/i.test(value));
  requireSetting('AGORA_APP_CERTIFICATE', (value) => /^[\da-f]{32}$/i.test(value));
  requireSetting('BACKEND_API_TOKEN', (value) => /^\S{24,}$/.test(value));
  if (!['CN', 'AP', 'US', 'EU'].includes(area)) invalid.push('AGORA_AREA');
  if (!['interpreter', 'pipeline'].includes(profile)) invalid.push('AGORA_AGENT_PROFILE');
  if (env.AGORA_AGENTS_API_BASE_URL && !isHttpsURL(env.AGORA_AGENTS_API_BASE_URL, true)) {
    invalid.push('AGORA_AGENTS_API_BASE_URL');
  }
  if (profile === 'pipeline') requireSetting('AGORA_PIPELINE_ID');
  if (profile === 'interpreter') {
    if (env.AGORA_MODEL_PROVIDER === 'next-router') requireSetting('NEXT_ROUTER_API_KEY');
    else if (!configured(env.MINIMAX_API_KEY)) {
      if (!configured(env.MINIMAX_LLM_API_KEY) && !configured(env.MINIMAX_TTS_API_KEY)) missing.push('MINIMAX_API_KEY');
      else {
        requireSetting('MINIMAX_LLM_API_KEY');
        requireSetting('MINIMAX_TTS_API_KEY');
      }
    }
    if (env.MINIMAX_LLM_URL && !isHttpsURL(env.MINIMAX_LLM_URL)) invalid.push('MINIMAX_LLM_URL');
  }
  const whipBaseURL = env.AGORA_WHIP_BASE_URL || (area === 'CN' ? '' : 'https://ap-webrtc-whip.ap.sd-rtn.com');
  if (!whipBaseURL) missing.push('AGORA_WHIP_BASE_URL');
  else if (!isHttpsURL(whipBaseURL, true)) invalid.push('AGORA_WHIP_BASE_URL');
  const ready = !missing.length && !invalid.length;
  return {
    area, profile, whipBaseURL,
    health: { ready, missing, invalid, message: ready ? '后端配置就绪' : '请先完成声网服务端配置' },
  };
}
