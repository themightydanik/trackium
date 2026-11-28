# Maps A1 · Railway activation

## Build path

The existing GitHub main source and services/gateway/Dockerfile stay in use. No image-source switch, volume, new service or Oracle tile host is required. Railway makes service variables available as Docker build arguments when the Dockerfile declares them. The map build defaults to off and makes no map request. Enable it only with TRACKIUM_MAPS_BUILD=on. The first stage obtains one fixed public release asset, checks its exact size and SHA-256 before unpacking, and copies only the read-only verified tree into the final image. A failed, short, oversized or changed download fails the build. An optional gitignored archive under deployment/maps/ exercises the same checksum gate for local builds. It is absent from normal GitHub builds. [Railway Dockerfiles and build arguments](https://docs.railway.com/guides/dockerfiles)

The public repository can host the 34,217,266-byte ODbL/OFL release archive without procuring storage infrastructure. The pinned URL is currently HTTP 404, so public-asset delivery through Railway remains pending. Publish the exact immutable file only after owner approval. The builder accepts HTTPS redirects only to named GitHub asset hosts, uses no token and never extracts the world archive. Preserve notices, linked OSM and Protomaps attribution and availability of the complete derivative tile database. [M1.2 receipt](maps-m1-2/receipt.json) · [Protomaps licensing](https://docs.protomaps.com/basemaps/attribution)

## Preflight

The owner supplied trackium-gateway in sfo, GitHub/main, existing Dockerfile path, one replica, approximately 1 GB RAM, separate PostgreSQL, no Gateway volumes and no staged changes. Public /readyz, /readyz/routing and /app/ returned 200 read-only. Confirm the active deployment ID, existing environment, architecture, automatic-deployment setting and billing/egress headroom before staging any change. If retaining GitHub source, its existing automatic build trigger remains applicable. An external Docker-image source would replace that source and would not rebuild from GitHub pushes through the current integration. A1 does not require this switch. [Railway GitHub autodeploy](https://docs.railway.com/guides/github-autodeploys)

Local amd64 images measure 173,644,821 bytes off and 208,265,271 bytes on. Local sample Gateway RSS was approximately 78–79 MB on disposable PostgreSQL, with TCP and external routing disabled. This is not Production headroom or sustained load. Local builds used the lockfile npm cache offline in an isolated context. The actual Railway builder and image architecture remain owner checks. A1 makes no change to default npm installation. The map image contained all 1941 tiles and nine glyphs. Image files and notices matched the manifest hashes, the coverage response matched the pinned bytes and a same-size damaged archive failed the Docker build. The browser acceptance uses the existing M1.2 test and Valhalla recordings. [M1.2 end-to-end evidence](TRACKIUM_MAPS_M1_2.md#local-integration)

## Owner sequence, after separate approval

1. Record the current successful deployment ID and effective variable snapshot in the approved operations store. Confirm the service has GitHub/main, Dockerfile and /readyz health check. Establish current Gateway and routing readiness plus CPU/RAM and cost baseline. If merging the code is authorized separately, leave the flag off for the first normal deployment and verify baseline.
2. Publish the pinned archive under tag maps-20261124-kyiv-zhytomyr-lviv-rzeszow-z13 in the public Trackium repository as an authorized release asset. Set the tag target to the approved commit. The exact asset name is 20261124-kyiv-zhytomyr-lviv-rzeszow-z13.tar.gz. A private or draft asset is inaccessible to the anonymous builder. Use the M1.2 composer if the local file is missing. Verify from an anonymous path before staging Railway:

       release=20261124-kyiv-zhytomyr-lviv-rzeszow-z13
       curl -fLsS --max-time 120 "https://github.com/themightydanik/trackium/releases/download/maps-$release/$release.tar.gz" -o "$release.tar.gz"
       printf '%s  %s\n' 18f9c35cedab5e0f9ffc7ebc4c135ae5acc67a47cfb09c1fcba27cecd8f56aeb "$release.tar.gz" | sha256sum -c -

3. With the owner's deployment authorization, stage the three values together on the existing Gateway. Preserve all other variables including AOVX, Valhalla mTLS, database and authentication. Verify ENABLE_WEB_WORKSPACE is already true. Review the staged diff before applying.

       TRACKIUM_MAPS_BUILD=on
       LITE_VECTOR_TILES_DIR=/opt/trackium-maps
       LITE_VECTOR_TILES_RELEASE=20261124-kyiv-zhytomyr-lviv-rzeszow-z13

4. Apply the approved deployment and check builder logs for the verified release ID and the runtime for healthy Gateway. Run the read-only smoke (Bash, curl, jq and sha256sum):

       scripts/smoke-regional-maps.sh https://trackium-gateway-production.up.railway.app

   This checks readiness and routing readiness, the app's embedded release, coverage MIME/hash, Kyiv and Lviv native XYZ tiles with gzip/cache/hash, a local glyph, and an expected out-of-coverage 404. It does not submit account credentials or change state. In one authorized browser session, open the existing Fleet Map, view Kyiv and Lviv at street zoom, switch Light/Dark and inspect existing authorized B3 routes. Confirm labels, attribution and route overlays, then pan out of coverage and explicitly switch to Geographic overview. Verify the same company, shipment IDs and route history before and after. Repeat in Lite Android where available. Physical Android/WAN and real Railway activation remain separate acceptance gates. Never substitute synthetic GPS.

## Rollback

For build failure, stop rollout and confirm the previous healthy deployment still serves requests. Clear staged activation changes. If the new deployment is live and tiles, routing, memory, costs or Android behavior regress, restore the recorded healthy deployment and the previous variable snapshot. With GitHub source retained, use Railway dashboard rollback to the recorded successful deployment. When rebuilding instead, use that reviewed revision with TRACKIUM_MAPS_BUILD=off and the previous vector variable pair (typically both absent). Removing only the build flag while retaining the A1 runtime pair would leave the browser pointing at an empty directory. Verify /readyz, /readyz/routing, /app/, normal fallback, sign-in and shipment history. No DB restore, route graph change, data migration or alteration to Minima/Integritas is part of this rollback. [Railway deployments](https://docs.railway.com/reference/deployments)
