package com.kairos.kargo.treino

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * O treino no relógio (Wear OS), sem app no relógio: ele espelha as notificações do celular, com
 * os botões. A do TreinoService é fixa, e as fixas não passam para o relógio; por isso esta é uma
 * notificação comum. Só muda quando o treino anda, porque cada mudança viaja até o relógio.
 *
 * No fim do descanso sai o cartão mudo e entra um aviso novo, que vibra no pulso já com
 * "Iniciar série". Ele fica no lugar do aviso do expo-notifications (src/ui/alerts.ts).
 */
object Relogio {
  private const val CHANNEL = "treino-relogio"
  private const val CARD_ID = 7302
  private const val ALERT_ID = 7303
  private const val KEY_CARD = "cartao"
  private const val KEY_ALERT = "avisado"

  private fun prefs(context: Context) = context.getSharedPreferences("kargo-relogio", Context.MODE_PRIVATE)

  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  /** Deixa o relógio igual ao treino. null, ou um estado sem `watch`, tira tudo. */
  fun sync(context: Context, s: LiveState?) {
    val now = System.currentTimeMillis()
    if (s?.watch == null || now > s.expiresAt) {
      cancelAlarm(context)
      manager(context).cancel(CARD_ID)
      manager(context).cancel(ALERT_ID)
      prefs(context).edit().clear().apply()
      return
    }
    if (s.isOver(now)) {
      restOver(context, s)
      return
    }
    scheduleAlarm(context, s, now)
    manager(context).cancel(ALERT_ID)
    // igual ao que já foi mostrado: se a pessoa tirou o cartão, ele não volta até o treino andar
    val card = listOf(s.header, s.title, s.text, s.startedAt, s.targetSec, s.actions).toString()
    if (prefs(context).getString(KEY_CARD, null) == card) return
    prefs(context).edit().putString(KEY_CARD, card).apply()
    showCard(context, s, over = false)
  }

  /** O descanso chegou ao alvo. Pode ser chamado mais de uma vez (alarme, serviço, tela): avisa uma só. */
  fun restOver(context: Context, s: LiveState? = LiveState.load(context)) {
    val watch = s?.watch ?: return
    val now = System.currentTimeMillis()
    if (!s.isOver(now) || now > s.expiresAt) return
    val rest = "${s.startedAt}|${s.targetSec}"
    if (prefs(context).getString(KEY_ALERT, null) == rest) return
    prefs(context).edit().putString(KEY_ALERT, rest).remove(KEY_CARD).apply()
    cancelAlarm(context)
    val nm = manager(context)
    val channel = watch.alertChannel
    if (channel == null || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channel) == null)) {
      showCard(context, s, over = true)
      return
    }
    // outro número: se fosse o mesmo cartão mudando, o relógio não vibraria
    nm.cancel(CARD_ID)
    val alert = base(context, channel, s, over = true)
      .setAutoCancel(true)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
    nm.notify(ALERT_ID, alert.build())
  }

  private fun showCard(context: Context, s: LiveState, over: Boolean) {
    createChannel(context)
    manager(context).notify(CARD_ID, base(context, CHANNEL, s, over).setOnlyAlertOnce(true).build())
  }

  private fun base(context: Context, channel: String, s: LiveState, over: Boolean): NotificationCompat.Builder {
    val now = System.currentTimeMillis()
    val target = s.targetSec
    val title = when {
      over -> s.overTitle ?: s.title
      target != null -> "${s.title} · ${clock(target)}"
      else -> s.title
    }
    val builder = NotificationCompat.Builder(context, channel)
      .setSmallIcon(R.drawable.kargo_treino)
      .setColor(if (over) ORANGE else ACAI)
      .setSubText(s.header)
      .setContentTitle(title)
      .setContentText(s.text)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setTimeoutAfter((s.expiresAt - now).coerceAtLeast(1000))
    if (s.startedAt != null) builder.setWhen(s.startedAt).setShowWhen(true).setUsesChronometer(true)
    else builder.setShowWhen(false)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(context, 2, it, PendingIntent.FLAG_IMMUTABLE))
    }
    return builder.addLiveActions(context, s, over, R.drawable.kargo_treino)
  }

  private fun createChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(CHANNEL, "Treino no relógio", NotificationManager.IMPORTANCE_DEFAULT).apply {
      description = "Cartão que o relógio espelha, com os botões do treino"
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
    }
    manager(context).createNotificationChannel(channel)
  }

  // ---------- alarme do fim do descanso: vale com a tela apagada e o app fechado ----------

  private fun alarmIntent(context: Context) =
    PendingIntent.getBroadcast(
      context, 3, Intent(context, FimDoDescansoReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

  private fun cancelAlarm(context: Context) = context.getSystemService(AlarmManager::class.java).cancel(alarmIntent(context))

  private fun scheduleAlarm(context: Context, s: LiveState, now: Long) {
    val start = s.startedAt
    val target = s.targetSec
    if (start == null || target == null) {
      cancelAlarm(context)
      return
    }
    val alarms = context.getSystemService(AlarmManager::class.java)
    val at = (start + target * 1000L + 100).coerceAtLeast(now)
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    try {
      if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(context))
      else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(context))
    } catch (_: SecurityException) {
      // a permissão caiu entre a pergunta e o pedido
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(context))
    }
  }
}

class FimDoDescansoReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Relogio.restOver(context)
}
