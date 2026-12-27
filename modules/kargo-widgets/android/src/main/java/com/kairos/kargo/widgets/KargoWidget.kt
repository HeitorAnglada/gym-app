package com.kairos.kargo.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.widget.RemoteViews
import java.util.Calendar

private const val ACTION_NEW_DAY = "com.kairos.kargo.widgets.NEW_DAY"

/** Quantos tamanhos desenhar por widget (em pé, deitado, dobrável): cada um é uma imagem na memória. */
private const val MAX_SIZES = 4

class SemanaWidget : KargoWidget() {
  override fun draw(drawing: WidgetDrawing) = drawing.week()

  override fun openIntent(context: Context): Intent? = context.packageManager.getLaunchIntentForPackage(context.packageName)
}

class MesWidget : KargoWidget() {
  override fun draw(drawing: WidgetDrawing) = drawing.month()

  override fun openIntent(context: Context): Intent? =
    Intent(Intent.ACTION_VIEW, Uri.parse("kargo://historico")).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Um widget da tela inicial. Redesenha quando o app avisa, quando muda de tamanho e à meia-noite. */
abstract class KargoWidget : AppWidgetProvider() {
  /** Desenha e devolve a descrição para o leitor de tela. */
  protected abstract fun draw(drawing: WidgetDrawing): String

  protected abstract fun openIntent(context: Context): Intent?

  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      ACTION_NEW_DAY, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> refresh(context)
      else -> super.onReceive(context, intent)
    }
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val days = TrainedDays.load(context)
    ids.forEach { manager.updateAppWidget(it, build(context, days, manager.getAppWidgetOptions(it))) }
    scheduleNewDay(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    manager.updateAppWidget(id, build(context, TrainedDays.load(context), options))
  }

  override fun onDisabled(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(newDayIntent(context))
  }

  fun refresh(context: Context) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    val ids = manager.getAppWidgetIds(ComponentName(context, javaClass))
    if (ids.isNotEmpty()) onUpdate(context, manager, ids)
  }

  private fun build(context: Context, days: TrainedDays?, options: Bundle): RemoteViews {
    val sizes = sizes(options)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || sizes.size == 1) return build(context, days, sizes.first())
    return RemoteViews(sizes.associateWith { build(context, days, it) })
  }

  private fun build(context: Context, days: TrainedDays?, size: SizeF): RemoteViews {
    val drawing = WidgetDrawing(context, days, Calendar.getInstance(), size.width, size.height)
    val description = draw(drawing)
    val views = RemoteViews(context.packageName, R.layout.kargo_widget)
    views.setImageViewBitmap(R.id.kargo_widget_imagem, drawing.bitmap)
    views.setContentDescription(android.R.id.background, description)
    openIntent(context)?.let {
      views.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    }
    return views
  }

  private fun sizes(options: Bundle): List<SizeF> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      @Suppress("DEPRECATION")
      val exact = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
        .orEmpty().filter { it.width > 0 && it.height > 0 }.distinct().take(MAX_SIZES)
      if (exact.isNotEmpty()) return exact
    }
    // Com o celular em pé, o widget tem a menor largura e a maior altura.
    val w = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
    val h = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
    return listOf(if (w > 0 && h > 0) SizeF(w.toFloat(), h.toFloat()) else SizeF(320f, if (this is SemanaWidget) 90f else 280f))
  }

  /** Alarme sem hora exata e que não acorda o celular: se ele está parado, muda quando a tela ligar. */
  private fun scheduleNewDay(context: Context) {
    val midnight = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 1)
      set(Calendar.MILLISECOND, 0)
      add(Calendar.DAY_OF_MONTH, 1)
    }
    context.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, midnight.timeInMillis, newDayIntent(context))
  }

  private fun newDayIntent(context: Context) =
    PendingIntent.getBroadcast(context, 0, Intent(context, javaClass).setAction(ACTION_NEW_DAY), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  companion object {
    fun refreshAll(context: Context) = listOf(SemanaWidget(), MesWidget()).forEach { it.refresh(context) }
  }
}
