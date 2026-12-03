import { createPublicKey, verify } from 'node:crypto';
import { ApiError, object, uuid } from '../telemetry/schema.js';
import { hash } from './shared.js';

export const denied = () => new ApiError(401, 'Core installation authorization failed');
const windowMs = 90_000;

export function verifyCoreEnvelope(input, operation, audience) {
  object(input, ['public_key', 'nonce', 'timestamp', 'payload', 'signature']);
  const { public_key, nonce, timestamp, payload, signature } = input;
  if (typeof public_key !== 'string' || !/^[A-Za-z0-9_-]{120,124}$/.test(public_key) ||
      typeof signature !== 'string' || !/^[A-Za-z0-9_-]{80,100}$/.test(signature) ||
      typeof payload !== 'string' || !Number.isSafeInteger(timestamp) ||
      Math.abs(Date.now() - timestamp) > windowMs) throw denied();
  const normalizedNonce = uuid(nonce);
  try {
    const key = createPublicKey({key:Buffer.from(public_key,'base64url'),type:'spki',format:'der'});
    const canonical = key.export({type:'spki',format:'der'});
    if (canonical.toString('base64url') !== public_key || key.asymmetricKeyType !== 'ec' ||
        key.asymmetricKeyDetails.namedCurve !== 'prime256v1' ||
        !verify('sha256',Buffer.from(['trackium-core-device-v1', audience, operation, nonce, timestamp, hash(payload)].join('\n')),
          key,Buffer.from(signature,'base64url'))) throw denied();
    return { keyHash:hash(canonical), nonce:normalizedNonce };
  } catch { throw denied(); }
}

export function readCoreEnvelope(input, operation, audience) {
  const proof = verifyCoreEnvelope(input,operation,audience);
  try {
    return {...proof,input:JSON.parse(input.payload)};
  } catch { throw denied(); }
}
