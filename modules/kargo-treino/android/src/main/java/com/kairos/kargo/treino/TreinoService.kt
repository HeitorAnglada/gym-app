package com.kairos.kargo.treino

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

private const val CHANNEL = "treino-ao-vivo"
private const val NOTIFICATION_ID = 7301
private const val ACTION_DISMISSED = "com.kairos.kargo.treino.DISMISSED"
private val ACAI = Color.parseColor("#9B55CC")
private val ORANGE = Color.parseColor("#FF8A3D")

/**
 * Mantém a notificação do treino viva, com o relógio e a barra andando, enquanto o treino está
 * aberto. Com a tela apagada não atualiza a cada segundo (gastaria bateria): aí o título fica sem
 * a hora, e quem conta é o cronômetro do próprio Android.
 */
class TreinoService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private val tick = Runnable { refresh() }
  private var state: LiveState? = null

  /** A pessoa arrastou a notificação para fora: só volta quando o treino andar. */
  private var dismissedAt: Long? = null
  private var dismissed = false

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == ACTION_DISMISSED) {
        dismissed = true
        dismissedAt = state?.startedAt
        main.removeCallbacks(tick)
      } else {
        refresh()
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    createChannel()
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(ACTION_DISMISSED)
    }
    ContextCompat.registerReceiver(this, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    state = LiveState.load(this)
    // Mesmo se o treino acabou nesse meio-tempo, o Android exige o startForeground antes de parar.
    val notification = state?.let { build(it) } ?: emptyNotification()
    try {
      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
    } catch (_: IllegalStateException) {
      // reiniciado pelo sistema sem direito a ficar em primeiro plano
      stopSelf()
      return START_NOT_STICKY
    }
    running = this
    update()
    return START_STICKY
  }

  override fun onDestroy() {
    running = null
    main.removeCallbacks(tick)
    unregisterReceiver(receiver)
    super.onDestroy()
  }

  /** Lê o estado gravado: mostra o novo ou, se não há mais treino, desliga. */
  fun update() {
    val next = LiveState.load(this)
    if (dismissed && next?.startedAt != dismissedAt) dismissed = false
    state = next
    refresh()
  }

  private fun refresh() {
    main.removeCallbacks(tick)
    val s = state
    val now = System.currentTimeMillis()
    if (s == null || now > s.expiresAt) {
      LiveState.clear(this)
      running = null
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
      stopSelf()
      return
    }
    if (dismissed) return
    getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, build(s))
    val start = s.startedAt
    if (start != null && interactive()) {
      // cai logo depois da virada do segundo
      main.postDelayed(tick, 1000 - Math.floorMod(now - start, 1000L) + 20)
    }
  }

  private fun interactive() = getSystemService(PowerManager::class.java).isInteractive

  private fun build(s: LiveState): Notification {
    val now = System.currentTimeMillis()
    val over = s.isOver(now)
    val name = if (over) s.overTitle ?: s.title else s.title
    val builder = base()
      .setSubText(s.header)
      .setContentTitle(if (s.startedAt != null && interactive()) "$name · ${clock(s.elapsed(now))}" else name)
      .setContentText(s.text)
      .setColor(if (over) ORANGE else ACAI)
      .setRequestPromotedOngoing(true)
    if (s.startedAt != null) {
      builder.setWhen(s.startedAt).setShowWhen(true).setUsesChronometer(true)
    } else {
      builder.setShowWhen(false)
    }
    if (s.targetSec != null && s.startedAt != null) {
      val progress = s.elapsed(now).coerceAtMost(s.targetSec)
      if (Build.VERSION.SDK_INT >= 36) {
        builder.setStyle(
          NotificationCompat.ProgressStyle()
            .addProgressSegment(NotificationCompat.ProgressStyle.Segment(s.targetSec).setColor(if (over) ORANGE else ACAI))
            .setProgress(progress)
        )
      } else {
        builder.setProgress(s.targetSec, progress, false)
      }
    }
    s.actions.filterNot { over && it.hideWhenOver }.forEachIndexed { i, a ->
      val intent = Intent(this, TreinoActionService::class.java)
        .setAction(a.id)
        .putExtra(TreinoActionService.EXTRA_ACTION, a.id)
      builder.addAction(0, a.title, PendingIntent.getService(this, 10 + i, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    }
    return builder.build()
  }

  private fun base(): NotificationCompat.Builder {
    val open = packageManager.getLaunchIntentForPackage(packageName)
    val builder = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.kargo_treino)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setDeleteIntent(
        PendingIntent.getBroadcast(this, 1, Intent(ACTION_DISMISSED).setPackage(packageName), PendingIntent.FLAG_IMMUTABLE)
      )
    if (open != null) builder.setContentIntent(PendingIntent.getActivity(this, 2, open, PendingIntent.FLAG_IMMUTABLE))
    return builder
  }

  private fun emptyNotification() = base().setContentTitle("Treino").build()

  /** Importância normal, mas muda: a silenciosa ficaria escondida na tela de bloqueio de vários aparelhos. */
  private fun createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(CHANNEL, "Controles do treino", NotificationManager.IMPORTANCE_DEFAULT).apply {
      description = "Tempo e botões do treino na tela de bloqueio e nas notificações"
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
  }

  private fun clock(sec: Int) = "${sec / 60}:${(sec % 60).toString().padStart(2, '0')}"

  companion object {
    /** O serviço ligado agora, já em primeiro plano. Só a thread principal mexe. */
    var running: TreinoService? = null
      private set
  }
}
