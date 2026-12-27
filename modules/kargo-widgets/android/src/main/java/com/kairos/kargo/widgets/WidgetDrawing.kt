package com.kairos.kargo.widgets

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import androidx.core.content.res.ResourcesCompat
import java.util.Calendar
import kotlin.math.min
import kotlin.math.roundToInt

// As mesmas cores de src/ui/theme.ts
private val CARD = Color.parseColor("#151515")
private val TEXT = Color.parseColor("#EDEDED")
private val TEXT2 = Color.parseColor("#B5B5B5")
private val GREY = Color.parseColor("#8A8A8A")
private val ACAI = Color.parseColor("#5B2A86")
private val LILAC = Color.parseColor("#D29BF5")

private val DAY_SHORT = listOf("seg", "ter", "qua", "qui", "sex", "sáb", "dom")
private val DAY_LETTER = listOf("S", "T", "Q", "Q", "S", "S", "D")
private val DAY_LONG = listOf("segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo")
private val MONTHS = listOf("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro")

private const val OPEN_APP = "abra o kargo"

/**
 * Desenha um widget do tamanho dado (em dp), igual à semana do Treinar e ao calendário do
 * Histórico: açaí com a letra do treino nos dias treinados e contorno lilás no dia de hoje.
 */
class WidgetDrawing(context: Context, private val days: TrainedDays?, private val today: Calendar, private val width: Float, private val height: Float) {
  val bitmap: Bitmap
  private val canvas: Canvas
  private val text = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = 2f
    color = LILAC
  }

  init {
    val density = context.resources.displayMetrics.density
    bitmap = Bitmap.createBitmap((width * density).roundToInt().coerceAtLeast(1), (height * density).roundToInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    canvas = Canvas(bitmap)
    canvas.scale(density, density)
    text.typeface = try {
      ResourcesCompat.getFont(context, R.font.space_grotesk_medium)
    } catch (_: RuntimeException) {
      Typeface.DEFAULT_BOLD
    }
  }

  fun week(): String {
    val monday = (today.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, -mondayIndex(today)) }
    val dates = (0..6).map { i -> (monday.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) } }
    val count = dates.sumOf { days?.on(it)?.count ?: 0 }

    val padX = 12f
    val padY = if (height < 70) 6f else 12f
    val label = if (height < 48) 0f else 16f
    // Com uma linha só na tela inicial não cabe título: os quadrados valem mais.
    val header = if (height >= 112) 30f else 0f
    val cell = (width - 2 * padX) / 7
    val space = height - 2 * padY - header - label
    val boxW = min(cell - 6, space)
    val boxH = min(space, boxW * 1.5f)
    val top = padY + header + (space - boxH) / 2

    if (header > 0) header("esta semana", days?.let { if (it.weekGoal > 0) "$count de ${it.weekGoal}" else workouts(count) } ?: OPEN_APP, padX + 3, padY)
    dates.forEachIndexed { i, date ->
      val cx = padX + cell * (i + 0.5f)
      day(RectF(cx - boxW / 2, top, cx + boxW / 2, top + boxH), date, "·")
      if (label > 0) write(if (cell < 30) DAY_LETTER[i] else DAY_SHORT[i], cx, top + boxH + label / 2 + 2, 11f, if (isToday(date)) TEXT else GREY, cell)
    }
    return describe("Esta semana", count, dates) { DAY_LONG[mondayIndex(it)] }
  }

  fun month(): String {
    val first = (today.clone() as Calendar).apply { set(Calendar.DAY_OF_MONTH, 1) }
    val total = first.getActualMaximum(Calendar.DAY_OF_MONTH)
    val dates = (0 until total).map { i -> (first.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) } }
    val count = dates.sumOf { days?.on(it)?.count ?: 0 }
    val name = MONTHS[first.get(Calendar.MONTH)]

    val pad = 12f
    val header = if (height < 150) 20f else 28f
    val letters = if (height < 150) 0f else 16f
    val blanks = mondayIndex(first)
    val rows = (blanks + total + 6) / 7
    val cellW = (width - 2 * pad) / 7
    val gridTop = pad + header + letters
    val cellH = (height - pad - gridTop) / rows
    val boxH = min(cellH - 4, cellW - 4)
    val boxW = min(cellW - 4, boxH * 1.5f)

    header(name, if (days == null) OPEN_APP else workouts(count), pad + (cellW - boxW) / 2, pad)
    if (letters > 0) DAY_LETTER.forEachIndexed { i, d -> write(d, pad + cellW * (i + 0.5f), pad + header + letters / 2 - 2, 11f, GREY, cellW) }
    dates.forEachIndexed { i, date ->
      val cx = pad + cellW * ((blanks + i) % 7 + 0.5f)
      val cy = gridTop + cellH * ((blanks + i) / 7 + 0.5f)
      day(RectF(cx - boxW / 2, cy - boxH / 2, cx + boxW / 2, cy + boxH / 2), date, "${i + 1}")
    }
    return describe(name.replaceFirstChar { it.uppercase() }, count, dates) { "dia ${it.get(Calendar.DAY_OF_MONTH)}" }
  }

  private fun header(title: String, detail: String, x: Float, top: Float) {
    val y = top + 9
    text.textAlign = Paint.Align.LEFT
    writeRaw(title, x, y, 16f, TEXT)
    text.textAlign = Paint.Align.RIGHT
    writeRaw(detail, width - x, y, 13f, LILAC)
  }

  private fun day(r: RectF, date: Calendar, empty: String) {
    val done = days?.on(date)
    val radius = min(10f, min(r.width(), r.height()) * 0.25f)
    fill.color = if (done != null) ACAI else CARD
    canvas.drawRoundRect(r, radius, radius, fill)
    if (isToday(date)) {
      val inside = RectF(r).apply { inset(1f, 1f) }
      canvas.drawRoundRect(inside, radius - 1, radius - 1, ring)
    }
    val label = if (done != null) done.code ?: "✓" else empty
    write(label, r.centerX(), r.centerY(), (r.height() * 0.42f).coerceIn(8f, 16f), if (done != null) Color.WHITE else TEXT2, r.width() - 6)
  }

  /** Centralizado em (cx, cy); encolhe para caber em `max`. */
  private fun write(value: String, cx: Float, cy: Float, size: Float, color: Int, max: Float) {
    text.textAlign = Paint.Align.CENTER
    text.textSize = size
    val w = text.measureText(value)
    writeRaw(value, cx, cy, if (w > max && w > 0) size * max / w else size, color)
  }

  private fun writeRaw(value: String, x: Float, cy: Float, size: Float, color: Int) {
    text.textSize = size
    text.color = color
    // altura das maiúsculas da Space Grotesk: 0,7 do tamanho
    canvas.drawText(value, x, cy + size * 0.35f, text)
  }

  private fun isToday(d: Calendar) = TrainedDays.key(d) == TrainedDays.key(today)

  private fun workouts(n: Int) = if (n == 1) "1 treino" else "$n treinos"

  private fun describe(period: String, count: Int, dates: List<Calendar>, name: (Calendar) -> String): String {
    if (days == null) return "Widget do kargo. Abra o app para mostrar os treinos."
    val list = dates.mapNotNull { d -> days.on(d)?.let { t -> name(d) + (t.code?.let { " ($it)" } ?: "") } }
    return "$period: ${workouts(count)}" + if (list.isEmpty()) "." else ": ${list.joinToString(", ")}."
  }
}

/** segunda = 0, domingo = 6 */
private fun mondayIndex(d: Calendar) = (d.get(Calendar.DAY_OF_WEEK) + 5) % 7
