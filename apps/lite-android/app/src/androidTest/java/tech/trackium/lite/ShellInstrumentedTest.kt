package tech.trackium.lite

import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.view.KeyEvent
import android.view.ViewGroup
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.Button
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.WebViewCompat
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ShellInstrumentedTest {
    @Test fun installedApplicationHasIsolatedIdentityAndRealJsonParser() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("tech.trackium.lite", context.packageName)
        assertEquals(0, context.applicationInfo.flags and ApplicationInfo.FLAG_ALLOW_BACKUP)
        val body = """{"format":"trackium-device-support-range-v1","observations":[]}"""
        assertEquals(body, JsonExport.parse(body)?.bytes?.toString(Charsets.UTF_8))
        assertNull(JsonExport.parse("""{"proof":{},"records":[]} trailing"""))
        assertFalse(TrustedOrigin.isWorkspace("${TrustedOrigin.ORIGIN}/app/core"))
    }

    @Test fun offlineShellKeepsSecureSettingsAndSurvivesRotation() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val arguments = InstrumentationRegistry.getArguments()
        assertEquals("true", arguments.getString("offlineEmulator"))
        assertTrue(android.os.Build.HARDWARE in setOf("ranchu", "goldfish"))
        // Launch only inside the explicitly offline emulator configured by the test job.
        fun setting(name: String): String = android.os.ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("settings get global " + name)
        ).bufferedReader().use { it.readText().trim() }
        assertEquals("Disable emulator networking before this suite", "1", setting("airplane_mode_on"))
        assertEquals("Disable Wi-Fi before this suite", "0", setting("wifi_on"))
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                val root = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
                val view = root.getChildAt(0) as WebView
                assertFalse(view.settings.allowFileAccess)
                assertFalse(view.settings.allowContentAccess)
                assertFalse(view.settings.javaScriptCanOpenWindowsAutomatically)
                assertFalse(view.settings.supportMultipleWindows())
                assertEquals(WebSettings.MIXED_CONTENT_NEVER_ALLOW, view.settings.mixedContentMode)
                assertFalse(android.webkit.CookieManager.getInstance().acceptThirdPartyCookies(view))
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            }
            fun awaitOffline(expectBrowser: Boolean) {
                for (attempt in 0 until 80) {
                    var ready = false
                    scenario.onActivity { activity ->
                        val container = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
                        val overlay = container.getChildAt(container.childCount - 1) as ViewGroup
                        val view = container.getChildAt(0) as? WebView
                        ready = overlay.isShown && (overlay.getChildAt(2) as Button).text == "Retry connection" &&
                            (view != null) == expectBrowser
                        if (ready && view != null) assertFalse(view.isShown)
                    }
                    if (ready) return
                    Thread.sleep(250)
                }
                fail("Offline retry UI did not appear")
            }

            awaitOffline(expectBrowser = true)
            scenario.onActivity { activity ->
                assertEquals(android.content.res.Configuration.ORIENTATION_LANDSCAPE,
                    activity.resources.configuration.orientation)
            }
            scenario.moveToState(Lifecycle.State.CREATED)
            scenario.moveToState(Lifecycle.State.RESUMED)
            scenario.moveToState(Lifecycle.State.CREATED)
            scenario.moveToState(Lifecycle.State.RESUMED)
            awaitOffline(expectBrowser = true)
            scenario.recreate()
            awaitOffline(expectBrowser = true)
            scenario.onActivity { activity ->
                val container = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
                val view = container.getChildAt(0) as WebView
                val renderer = requireNotNull(WebViewCompat.getWebViewRenderProcess(view))
                assertTrue(renderer.terminate())
            }
            awaitOffline(expectBrowser = false)
            scenario.onActivity { activity ->
                val container = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
                val overlay = container.getChildAt(container.childCount - 1) as ViewGroup
                overlay.getChildAt(2).performClick()
            }
            awaitOffline(expectBrowser = true)
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
            for (attempt in 0 until 40) {
                if (scenario.state == Lifecycle.State.DESTROYED) return
                Thread.sleep(250)
            }
            fail("System Back did not finish the offline root")
        }
    }
}
