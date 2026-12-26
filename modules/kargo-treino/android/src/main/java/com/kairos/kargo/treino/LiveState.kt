package com.kairos.kargo.treino

import android.content.Context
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
  val expiresAt: Long
) {
  data class Action(val id: String, val title: String, val hideWhenOver: Boolean)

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
          expiresAt = o.getLong("expiresAt")
        )
      } catch (_: JSONException) {
        null
      }
    }
  }
}
