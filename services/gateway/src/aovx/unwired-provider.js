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
      if (request.allowIpFallback !== false || request.wifi.length < 2) return null;
      const response = await fetchImpl(endpoint, {
        method:'POST', redirect:'error', signal,
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          token,
          wifi:request.wifi.map(bssid => ({bssid})),
          address:0,
          fallbacks:{all:0,ipf:0,lacf:0,scf:0}
        })
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('provider HTTP failure');
      }
      const result = await boundedJson(response);
      if (result?.status !== 'ok' || Object.hasOwn(result,'fallback') || result.aged) return null;
      return {latitude:result.lat,longitude:result.lon,accuracy:result.accuracy,source:'wifi',ipFallback:false};
    }
  };
}
