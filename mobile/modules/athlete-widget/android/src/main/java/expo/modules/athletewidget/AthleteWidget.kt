package expo.modules.athletewidget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.widget.RemoteViews
import java.io.File
import java.io.FileOutputStream
import java.util.Calendar

/**
 * Snapshot store + redraw. Everything here runs only on an event (the app wrote new
 * data, the launcher asked for an update/resize, local midnight); nothing polls and
 * nothing keeps running. With no widget on the home screen a snapshot write is just
 * a SharedPreferences put.
 */
object AthleteWidget {
  private const val TAG = "AthleteWidget"
  private const val PREFS = "andura_athlete_widget"
  private const val KEY_SNAPSHOT = "snapshot"
  const val ACTION_DAY_CHANGED = "app.andura.mobile.athletewidget.DAY_CHANGED"

  // Fallback when the launcher reports no size: 5x2 on the A13 grid.
  private const val FALLBACK_W_DP = 357
  private const val FALLBACK_H_DP = 217
  private const val MIN_TEXT_DP = 10f
  // Cap the bitmap (resized/tablet launchers): ~1.3 MP is well inside RemoteViews limits.
  private const val MAX_PIXELS = 1_300_000

  fun saveSnapshot(ctx: Context, json: String?) {
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (json == null) prefs.edit().remove(KEY_SNAPSHOT).apply() else prefs.edit().putString(KEY_SNAPSHOT, json).apply()
  }

