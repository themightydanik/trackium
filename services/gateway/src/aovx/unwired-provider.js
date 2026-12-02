const endpoint = 'https://eu1.unwiredlabs.com/v2/process';
const maxBytes = 8192;

async function boundedJson(response) {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      size += value.byteLength;
      if (size > maxBytes) return null;
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function createUnwiredProvider(token, fetchImpl = fetch) {
  return {
    id:'unwired-labs',
    async resolve(request, {signal}) {
      if (request.allowIpFallback !== false) return null;
      let observations, source;
      if (request.radio === 'lte' && request.mcc === 255 && request.mnc === 3 &&
          Array.isArray(request.cells) && request.cells.length >= 1 && request.cells.length <= 6) {
        const cells = request.cells.map(({cid,lac}) => ({cid,lac}));
        if (cells.some(({cid,lac}) => !Number.isInteger(cid) || cid <= 0xffff || cid > 0xfffffff ||
          !Number.isInteger(lac) || lac <= 0 || lac >= 0xffff)) return null;
        observations = {radio:'lte',mcc:255,mnc:3,cells};
        source = 'cell';
      } else if (!request.radio && Array.isArray(request.wifi) && request.wifi.length >= 2 &&
          request.wifi.length <= 15) {
        observations = {wifi:request.wifi.map(bssid => ({bssid}))};
        source = 'wifi';
      } else return null;
      const response = await fetchImpl(endpoint, {
        method:'POST', redirect:'error', signal,
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          token,
          ...observations,
          address:0,
          fallbacks:{all:0,ipf:0,lacf:0,scf:0}
        })
      });
      if (!response.ok) {
        await response.body?.cancel();
        return {failure: [401,403].includes(response.status) ? 'provider_access_denied'
          : response.status === 429 ? 'provider_rate_limited' : 'provider_unavailable'};
      }
      const result = await boundedJson(response);
      if (result?.status === 'error' && typeof result.message === 'string') {
        const message = result.message.trim();
        if (/^no matches found[.!]?$/i.test(message)) return {failure:'provider_no_matches'};
        if (/^wifi access not enabled[.!]?$/i.test(message)) return {failure:'provider_access_denied'};
      }
      if (result?.status !== 'ok' || Object.hasOwn(result,'fallback') || result.aged) return null;
      return {latitude:result.lat,longitude:result.lon,accuracy:result.accuracy,source,ipFallback:false};
    }
  };
}
