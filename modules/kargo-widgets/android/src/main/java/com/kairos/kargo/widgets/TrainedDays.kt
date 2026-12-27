package com.kairos.kargo.widgets

import android.content.Context
import org.json.JSONException
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

/**
 * Os treinos que os widgets mostram, guardados pelo app. O widget não abre o banco: seriam dois
 * SQLite diferentes (o do Android e o do expo-sqlite) no mesmo arquivo, o que pode corrompê-lo.
 */
class TrainedDays(private val days: Map<String, Day>, val weekGoal: Int) {
  /** `code` é a letra do último treino do dia (A1); null se o treino não tem letra. */
  data class Day(val code: String?, val count: Int)

  fun on(date: Calendar): Day? = days[key(date)]

  companion object {
    private const val KEY = "days"

    private fun prefs(context: Context) = context.getSharedPreferences("kargo-widgets", Context.MODE_PRIVATE)

    fun save(context: Context, json: String) = prefs(context).edit().putString(KEY, json).apply()

    /** null = o app ainda não abriu depois de instalado ou atualizado. */
    fun load(context: Context): TrainedDays? {
      val raw = prefs(context).getString(KEY, null) ?: return null
      return try {
        val o = JSONObject(raw)
        val days = o.getJSONObject("days")
        TrainedDays(
          days.keys().asSequence().associateWith { k ->
            val d = days.getJSONObject(k)
            Day(if (d.isNull("code")) null else d.getString("code"), d.getInt("count"))
          },
          o.getInt("weekGoal")
        )
      } catch (_: JSONException) {
        null
      }
    }

    /** "2026-12-26", no fuso do aparelho, igual ao dayKey do JS. */
    fun key(d: Calendar): String =
      String.format(Locale.ROOT, "%04d-%02d-%02d", d.get(Calendar.YEAR), d.get(Calendar.MONTH) + 1, d.get(Calendar.DAY_OF_MONTH))
  }
}
