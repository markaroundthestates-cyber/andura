package expo.modules.athletewidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.os.Bundle

/** Crimson Athlete home-screen widget. Draws from the last snapshot; never runs JS. */
class AthleteWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) AthleteWidget.update(ctx, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, newOptions: Bundle) {
    AthleteWidget.update(ctx, mgr, id)
  }

  override fun onDisabled(ctx: Context) {
    AthleteWidget.cancelMidnight(ctx)
  }

  override fun onReceive(ctx: Context, intent: Intent) {
    // Midnight, or the clock / time zone moved (travel, manual change): the day the
    // widget shows may have changed, and the midnight alarm is re-armed in local time.
    if (intent.action == AthleteWidget.ACTION_DAY_CHANGED ||
      intent.action == Intent.ACTION_TIMEZONE_CHANGED ||
      intent.action == Intent.ACTION_TIME_CHANGED) {
      AthleteWidget.updateAll(ctx)
      return
    }
    super.onReceive(ctx, intent)
  }
}
