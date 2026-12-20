package expo.modules.healthsync

import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.TimeUnit

/** JS bridge: schedules the periodic background import (survives app close and reboot). */
class HealthSyncModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HealthSync")

    // Idempotent: UPDATE keeps the running period instead of starting it over.
    AsyncFunction("schedule") { intervalMinutes: Int ->
      val context = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
      val request = PeriodicWorkRequestBuilder<HealthSyncWorker>(intervalMinutes.toLong(), TimeUnit.MINUTES)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .build()
      WorkManager.getInstance(context)
        .enqueueUniquePeriodicWork(HealthSyncWorker.NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
      Unit
    }

    Function("finish") {
      HealthSyncWorker.finish()
    }
  }
}
