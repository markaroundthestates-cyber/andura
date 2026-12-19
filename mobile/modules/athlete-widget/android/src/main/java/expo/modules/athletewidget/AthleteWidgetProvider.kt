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
    if (intent.action == AthleteWidget.ACTION_DAY_CHANGED) {
      AthleteWidget.updateAll(ctx)
      return
    }
    super.onReceive(ctx, intent)
  }
}
