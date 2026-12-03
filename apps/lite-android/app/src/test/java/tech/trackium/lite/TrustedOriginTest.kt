package tech.trackium.lite

import org.junit.Assert.*
import org.junit.Test

class TrustedOriginTest {
    private val origin = TrustedOrigin.ORIGIN

    @Test fun onlyLiteIsAMainDocument() {
        assertTrue(TrustedOrigin.isWorkspace(TrustedOrigin.HOME))
        assertTrue(TrustedOrigin.isWorkspace("$origin/app/#map"))
        assertFalse(TrustedOrigin.isWorkspace("$origin/app/?return=elsewhere"))
        assertFalse(TrustedOrigin.isWorkspace("$origin/app/core"))
        assertFalse(TrustedOrigin.isWorkspace("$origin/v1/session"))
        assertFalse(TrustedOrigin.isWorkspace("$origin/app/#unknown"))
    }

    @Test fun recreationRestoresOnlyAnAllowlistedWorkspaceRoute() {
        assertEquals("$origin/app/#events", TrustedOrigin.restoredWorkspace("$origin/app/#events"))
        for (url in listOf(null, "$origin/app/?shipment=private", "$origin/app/#private-id",
            "$origin/app/core", "https://example.test/app/#map")) {
            assertEquals(TrustedOrigin.HOME, TrustedOrigin.restoredWorkspace(url))
        }
    }

    @Test fun resourcesUseActualGatewayMount() {
        assertTrue(TrustedOrigin.isResource("$origin/v1/devices?limit=25"))
        assertTrue(TrustedOrigin.isResource("$origin/app/assets/v2/cargo.css"))
        assertFalse(TrustedOrigin.isResource("$origin/app/assets/../core"))
        assertFalse(TrustedOrigin.isResource("$origin/app/assets/%2e%2e/core"))
        assertFalse(TrustedOrigin.isResource("$origin/app//assets/v2/cargo.css"))
    }

    @Test fun rejectUnsafeAndLookalikeOrigins() {
        val bad = listOf(
            "http://${TrustedOrigin.HOST}/app/",
            "https://${TrustedOrigin.HOST}.evil.invalid/app/",
            "https://evil.invalid/app/", "file:///etc/passwd", "javascript:alert(1)",
            "https://user@${TrustedOrigin.HOST}/app/", "$origin:443/app/",
            "$origin/_cms/private", "$origin/app/core", "intent://app/"
        )
        for (url in bad) assertFalse(url, TrustedOrigin.isResource(url))
    }

    @Test fun exportChannelRequiresExactFirstPartyOrigin() {
        assertTrue(TrustedOrigin.isMessageOrigin(origin))
        assertFalse(TrustedOrigin.isMessageOrigin("$origin/app/"))
        assertFalse(TrustedOrigin.isMessageOrigin("https://evil.invalid"))
    }

    @Test fun openFreeMapAllowsOnlyHttpsMapSubresources() {
        val provider = "https://tiles.openfreemap.org"
        val paths = listOf("/styles/liberty", "/styles/dark", "/backup_planet",
            "/backup_planet/20261122_124456_pt/6/37/21.pbf",
            "/natural_earth/ne2sr/6/37/21.png", "/sprites/ofm_f384/ofm@2x.json",
            "/fonts/Noto%20Sans%20Regular/0-255.pbf")
        for (path in paths) {
            val url = provider + path
            assertTrue(url, TrustedOrigin.isMapResource(url, "GET"))
            assertFalse(url, TrustedOrigin.isMapResource(url, "POST"))
            assertFalse(url, TrustedOrigin.isWorkspace(url))
            assertFalse(url, TrustedOrigin.isMessageOrigin(url))
        }
        for (url in listOf(
            "$provider/styles/liberty?shipment=unexpected", "$provider/styles/dark#map",
            "$provider/fonts/%2e%2e/0-255.pbf", "$provider/other",
            "http://tiles.openfreemap.org/styles/dark", "https://tiles.openfreemap.org.evil.test/styles/dark",
            "https://agent@tiles.openfreemap.org/styles/dark", "https://tiles.openfreemap.org:443/styles/dark"
        )) assertFalse(url, TrustedOrigin.isMapResource(url, "GET"))
    }

}