  fun readSnapshot(ctx: Context): String? = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SNAPSHOT, null)

  fun ids(ctx: Context): IntArray =
    AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, AthleteWidgetProvider::class.java))

  // Synchronized: the launcher's draws (main thread) and the app's snapshot writes
  // (module queue) must not interleave, or a draw of the old snapshot could land last.
  @Synchronized
  fun updateAll(ctx: Context) {
    val ids = ids(ctx)
    if (ids.isEmpty()) {
      cancelMidnight(ctx)
      return
    }
    val mgr = AppWidgetManager.getInstance(ctx)
    for (id in ids) update(ctx, mgr, id)
  }

  @Synchronized
  fun update(ctx: Context, mgr: AppWidgetManager, id: Int) {
    try {
      val snap = AthleteSnapshot.parse(readSnapshot(ctx)).forToday()
      val options = mgr.getAppWidgetOptions(id)
      val (w, h) = sizePx(ctx, options)
      val density = ctx.resources.displayMetrics.density
      val bmp = AthleteRenderer.render(ctx, snap, w, h, MIN_TEXT_DP * density)
      val views = RemoteViews(ctx.packageName, R.layout.athlete_widget)
      views.setImageViewBitmap(R.id.athlete_image, bmp)
      views.setContentDescription(R.id.athlete_image, describe(snap))
      // The drawing is letterboxed to its 670x408 design inside the frame: inset the tap
      // zones by the same margins so each zone stays over what it opens at any size.
      val (insetX, insetY) = contentInsetPx(ctx, options)
      views.setViewPadding(R.id.athlete_zones, insetX, insetY, insetX, insetY)
      views.setOnClickPendingIntent(R.id.athlete_tap_readiness, link(ctx, 1, "andura:///app/antrenor"))
      val workoutTarget = if (snap.workoutState == "planned") "andura:///app/antrenor/workout-preview" else "andura:///app/antrenor"
      views.setOnClickPendingIntent(R.id.athlete_tap_workout, link(ctx, 2, workoutTarget))
      views.setOnClickPendingIntent(R.id.athlete_tap_weight, link(ctx, 3, "andura:///app/progres/weight-log-list"))
      views.setOnClickPendingIntent(R.id.athlete_tap_calories, link(ctx, 4, "andura:///app/progres?zone=azi"))
      mgr.updateAppWidget(id, views)
    } catch (e: Exception) {
      Log.w(TAG, "draw failed", e)
    }
    scheduleMidnight(ctx)
  }

  /**
   * Debug only (widget-test route): the bitmap the first placed widget would draw right
   * now, saved as a PNG in the app's external files dir so it can be pulled with adb.
   */
  fun debugDump(ctx: Context, name: String): String? {
    val id = ids(ctx).firstOrNull()
    val (w, h) = sizePx(ctx, id?.let { AppWidgetManager.getInstance(ctx).getAppWidgetOptions(it) })
    val snap = AthleteSnapshot.parse(readSnapshot(ctx)).forToday()
    val bmp = AthleteRenderer.render(ctx, snap, w, h, MIN_TEXT_DP * ctx.resources.displayMetrics.density)
    val dir = ctx.getExternalFilesDir(null) ?: return null
    val safe = name.replace(Regex("[^A-Za-z0-9_-]"), "_")
    val f = File(dir, "athlete-$safe.png")
    FileOutputStream(f).use { bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    return "${f.absolutePath} ${w}x${h}"
  }

  /** The launcher's portrait size for this widget, in dp. */
  private fun sizeDp(options: Bundle?): Pair<Int, Int> {
    val wDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) ?: 0
    val hDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) ?: 0
    return if (wDp <= 0 || hDp <= 0) Pair(FALLBACK_W_DP, FALLBACK_H_DP) else Pair(wDp, hDp)
  }

  /** Margins (view px) around the letterboxed design: AthleteRenderer's ox/oy at view size. */
  private fun contentInsetPx(ctx: Context, options: Bundle?): Pair<Int, Int> {
    val density = ctx.resources.displayMetrics.density
    val (wDp, hDp) = sizeDp(options)
    val w = wDp * density
    val h = hDp * density
    val s = Math.min(w / AthleteRenderer.DESIGN_W, h / AthleteRenderer.DESIGN_H)
    return Pair(Math.round((w - AthleteRenderer.DESIGN_W * s) / 2f), Math.round((h - AthleteRenderer.DESIGN_H * s) / 2f))
  }

  /** The launcher's portrait size for this widget, in px, capped. */
  private fun sizePx(ctx: Context, options: Bundle?): Pair<Int, Int> {
    val density = ctx.resources.displayMetrics.density
    val (wDp, hDp) = sizeDp(options)
    var w = Math.round(wDp * density)
    var h = Math.round(hDp * density)
    val px = w.toLong() * h.toLong()
    if (px > MAX_PIXELS) {
      val k = Math.sqrt(MAX_PIXELS.toDouble() / px.toDouble())
      w = (w * k).toInt()
      h = (h * k).toInt()
    }
    return Pair(w, h)
  }

  private fun describe(s: AthleteSnapshot): String {
    val d = AthleteSnapshot.DASH
    val workout = when (s.workoutState) {
      "rest" -> s.labels.rest
      "done" -> "${s.workoutTitle ?: d}, ${s.labels.done}"
      "active" -> "${s.workoutTitle ?: d}, ${s.labels.active}"
      "planned" -> listOfNotNull(s.workoutTitle ?: d, s.workoutSub).joinToString(", ")
      else -> d
    }
    val cal = s.calories()
    val weight = s.weightKg?.let { "${s.formatKg(it)} ${s.labels.kg}" } ?: d
    return "Andura. ${s.labels.readiness} ${s.readiness ?: d}. $workout. $weight. ${cal.line}, ${cal.remaining}."
  }

  /** A deep link into the app (expo-router). Never starts a workout. */
  private fun link(ctx: Context, code: Int, uri: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
      setPackage(ctx.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun midnightIntent(ctx: Context): PendingIntent {
    val intent = Intent(ctx, AthleteWidgetProvider::class.java).setAction(ACTION_DAY_CHANGED)
    return PendingIntent.getBroadcast(ctx, 9, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /**
   * One-shot, non-wakeup alarm just after the next local midnight: yesterday's values
   * turn into "—". Non-wakeup = if the phone sleeps through midnight it is delivered
   * when the screen next turns on, so it never wakes the phone. Re-armed on each draw.
   */
  private fun scheduleMidnight(ctx: Context) {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val next = Calendar.getInstance().apply {
      add(Calendar.DAY_OF_YEAR, 1)
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 30)
      set(Calendar.MILLISECOND, 0)
    }
    try {
      am.set(AlarmManager.RTC, next.timeInMillis, midnightIntent(ctx))
    } catch (e: Exception) {
      Log.w(TAG, "midnight alarm", e)
    }
  }

  /**
   * The app started: make sure the midnight redraw is armed. A force-stop (or the OS
   * clearing the app's alarms) drops it, and on the same day nothing else would draw
   * and re-arm it, so yesterday's values could stay up as today's. Idempotent.
   */
  fun ensureMidnight(ctx: Context) {
    if (ids(ctx).isNotEmpty()) scheduleMidnight(ctx)
  }

  fun cancelMidnight(ctx: Context) {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    am.cancel(midnightIntent(ctx))
  }

}
