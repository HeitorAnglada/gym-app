package com.kairos.kargo.relogio

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.os.Build
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status

/**
 * O treino fora da tela do app: o atalho no mostrador do relógio, com o tempo correndo, e a
 * vibração no fim do descanso.
 */
object Aviso {
  private const val CANAL_TREINO = "treino"
  private const val CANAL_DESCANSO = "descanso"
  private const val TREINO_ID = 1
  private const val DESCANSO_ID = 2

  /** O app está na tela: no fim do descanso só vibra, sem notificação por cima. */
  @Volatile var naTela = false

  private fun nm(context: Context) = context.getSystemService(NotificationManager::class.java)
  private fun alarmes(context: Context) = context.getSystemService(AlarmManager::class.java)
  private fun prefs(context: Context) = context.getSharedPreferences("aviso", Context.MODE_PRIVATE)

  fun atualiza(context: Context, t: Treino?) {
    val d = t?.detalhe
    if (t == null || d == null) {
      alarmes(context).cancel(alarme(context))
      nm(context).cancel(TREINO_ID)
      nm(context).cancel(DESCANSO_ID)
      return
    }
    canais(context)
    nm(context).notify(TREINO_ID, emAndamento(context, t, d))
    val agora = System.currentTimeMillis()
    if (t.passouDoAlvo(agora)) {
      fimDoDescanso(context, t)
      return
    }
    nm(context).cancel(DESCANSO_ID)
    if (d.fase == Treino.Fase.DESCANSO && t.inicio != null && t.alvoSeg != null) agenda(context, t.inicio + t.alvoSeg * 1000L)
    else alarmes(context).cancel(alarme(context))
  }

  /** Avisa uma vez por descanso, mesmo chamado de novo. */
  fun fimDoDescanso(context: Context, t: Treino? = Celular.guardado(context)) {
    val agora = System.currentTimeMillis()
    if (t == null || !t.passouDoAlvo(agora)) return
    val descanso = "${t.inicio}|${t.alvoSeg}"
    if (prefs(context).getString("avisado", null) == descanso) return
    prefs(context).edit().putString("avisado", descanso).apply()
    alarmes(context).cancel(alarme(context))
    // o relógio ficou longe e só agora soube: já não é hora de vibrar
    val atraso = t.segundos(agora) - (t.alvoSeg ?: 0)
    if (!t.avisar || atraso > 60) return
    vibra(context)
    if (!naTela) nm(context).notify(DESCANSO_ID, horaDaSerie(context, t))
  }

  private fun vibra(context: Context) {
    val vibrador = context.getSystemService(Vibrator::class.java)
    val efeito = VibrationEffect.createWaveform(longArrayOf(0, 400, 200, 400), -1)
    if (Build.VERSION.SDK_INT >= 33) {
      vibrador.vibrate(efeito, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_NOTIFICATION))
    } else {
      @Suppress("DEPRECATION")
      vibrador.vibrate(efeito, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build())
    }
  }

  private fun abrir(context: Context) =
    PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)

  private fun resumo(d: Treino.Detalhe) = if (d.carga > 0) "${carga(d.carga)} kg × ${d.reps} · ${d.nome}" else "${d.reps} reps · ${d.nome}"

  private fun emAndamento(context: Context, t: Treino, d: Treino.Detalhe): Notification {
    val builder = NotificationCompat.Builder(context, CANAL_TREINO)
      .setSmallIcon(R.drawable.kargo_treino)
      .setContentTitle(t.titulo)
      .setContentText(resumo(d))
      .setContentIntent(abrir(context))
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setOngoing(true)
      .setTimeoutAfter((t.expira - System.currentTimeMillis()).coerceAtLeast(1000))
    val status = Status.Builder()
    if (t.inicio != null) {
      // o relógio conta pelo tempo desde que ligou
      val desde = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - t.inicio)
      status.addTemplate("#fase# #tempo#")
        .addPart("fase", Status.TextPart(if (d.fase == Treino.Fase.SERIE) "Série" else "Descanso"))
        .addPart("tempo", Status.StopwatchPart(desde))
    } else {
      status.addTemplate("#fase#").addPart("fase", Status.TextPart(t.titulo))
    }
    OngoingActivity.Builder(context, TREINO_ID, builder)
      .setStaticIcon(R.drawable.kargo_treino)
      .setTouchIntent(abrir(context))
      .setStatus(status.build())
      .build()
      .apply(context)
    return builder.build()
  }

  private fun horaDaSerie(context: Context, t: Treino): Notification {
    val iniciar = Intent(context, AvisoReceiver::class.java).setAction(AvisoReceiver.INICIAR)
    return NotificationCompat.Builder(context, CANAL_DESCANSO)
      .setSmallIcon(R.drawable.kargo_treino)
      .setContentTitle("Hora da série")
      .setContentText(t.detalhe?.let(::resumo))
      .setContentIntent(abrir(context))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setLocalOnly(true)
      .addAction(R.drawable.kargo_treino, "Iniciar série", PendingIntent.getBroadcast(context, 2, iniciar, PendingIntent.FLAG_IMMUTABLE))
      .build()
  }

  private fun canais(context: Context) {
    val treino = NotificationChannel(CANAL_TREINO, "Treino em andamento", NotificationManager.IMPORTANCE_LOW)
    // quem vibra é `vibra`, para valer também com o app na tela
    val descanso = NotificationChannel(CANAL_DESCANSO, "Fim do descanso", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(null, null)
      enableVibration(false)
    }
    nm(context).createNotificationChannels(listOf(treino, descanso))
  }

  private fun alarme(context: Context) =
    PendingIntent.getBroadcast(context, 1, Intent(context, AvisoReceiver::class.java), PendingIntent.FLAG_IMMUTABLE)

  private fun agenda(context: Context, quando: Long) {
    val am = alarmes(context)
    val exato = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    if (exato) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando + 50, alarme(context))
    else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando + 50, alarme(context))
  }
}

class AvisoReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != INICIAR) {
      Aviso.fimDoDescanso(context)
      return
    }
    val espera = goAsync()
    Celular.manda(context, "serie") { espera.finish() }
  }

  companion object {
    const val INICIAR = "com.kairos.kargo.relogio.INICIAR"
  }
}
