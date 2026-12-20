package expo.modules.athletewidget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.graphics.Typeface
import androidx.core.graphics.PathParser
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Crimson Athlete (Astra's "Cinematic" design) drawn into ONE bitmap at the size the
 * launcher reports. The plate is drawn at that real size (plate.svg colours, uniform
 * corner radius, never stretched); the content is laid out in a 670x408 design space
 * and scaled uniformly. All text is drawn here with Barlow Condensed Bold Italic, so
 * the launcher's font support does not matter. Software canvas: blur glows work.
 */
object AthleteRenderer {
  const val DESIGN_W = 670f
  const val DESIGN_H = 408f

  // Layout (design units). The tap-zone weights in athlete_widget.xml follow these.
  private const val RING_CX = 150f
  private const val RING_CY = 182f
  // eclipse.png is Astra's 2x render (580 px, neutral band centred at r 194, ~25 px wide)
  // drawn at the logical 290 x 290: the ring sits at r 97, under the 12-unit arc.
  private const val ECLIPSE_K = 0.95f
  private const val SEP_X = 318f // 47.5% of 670
  private const val STATS_SEP_Y = 284f // ~70% of 408
  private const val TITLE_L = 332f
  private const val TITLE_R = 636f
  private const val BAR_L = 42f
  private const val BAR_R = 572f
  private const val BAR_T = 340f
  private const val BAR_H = 16f

  private const val CREAM = 0xFFF2EBED.toInt()
  private const val RED = 0xFFFF263D.toInt()
  private const val ACTIVE = 0xFFE51B36.toInt()
  private const val ACCENT = 0xFFB3122D.toInt()

  // Astra's svg/ icons (24-unit, stroke 1.5, round caps).
  private const val ICON_PULSE = "M2 12H6L9 4L13 20L16 9L18 12H22"
  private const val ICON_WEIGHT = "M8.8 9C7 6 8.3 2 12 2S17 6 15.2 9M6 9Q12 7 18 9L21 19Q21.5 22 18 22H6Q2.5 22 3 19Z"
  private const val ICON_FLAME = "M12 2C13 8 5 9 5 15A7 7 0 0 0 19 15Q19 11 16 8L15 11Q16 6 12 2ZM12 13Q6 21 12 22Q18 21 12 13Z"

  @Volatile private var typeface: Typeface? = null
  @Volatile private var eclipse: Bitmap? = null

  private fun face(ctx: Context): Typeface =
    typeface ?: try {
      Typeface.createFromAsset(ctx.assets, "fonts/BarlowCondensed-BoldItalic.ttf")
    } catch (_: Exception) {
      Typeface.create(Typeface.DEFAULT, Typeface.BOLD_ITALIC)
    }.also { typeface = it }

  private fun eclipse(ctx: Context): Bitmap? =
    eclipse ?: try {
      BitmapFactory.decodeResource(ctx.resources, R.drawable.athlete_eclipse, BitmapFactory.Options().apply { inScaled = false })
    } catch (_: Exception) {
      null
    }?.also { eclipse = it }

  /**
   * @param minTextPx the smallest text size allowed on screen (10 dp in px).
   */
  fun render(ctx: Context, snap: AthleteSnapshot, width: Int, height: Int, minTextPx: Float): Bitmap {
    val w = max(width, 1)
    val h = max(height, 1)
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val s = min(w / DESIGN_W, h / DESIGN_H)
    val ox = (w - DESIGN_W * s) / 2f
    val oy = (h - DESIGN_H * s) / 2f
    drawPlate(c, w.toFloat(), h.toFloat(), s, ox + RING_CX * s, oy + RING_CY * s)
    c.save()
    c.translate(ox, oy)
    c.scale(s, s)
    val tf = face(ctx)
    val minText = minTextPx / s // design units
    drawHeader(c, tf, snap, minText)
    drawReadiness(c, tf, ctx, snap)
    drawSeparators(c)
    drawWorkout(c, tf, snap, minText)
    drawStats(c, tf, snap, minText)
    c.restore()
    return bmp
  }

  // ── plate ────────────────────────────────────────────────────────────────

  private fun drawPlate(c: Canvas, w: Float, h: Float, s: Float, hazeX: Float, hazeY: Float) {
    val inset = 6f * s
    val rect = RectF(inset, inset, w - inset, h - inset)
    val r = 35f * s
    val shape = Path().apply { addRoundRect(rect, r, r, Path.Direction.CW) }

    // Crimson glow around the border (the "incandescent" edge of the reference).
    c.drawRoundRect(rect, r, r, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 3f * s
      color = 0x8CE51B36.toInt()
      maskFilter = BlurMaskFilter(7f * s, BlurMaskFilter.Blur.OUTER)
    })

    // plate.svg fill: diagonal #33090e -> #0e0406 -> #310509 at 92%.
    c.drawPath(shape, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      shader = LinearGradient(
        rect.left, rect.top, rect.right, rect.bottom,
        intArrayOf(0xEB33090E.toInt(), 0xEB0E0406.toInt(), 0xEB310509.toInt()),
        floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP,
      )
    })

    c.save()
    c.clipPath(shape)
    // Red haze behind the eclipse and a dimmer one low right (reference's smoke).
    c.drawRect(rect, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      shader = RadialGradient(hazeX, hazeY, 260f * s, intArrayOf(0x5C7A0F1C, 0x00000000), floatArrayOf(0f, 1f), Shader.TileMode.CLAMP)
    })
    c.drawRect(rect, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      shader = RadialGradient(rect.right - 60f * s, rect.bottom, 300f * s, intArrayOf(0x3D5A0A14, 0x00000000), floatArrayOf(0f, 1f), Shader.TileMode.CLAMP)
    })
    // Glass sheen along the top edge.
    c.drawRect(rect.left, rect.top, rect.right, rect.top + 46f * s, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      shader = LinearGradient(0f, rect.top, 0f, rect.top + 46f * s, 0x16FFFFFF, 0x00FFFFFF, Shader.TileMode.CLAMP)
    })
    c.restore()

    // plate.svg stroke: horizontal crimson -> peach -> crimson, 1.5.
    c.drawRoundRect(rect, r, r, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 1.5f * s
      shader = LinearGradient(
        rect.left, 0f, rect.right, 0f,
        intArrayOf(0xFFD21B2B.toInt(), 0xFFFFAB89.toInt(), 0xFFA31224.toInt(), 0xFFFF5547.toInt(), 0xFFB01629.toInt()),
        floatArrayOf(0f, 0.27f, 0.47f, 0.84f, 1f), Shader.TileMode.CLAMP,
      )
    })
  }

  // ── header ───────────────────────────────────────────────────────────────

  private fun drawHeader(c: Canvas, tf: Typeface, snap: AthleteSnapshot, minText: Float) {
    val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 1.8f
      color = withAlpha(CREAM, 0xE6)
    }
    c.drawCircle(52f, 42f, 18f, ring)
    drawIcon(c, ICON_PULSE, 52f - 11f, 42f - 11f, 22f, withAlpha(CREAM, 0xF2), 1.9f)

    val brand = textPaint(tf, 32f, CREAM).apply { letterSpacing = 0.02f }
    c.drawText("ANDURA", 80f, 53f, brand)
    val brandEnd = 80f + brand.measureText("ANDURA")

    val feed = textPaint(tf, max(20f, minText), withAlpha(CREAM, 0xEB)).apply {
      letterSpacing = 0.06f
      textAlign = Paint.Align.RIGHT
    }
    val feedText = snap.labels.feed.uppercase()
    c.drawText(feedText, 640f, 50f, feed)
    val feedStart = 640f - feed.measureText(feedText)

    val l = brandEnd + 26f
    val r = feedStart - 26f
    if (r - l > 20f) {
      c.drawLine(l, 42f, r, 42f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
        strokeWidth = 1f
        shader = LinearGradient(l, 0f, r, 0f, intArrayOf(0x00B3122D, 0xB3B3122D.toInt(), 0x33B3122D), null, Shader.TileMode.CLAMP)
      })
    }
  }

  // ── readiness ────────────────────────────────────────────────────────────

  private fun drawReadiness(c: Canvas, tf: Typeface, ctx: Context, snap: AthleteSnapshot) {
    val ringR = 97f * ECLIPSE_K
    eclipse(ctx)?.let { e ->
      val half = 145f * ECLIPSE_K
      c.drawBitmap(e, null, RectF(RING_CX - half, RING_CY - half, RING_CX + half, RING_CY + half), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    }
    // Track: the unfilled part of the ring, in the eclipse band's own neutral (#40090F),
    // so it matches the art exactly (and still reads if the bitmap failed to load).
    c.drawCircle(RING_CX, RING_CY, ringR, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 12f
      color = 0xFF40090F.toInt()
    })
    val score = snap.readiness
    if (score != null && score > 0) {
      val sweep = 360f * score / 100f
      val box = RectF(RING_CX - ringR, RING_CY - ringR, RING_CX + ringR, RING_CY + ringR)
      val f = sweep / 360f
      val grad = SweepGradient(
        RING_CX, RING_CY,
        intArrayOf(0xFF9E0F24.toInt(), RED, 0xFFFF7A68.toInt(), 0xFFFF7A68.toInt()),
        floatArrayOf(0f, f * 0.65f, f, 1f),
      ).apply { setLocalMatrix(Matrix().apply { setRotate(-90f, RING_CX, RING_CY) }) }
      val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 16f
        strokeCap = Paint.Cap.ROUND
        color = 0xA6FF263D.toInt()
        maskFilter = BlurMaskFilter(10f, BlurMaskFilter.Blur.NORMAL)
      }
      val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 12f
        strokeCap = Paint.Cap.ROUND
        shader = grad
      }
      if (score >= 100) {
        c.drawCircle(RING_CX, RING_CY, ringR, glow)
        c.drawCircle(RING_CX, RING_CY, ringR, arc)
      } else {
        c.drawArc(box, -90f, sweep, false, glow)
        c.drawArc(box, -90f, sweep, false, arc)
        // Hot tip at the head of the arc.
        val a = Math.toRadians((sweep - 90f).toDouble())
        val hx = RING_CX + ringR * cos(a).toFloat()
        val hy = RING_CY + ringR * sin(a).toFloat()
        c.drawCircle(hx, hy, 5f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = 0xCCFFD2C4.toInt()
          maskFilter = BlurMaskFilter(4f, BlurMaskFilter.Blur.NORMAL)
        })
      }
    }
    val num = textPaint(tf, 88f, CREAM).apply { textAlign = Paint.Align.CENTER }
    c.drawText(score?.toString() ?: AthleteSnapshot.DASH, RING_CX, RING_CY + 21f, num)
    val label = textPaint(tf, 22f, CREAM).apply {
      textAlign = Paint.Align.CENTER
      letterSpacing = 0.02f
    }
    c.drawText(fit(snap.labels.readiness.uppercase(), label, 150f), RING_CX, RING_CY + 54f, label)
  }

  // ── separators ───────────────────────────────────────────────────────────

  private fun drawSeparators(c: Canvas) {
    c.drawLine(SEP_X, 92f, SEP_X, 268f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      strokeWidth = 1.2f
      shader = LinearGradient(0f, 92f, 0f, 268f, intArrayOf(0x00B3122D, 0xB3B3122D.toInt(), 0x00B3122D), null, Shader.TileMode.CLAMP)
    })
    c.drawLine(40f, STATS_SEP_Y, 630f, STATS_SEP_Y, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      strokeWidth = 1f
      shader = LinearGradient(40f, 0f, 630f, 0f, intArrayOf(0x00B3122D, 0xA6B3122D.toInt(), 0x00B3122D), null, Shader.TileMode.CLAMP)
    })
  }

  // ── workout ──────────────────────────────────────────────────────────────

  private fun drawWorkout(c: Canvas, tf: Typeface, snap: AthleteSnapshot, minText: Float) {
    val cx = (TITLE_L + TITLE_R) / 2f
    val maxW = TITLE_R - TITLE_L
    val (title, sub, subColor) = when (snap.workoutState) {
      "rest" -> Triple(snap.labels.rest, snap.labels.restSub, withAlpha(CREAM, 0xE6))
      "done" -> Triple(snap.workoutTitle ?: AthleteSnapshot.DASH, snap.labels.done, withAlpha(CREAM, 0xE6))
      "active" -> Triple(snap.workoutTitle ?: AthleteSnapshot.DASH, snap.labels.active, ACTIVE)
      "planned" -> Triple(snap.workoutTitle ?: AthleteSnapshot.DASH, snap.workoutSub, CREAM)
      else -> Triple(AthleteSnapshot.DASH, null, CREAM)
    }
    val t = title.uppercase()
    val tp = textPaint(tf, 92f, RED).apply {
      textAlign = Paint.Align.CENTER
      setShadowLayer(12f, 0f, 0f, 0x99FF263D.toInt())
    }
    // Long titles ("SHOULDERS AND ARMS") shrink before they would be cut.
    shrinkToFit(t, tp, maxW, 34f)
    val tText = fit(t, tp, maxW)
    val baseline = if (sub == null) 214f else 198f
    val fm = tp.fontMetrics
    tp.shader = LinearGradient(0f, baseline + fm.ascent * 0.75f, 0f, baseline, 0xFFFF4A5C.toInt(), 0xFFD3122A.toInt(), Shader.TileMode.CLAMP)
    c.drawText(tText, cx, baseline, tp)

    if (sub != null) {
      val sp = textPaint(tf, 30f, subColor).apply { textAlign = Paint.Align.CENTER }
      shrinkToFit(sub, sp, maxW, max(22f, minText))
      if (sp.measureText(sub) <= maxW) {
        c.drawText(sub, cx, 242f, sp)
      } else {
        val (a, b) = splitTwo(sub)
        c.drawText(fit(a, sp, maxW), cx, 236f, sp)
        c.drawText(fit(b, sp, maxW), cx, 262f, sp)
      }
    }
  }

  // ── stats + bar ──────────────────────────────────────────────────────────

  private fun drawStats(c: Canvas, tf: Typeface, snap: AthleteSnapshot, minText: Float) {
    val base = 322f
    val iconColor = withAlpha(CREAM, 0xD9)
    // Weight (left).
    val wp = textPaint(tf, 30f, CREAM)
    val wText = "${snap.weightKg?.let { snap.formatKg(it) } ?: AthleteSnapshot.DASH} ${snap.labels.kg}"
    val wW = 24f + 10f + wp.measureText(wText)
    val wx = 150f - wW / 2f
    drawIcon(c, ICON_WEIGHT, wx, base - 23f, 24f, iconColor, 1.7f)
    c.drawText(wText, wx + 34f, base, wp)

    c.drawLine(262f, 298f, 262f, 328f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      strokeWidth = 1.2f
      color = 0x99B3122D.toInt()
    })

    // Calories (right).
    val cal = snap.calories()
    val kp = textPaint(tf, 30f, CREAM)
    shrinkToFit(cal.line, kp, 330f, 22f)
    val kW = 24f + 10f + kp.measureText(cal.line)
    val kx = 452f - kW / 2f
    drawIcon(c, ICON_FLAME, kx, base - 23f, 24f, iconColor, 1.7f)
    c.drawText(cal.line, kx + 34f, base, kp)

    // Bar.
    val track = RectF(BAR_L, BAR_T, BAR_R, BAR_T + BAR_H)
    val rr = BAR_H / 2f
    c.drawRoundRect(track, rr, rr, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF2A070D.toInt() })
    c.drawRoundRect(track, rr, rr, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 1f
      color = 0x995A0F19.toInt()
    })
    if (cal.fill > 0f) {
      val fw = max((BAR_R - BAR_L) * cal.fill, BAR_H)
      val fillRect = RectF(BAR_L, BAR_T, BAR_L + fw, BAR_T + BAR_H)
      c.drawRoundRect(fillRect, rr, rr, Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0x99FF263D.toInt()
        maskFilter = BlurMaskFilter(7f, BlurMaskFilter.Blur.NORMAL)
      })
      c.drawRoundRect(fillRect, rr, rr, Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(BAR_L, 0f, BAR_L + fw, 0f, intArrayOf(ACCENT, RED, 0xFFFF5A5F.toInt()), floatArrayOf(0f, 0.7f, 1f), Shader.TileMode.CLAMP)
      })
      // Gloss on the upper half.
      c.drawRoundRect(RectF(BAR_L + 3f, BAR_T + 2f, BAR_L + fw - 3f, BAR_T + BAR_H / 2f), rr / 2f, rr / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0x33FFFFFF
      })
    }
    val pp = textPaint(tf, 28f, if (cal.over) RED else CREAM).apply { textAlign = Paint.Align.RIGHT }
    c.drawText(cal.percent, 632f, BAR_T + BAR_H, pp)

    val rp = textPaint(tf, max(20f, minText), if (cal.over) RED else withAlpha(CREAM, 0xE0)).apply { textAlign = Paint.Align.CENTER }
    c.drawText(fit(cal.remaining, rp, BAR_R - BAR_L), (BAR_L + BAR_R) / 2f, 390f, rp)
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  private fun textPaint(tf: Typeface, size: Float, color: Int) = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
    typeface = tf
    textSize = size
    this.color = color
  }

  private fun withAlpha(color: Int, alpha: Int) = (color and 0x00FFFFFF) or (alpha shl 24)

  /** Lower the text size until [text] fits [maxW], not below [minSize]. */
  private fun shrinkToFit(text: String, p: Paint, maxW: Float, minSize: Float) {
    while (p.measureText(text) > maxW && p.textSize > minSize) p.textSize = max(minSize, p.textSize - 2f)
  }

  /** [text] cut with an ellipsis so it fits [maxW]. */
  private fun fit(text: String, p: Paint, maxW: Float): String {
    if (p.measureText(text) <= maxW) return text
    var end = text.length
    while (end > 1 && p.measureText(text.substring(0, end) + "…") > maxW) end--
    return text.substring(0, end).trimEnd() + "…"
  }

  /** Two lines, split at " & " or the middle space. */
  private fun splitTwo(text: String): Pair<String, String> {
    val amp = text.indexOf(" & ")
    if (amp > 0) return text.substring(0, amp) to text.substring(amp + 1)
    val mid = text.length / 2
    val sp = text.lastIndexOf(' ', mid).takeIf { it > 0 } ?: text.indexOf(' ', mid)
    return if (sp > 0) text.substring(0, sp) to text.substring(sp + 1) else text to ""
  }

  private fun drawIcon(c: Canvas, data: String, x: Float, y: Float, size: Float, color: Int, stroke: Float) {
    val path = try { PathParser.createPathFromPathData(data) } catch (_: Exception) { return }
    c.save()
    c.translate(x, y)
    val k = size / 24f
    c.scale(k, k)
    c.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = stroke / k
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      this.color = color
    })
    c.restore()
  }
}
