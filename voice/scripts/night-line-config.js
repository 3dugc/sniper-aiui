import { createHmac } from 'node:crypto';

export function nightLineToken(localDeviceToken, campaign = 'night-line') {
  if (typeof localDeviceToken !== 'string' || !/^\S{24,}$/.test(localDeviceToken))
    throw new Error('请先配置本机 BACKEND_API_TOKEN。');
  const audience = campaign === 'sniper' ? 'sniper-missions' : 'paper-city-night-line';
  return createHmac('sha256', localDeviceToken).update(audience).digest('base64url');
}
