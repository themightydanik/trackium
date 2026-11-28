// Build-only input. A release asset is public, but neither its bytes nor its
// redirect destination are trusted until the allowlist and digest checks pass.
import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const release='20261124-kyiv-zhytomyr-lviv-rzeszow-z13';
const size=34217266;
const sha256='18f9c35cedab5e0f9ffc7ebc4c135ae5acc67a47cfb09c1fcba27cecd8f56aeb';
const hosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
const source=new URL('https://github.com/themightydanik/trackium/releases/download/maps-'+release+'/'+release+'.tar.gz');
const [input,output]=process.argv.slice(2);
const signal=AbortSignal.timeout(120000);

async function download() {
  let url=source;
  for(let hop=0;hop<5;hop++) {
    if(url.protocol!=='https:' || url.port || url.username || url.password || !hosts.has(url.hostname))
      throw Error('Unexpected map release download host');
    const response=await fetch(url,{redirect:'manual',signal});
    if([301,302,303,307,308].includes(response.status)) {
      const next=response.headers.get('location');
      await response.body?.cancel();
      if(!next) throw Error('Map release redirect is missing its destination');
      url=new URL(next,url);
      continue;
    }
    if(response.status!==200 || !response.body) throw Error('Map release download failed (HTTP '+response.status+')');
    return Readable.fromWeb(response.body);
  }
  throw Error('Too many map release redirects');
}

try {
  const filename=input+'/'+release+'.tar.gz';
  const local=await stat(filename).catch(error=>{
    if(error.code==='ENOENT') return null;
    throw error;
  });
  if(local && (!local.isFile() || local.size!==size)) throw Error('Local map archive size mismatch');
  const hash=createHash('sha256');
  let bytes=0;
  await pipeline(local?createReadStream(filename):await download(),new Transform({
    transform(chunk,_encoding,done) {
      bytes+=chunk.length;
      if(bytes>size) return done(Error('Map release exceeds its pinned size'));
      hash.update(chunk);
      done(null,chunk);
    }
  }),createWriteStream(output,{flags:'wx'}),{signal});
  if(bytes!==size || hash.digest('hex')!==sha256) throw Error('Map release checksum or size mismatch');
  console.log('Verified map release '+release);
} catch(error) {
  console.error('Map build input rejected: '+error.message);
  process.exitCode=1;
}
