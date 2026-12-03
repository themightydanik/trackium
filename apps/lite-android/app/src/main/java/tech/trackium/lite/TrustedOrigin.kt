package tech.trackium.lite

import java.net.URI

/** One production origin. Entry documents and subresources have separate policies. */
object TrustedOrigin {
    const val HOST = "trackium-gateway-production.up.railway.app"
    const val ORIGIN = "https://$HOST"
    const val HOME = "$ORIGIN/app/"

    private const val MAP_HOST = "tiles.openfreemap.org"

    private fun parse(url: String, host: String = HOST): URI? = runCatching { URI(url) }.getOrNull()?.takeIf {
        it.scheme == "https" && it.rawAuthority == host && it.host == host &&
            it.port == -1 && it.rawUserInfo == null
    }

    private val routes = setOf("main", "dashboard", "shipments", "devices", "map", "events", "proofs", "settings")

    fun isWorkspace(url: String): Boolean {
        val uri = parse(url) ?: return false
        return uri.rawPath in setOf("/app", "/app/") && uri.rawQuery == null &&
            (uri.rawFragment == null || uri.rawFragment in routes)
    }

    fun restoredWorkspace(url: String?): String = url?.takeIf(::isWorkspace) ?: HOME

    fun isMessageOrigin(url: String): Boolean = url == ORIGIN || url == "$ORIGIN/"

    // In addition to this bound, the Gateway document and worker CSP gate the provider.
    private val mapPaths = listOf(
        Regex("/styles/(liberty|dark)"),
        Regex("/(backup_)?planet(/\\d{8}_\\d{6}_pt/\\d+/\\d+/\\d+\\.pbf)?"),
        Regex("/natural_earth/ne2sr/\\d+/\\d+/\\d+\\.png"),
        Regex("/sprites/ofm_[a-z0-9]+/ofm(@2x)?\\.(png|json)"),
        Regex("/fonts/([A-Za-z0-9,-]|%20|%2[Cc])+/\\d+-\\d+\\.pbf")
    )

    fun isMapResource(url: String, method: String): Boolean {
        if (method != "GET") return false
        val uri = parse(url, MAP_HOST) ?: return false
        return uri.rawQuery == null && uri.rawFragment == null && uri.rawPath.length <= 256 && mapPaths.any { it.matches(uri.rawPath) }
    }

    fun isResource(url: String): Boolean {
        val uri = parse(url) ?: return false
        val path = uri.rawPath
        if (path.any { it == '%' || it == '\\' } || path.contains("//") ||
            path.split('/').any { it == "." || it == ".." }) return false
        return isWorkspace(url) || path.startsWith("/app/assets/") || path.startsWith("/v1/") || path == "/app/icon.png"
    }
}
