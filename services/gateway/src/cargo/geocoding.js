import { ApiError, object } from '../telemetry/schema.js';
import { hash } from './shared.js';
import { takeCustomerRate } from './customer-rate.js';

const maximumBytes = 64 * 1024;
const timeout = 3500;
const unavailable = () => new ApiError(503, 'Address search is temporarily unavailable. Choose the location on the map.');
const validPoint = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
const clean = (value, max = 240) => typeof value === 'string' ? value.trim().slice(0,max) : '';

export function createGeocoding(key, pool, fetchProvider = fetch) {
  if (!key) return null;
  let inFlight = 0;
  let nextSlot = 0;
  let cooldown = 0;
  return async (identity, input, signal) => {
    object(input,['query','latitude','longitude']);
    const search = Object.hasOwn(input,'query');
    const query = clean(input.query,161);
    if (search ? query.length < 3 || query.length > 160 || Object.keys(input).length !== 1 ||
      /[\u0000-\u001f\u007f]/u.test(query) : !validPoint(input.latitude,input.longitude))
      throw new ApiError(400,'Enter 3–160 characters or valid coordinates.');

    if (inFlight >= 4 || Date.now() < cooldown) throw new ApiError(429,'Address search is busy. Try again shortly.');
    inFlight++;
    try {
      await takeCustomerRate(pool,'geocode:actor:' + hash(identity.account_id),10);
      await takeCustomerRate(pool,'geocode:tenant:' + hash(identity.tenant_id),24);
      // The existing bucket cleanup removes old rows. A day uses its end time
      // as the bucket key so the minute-window cleanup cannot reset this cap.
      const result = await pool.query(`
        INSERT INTO customer_rate_buckets(window_at,bucket,attempts)
        VALUES(date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '1 day','geocode:daily',1)
        ON CONFLICT(window_at,bucket) DO UPDATE SET attempts=customer_rate_buckets.attempts+1
        WHERE customer_rate_buckets.attempts < 1000 RETURNING attempts`);
      if (!result.rowCount) throw new ApiError(429,'The daily address search limit was reached.');
      if (signal.aborted) throw unavailable();
      const now = Date.now();
      if (now < nextSlot || now < cooldown) throw new ApiError(429,'Address search is busy. Try again shortly.');
      nextSlot = now + 350;
      const url = new URL(search ? '/v1/geocode/search' : '/v1/geocode/reverse','https://api.geoapify.com');
      url.search = new URLSearchParams({
        ...(search ? {text:query,bias:'countrycode:ua'} : {lat:String(input.latitude),lon:String(input.longitude)}),
        lang:'uk',limit:'5',format:'json',apiKey:key
      });
      try {
        const response = await fetchProvider(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])});
        if (response.status === 429) {
          cooldown = Date.now() + 60_000;
          await response.body?.cancel();
          throw new ApiError(429,'The address provider is busy. Try again in a minute.');
        }
        if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maximumBytes) {
          await response.body?.cancel();
          throw unavailable();
        }
        let bytes = 0;
        const chunks = [];
        for await (const chunk of response.body) {
          bytes += chunk.byteLength;
          if (bytes > maximumBytes) throw unavailable();
          chunks.push(chunk);
        }
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Array.isArray(parsed.results)) throw unavailable();
        const seen = new Set();
        return {results:parsed.results.slice(0,5).flatMap(row => {
          if (!row || typeof row !== 'object') return [];
          const id = clean(row.place_id,512), label = clean(row.formatted), country = clean(row.country_code,2).toUpperCase();
          if (!id || !label || !/^[A-Z]{2}$/.test(country) || seen.has(id) || !validPoint(row.lat,row.lon)) return [];
          seen.add(id);
          return [{id,label,latitude:row.lat,longitude:row.lon,country_code:country,provider:'geoapify',
            city:clean(row.city || row.town || row.village),region:clean(row.state),country:clean(row.country),
            precision:clean(row.result_type,40),confidence:Number.isFinite(row.rank?.confidence) &&
              row.rank.confidence >= 0 && row.rank.confidence <= 1 ? row.rank.confidence : null}];
        })};
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw unavailable();
      }
    } finally {
      inFlight--;
    }
  };
}
