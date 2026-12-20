package expo.modules.athletewidget

import org.json.JSONObject
import java.text.NumberFormat
import java.util.Calendar
import java.util.Locale

/**
 * What the widget shows, written by the app (mobile/lib/athleteWidget.ts) as JSON.
 * The widget never computes anything: it only formats these values. Day-bound values
 * (readiness, workout, calories) belong to [date]; when the phone's day is past it
 * they render as "—" instead of passing yesterday off as today. The last weight is
 * "the last weight", so it stays.
 */
data class AthleteSnapshot(
  val date: String?,
  val lang: String,
  val readiness: Int?,
  val workoutState: String, // planned | active | done | rest | unknown
  val workoutTitle: String?,
  val workoutSub: String?,
  val weightKg: Double?,
  val kcalConsumed: Int?,
  val kcalTarget: Int?,
  val labels: Labels,
) {
  data class Labels(
    val readiness: String,
    val feed: String,
    val rest: String,
    val restSub: String,
    val done: String,
    val active: String,
    val remaining: String, // "{n} kcal remaining"
    val over: String, // "{n} kcal over"
    val overShort: String, // "over"
    val kcal: String,
    val kg: String,
  )

  companion object {
    const val DASH = "—"

    val DEFAULT_LABELS = Labels(
      readiness = "READINESS",
      feed = "ATHLETE FEED",
      rest = "REST DAY",
      restSub = "Recovery",
      done = "Done",
      active = "In session",
      remaining = "{n} kcal remaining",
      over = "{n} kcal over",
      overShort = "over",
      kcal = "kcal",
      kg = "kg",
    )

    /** Signed out / never written: the plate with dashes. */
    val EMPTY = AthleteSnapshot(null, "en", null, "unknown", null, null, null, null, null, DEFAULT_LABELS)

    fun parse(json: String?): AthleteSnapshot {
      if (json.isNullOrBlank()) return EMPTY
      return try {
        val o = JSONObject(json)
        val l = o.optJSONObject("labels")
        fun lab(key: String, def: String) = l?.optString(key)?.takeIf { it.isNotBlank() } ?: def
        val d = DEFAULT_LABELS
        val w = o.optJSONObject("workout")
        val k = o.optJSONObject("kcal")
        AthleteSnapshot(
          date = o.optString("date").takeIf { it.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) },
          lang = o.optString("lang").ifBlank { "en" },
          readiness = o.optNumberOrNull("readiness")?.let { Math.round(it).toInt().coerceIn(0, 100) },
          workoutState = w?.optString("state")?.ifBlank { null } ?: "unknown",
          workoutTitle = w?.optString("title")?.takeIf { it.isNotBlank() },
          workoutSub = w?.optString("sub")?.takeIf { it.isNotBlank() },
          weightKg = o.optJSONObject("weight")?.optNumberOrNull("kg")?.takeIf { it > 0 },
          kcalConsumed = k?.optNumberOrNull("consumed")?.takeIf { it >= 0 }?.let { Math.round(it).toInt() },
          kcalTarget = k?.optNumberOrNull("target")?.takeIf { it >= 0 }?.let { Math.round(it).toInt() },
          labels = Labels(
            readiness = lab("readiness", d.readiness),
            feed = lab("feed", d.feed),
            rest = lab("rest", d.rest),
            restSub = lab("restSub", d.restSub),
            done = lab("done", d.done),
            active = lab("active", d.active),
            remaining = lab("remaining", d.remaining),
            over = lab("over", d.over),
            overShort = lab("overShort", d.overShort),
            kcal = lab("kcal", d.kcal),
            kg = lab("kg", d.kg),
          ),
        )
      } catch (_: Exception) {
        EMPTY
      }
    }

    /** The phone's local date as YYYY-MM-DD (the app's tod() format). */
    fun todayIso(c: Calendar = Calendar.getInstance()): String =
      String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))

    private fun JSONObject.optNumberOrNull(key: String): Double? {
      if (!has(key) || isNull(key)) return null
      val v = opt(key)
      val n = when (v) {
        is Number -> v.toDouble()
        else -> return null
      }
      return if (n.isFinite()) n else null
    }
  }

  /** The values of [date] only when it is the phone's today. */
  fun forToday(today: String = todayIso()): AthleteSnapshot {
    if (date != null && date == today) return this
    return copy(readiness = null, workoutState = "unknown", workoutTitle = null, workoutSub = null, kcalConsumed = null, kcalTarget = null)
  }

  private val locale: Locale get() = if (lang.startsWith("ro")) Locale("ro", "RO") else Locale.US

  fun formatInt(n: Int): String = NumberFormat.getIntegerInstance(locale).format(n)

  fun formatKg(kg: Double): String {
    val f = NumberFormat.getNumberInstance(locale)
    f.minimumFractionDigits = 1
    f.maximumFractionDigits = 1
    return f.format(kg)
  }

  /** Calorie line, bar fill (0..1), percent text, remaining line. No division by zero. */
  data class Calories(val line: String, val fill: Float, val percent: String, val remaining: String, val over: Boolean)

  fun calories(): Calories {
    val c = kcalConsumed
    val t = kcalTarget
    val line = "${c?.let { formatInt(it) } ?: DASH} / ${t?.let { formatInt(it) } ?: DASH} ${labels.kcal}"
    if (c == null || t == null || t <= 0) {
      return Calories(line, 0f, DASH, labels.remaining.replace("{n}", DASH), false)
    }
    if (c > t) {
      return Calories(line, 1f, labels.overShort, labels.over.replace("{n}", formatInt(c - t)), true)
    }
    val ratio = c.toFloat() / t.toFloat()
    val pct = Math.round(ratio * 100f).coerceIn(0, 100)
    return Calories(line, ratio.coerceIn(0f, 1f), "$pct%", labels.remaining.replace("{n}", formatInt(t - c)), false)
  }
}
