package expo.modules.athletewidget

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS bridge: the app hands over a ready snapshot; the widget redraws if placed. */
class AthleteWidgetModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AthleteWidget")

    // Off the JS thread (AsyncFunction): the bitmap is drawn here when a widget exists.
    AsyncFunction("setSnapshot") { json: String ->
      AthleteWidget.saveSnapshot(context, json)
      AthleteWidget.updateAll(context)
    }

    AsyncFunction("clear") {
      AthleteWidget.saveSnapshot(context, null)
      AthleteWidget.updateAll(context)
    }

    // The snapshot the widget draws (a fresh JS runtime checks its day/account).
    Function("getSnapshot") {
      AthleteWidget.readSnapshot(context)
    }

    // Debug only (widget-test route): dump the current drawing as a PNG.
    AsyncFunction("debugDump") { name: String ->
      AthleteWidget.debugDump(context, name)
    }

    // At app start: re-arm the midnight redraw (lost on a force-stop).
    AsyncFunction("ensureMidnight") {
      AthleteWidget.ensureMidnight(context)
    }

    Function("isPlaced") {
      AthleteWidget.ids(context).isNotEmpty()
    }
  }
}
