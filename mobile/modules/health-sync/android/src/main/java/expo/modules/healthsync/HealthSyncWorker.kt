package expo.modules.healthsync

import android.content.Context
import android.os.SystemClock
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Runs the JS import as a headless task. Both halves matter: the worker keeps the
 * process alive (with network) until the JS is done, and the active headless task is
 * what lets React Native fire JS timers while no screen is resumed.
 */
class HealthSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.Main) {
    val started = SystemClock.elapsedRealtime()
    val react = withTimeoutOrNull(START_TIMEOUT_MS) { reactContext() }
    if (react == null) {
      Log.w(NAME, "React did not start")
      return@withContext Result.retry()
    }
    // On screen: the app imports by itself on every open.
    if (react.lifecycleState == LifecycleState.RESUMED) {
      Log.i(NAME, "skipped, app on screen")
      return@withContext Result.success()
    }
    val done = CompletableDeferred<Unit>()
    running = done
    val tasks = HeadlessJsTaskContext.getInstance(react)
    val id = tasks.startTask(HeadlessJsTaskConfig(NAME, Arguments.createMap(), 0, true))
    try {
      val finished = withTimeoutOrNull(RUN_TIMEOUT_MS) { done.await() } != null
      Log.i(NAME, "${if (finished) "finished" else "timed out"} in ${SystemClock.elapsedRealtime() - started} ms")
    } finally {
      // Also when timed out or stopped by the OS: do not leave JS timers running.
      tasks.finishTask(id)
    }
    Result.success()
  }

  private suspend fun reactContext(): ReactContext {
    val host = checkNotNull((applicationContext as ReactApplication).reactHost)
    if (host.currentReactContext == null) host.start()
    while (true) {
      host.currentReactContext?.takeIf { it.hasActiveReactInstance() }?.let { return it }
      delay(POLL_MS)
    }
  }

  companion object {
    /** Also the headless task key registered in mobile/lib/backgroundHealth.ts. */
    const val NAME = "andura-health-sync"
    @Volatile private var running: CompletableDeferred<Unit>? = null

    /**
     * The JS says it is done. React Native's own signal (HeadlessJsTaskSupport) is not in
     * the new architecture's core package in 0.76, so it never arrives there.
     */
    fun finish() {
      running?.complete(Unit)
    }

    private const val POLL_MS = 100L
    private const val START_TIMEOUT_MS = 60_000L
    // Under the 10 minutes Android allows a job.
    private const val RUN_TIMEOUT_MS = 8 * 60_000L
  }
}
