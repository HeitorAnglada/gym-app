package com.kairos.kargo.treino

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import org.json.JSONException
import org.json.JSONObject

/** O que a notificação mostra. Fica guardado para o serviço voltar igual se o Android o reiniciar. */
data class LiveState(
  val header: String,
  val title: String,
  /** Título depois que o descanso passa do alvo. */
  val overTitle: String?,
  val text: String,
  /** Início do relógio, em ms. null = sem relógio. */
  val startedAt: Long?,
  val targetSec: Int?,
  val actions: List<Action>,
  /** Depois disto o treino foi esquecido aberto e a notificação some. */
  val expiresAt: Long,
  /** Ajuste "Treino no relógio". null = desligado. */
  val watch: Watch?
) {
  data class Action(val id: String, val title: String, val hideWhenOver: Boolean)

  /** `alertChannel`: canal do aviso de fim do descanso, ou null sem som nem vibração. */
  data class Watch(val alertChannel: String?)

  fun elapsed(now: Long): Int = startedAt?.let { ((now - it) / 1000).toInt().coerceAtLeast(0) } ?: 0

  fun isOver(now: Long): Boolean = targetSec != null && startedAt != null && elapsed(now) >= targetSec

  companion object {
    private const val KEY = "state"

    private fun prefs(context: Context) = context.getSharedPreferences("kargo-treino", Context.MODE_PRIVATE)

    fun save(context: Context, json: String) = prefs(context).edit().putString(KEY, json).apply()

    fun clear(context: Context) = prefs(context).edit().remove(KEY).apply()

    fun load(context: Context): LiveState? {
      val raw = prefs(context).getString(KEY, null) ?: return null
      return try {
        val o = JSONObject(raw)
        val list = o.getJSONArray("actions")
        LiveState(
          header = o.getString("header"),
          title = o.getString("title"),
          overTitle = if (o.isNull("overTitle")) null else o.getString("overTitle"),
          text = o.getString("text"),
          startedAt = if (o.isNull("startedAt")) null else o.getLong("startedAt"),
          targetSec = if (o.isNull("targetSec")) null else o.getInt("targetSec").takeIf { it > 0 },
          actions = (0 until list.length()).map { i ->
            val a = list.getJSONObject(i)
            Action(a.getString("id"), a.getString("title"), a.optBoolean("hideWhenOver"))
          },
          expiresAt = o.getLong("expiresAt"),
          watch = o.optJSONObject("watch")?.let { Watch(if (it.isNull("alertChannel")) null else it.getString("alertChannel")) }
        )
      } catch (_: JSONException) {
        null
      }
    }
  }
}

internal fun clock(sec: Int) = "${sec / 60}:${(sec % 60).toString().padStart(2, '0')}"

/** Os botões do treino. Cada toque roda a tarefa JS, pelo TreinoActionService. */
internal fun NotificationCompat.Builder.addLiveActions(context: Context, s: LiveState, over: Boolean, icon: Int = 0) = apply {
  s.actions.filterNot { over && it.hideWhenOver }.forEachIndexed { i, a ->
    val intent = Intent(context, TreinoActionService::class.java)
      .setAction(a.id)
      .putExtra(TreinoActionService.EXTRA_ACTION, a.id)
    addAction(icon, a.title, PendingIntent.getService(context, 10 + i, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
  }
}
