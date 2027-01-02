package com.kairos.kargo.relogio

import org.json.JSONException
import org.json.JSONObject
import kotlin.math.round

/** O treino como o celular mandou. O formato é o LiveState de src/db/aoVivo.ts. */
data class Treino(
  val titulo: String,
  /** Início da série ou do descanso, em ms. null = sem cronômetro. */
  val inicio: Long?,
  val alvoSeg: Int?,
  /** Depois disto o treino foi esquecido aberto. */
  val expira: Long,
  /** Som ou vibração ligados nos ajustes do celular. */
  val avisar: Boolean,
  /** null com todas as séries feitas. */
  val detalhe: Detalhe?,
  /** Treinando junto: "Caio 2/4, sua vez". null = sozinho. */
  val amigo: String? = null
) {
  enum class Fase { PRONTO, SERIE, DESCANSO }

  data class Detalhe(
    val fase: Fase,
    val rotina: String,
    val serie: String,
    val aSeguir: Boolean,
    val weId: String,
    val feitas: Int,
    val nome: String,
    val carga: Double,
    val reps: Int,
    val passo: Double
  )

  fun segundos(agora: Long): Int = inicio?.let { ((agora - it) / 1000).toInt().coerceAtLeast(0) } ?: 0

  fun passouDoAlvo(agora: Long): Boolean =
    detalhe?.fase == Fase.DESCANSO && alvoSeg != null && inicio != null && segundos(agora) >= alvoSeg

  /** Quanto do descanso já foi, de 0 a 1. null fora do descanso. */
  fun fracao(agora: Long): Float? =
    if (detalhe?.fase == Fase.DESCANSO && alvoSeg != null && alvoSeg > 0) (segundos(agora).toFloat() / alvoSeg).coerceAtMost(1f) else null

  companion object {
    fun ler(json: String?): Treino? {
      if (json == null) return null
      return try {
        val o = JSONObject(json)
        val d = o.optJSONObject("detail")
        Treino(
          titulo = o.getString("title"),
          inicio = if (o.isNull("startedAt")) null else o.getLong("startedAt"),
          alvoSeg = if (o.isNull("targetSec")) null else o.getInt("targetSec").takeIf { it > 0 },
          expira = o.getLong("expiresAt"),
          amigo = if (o.isNull("friend")) null else o.getString("friend"),
          avisar = o.optJSONObject("watch")?.isNull("alertChannel") == false,
          detalhe = d?.let {
            Detalhe(
              fase = when (it.getString("phase")) {
                "serie" -> Fase.SERIE
                "descanso" -> Fase.DESCANSO
                else -> Fase.PRONTO
              },
              rotina = it.getString("routine"),
              serie = it.getString("serie"),
              aSeguir = it.optBoolean("between"),
              weId = it.getString("weId"),
              feitas = it.getInt("done"),
              nome = it.getString("name"),
              carga = it.getDouble("load"),
              reps = it.getInt("reps"),
              passo = it.getDouble("step")
            )
          }
        )
      } catch (_: JSONException) {
        null
      }
    }
  }
}

/** Carga e reps mudadas no pulso e ainda não confirmadas pelo celular. */
data class Rascunho(val weId: String, val feitas: Int, val carga: Double, val reps: Int) {
  /** Vale só para a série em que foi feito. */
  fun serve(d: Treino.Detalhe) = d.weId == weId && d.feitas == feitas

  fun mudaCarga(delta: Double) = copy(carga = (round((carga + delta) * 100) / 100).coerceAtLeast(0.0))

  fun mudaReps(delta: Int) = copy(reps = (reps + delta).coerceAtLeast(1))

  companion object {
    fun de(d: Treino.Detalhe) = Rascunho(d.weId, d.feitas, d.carga, d.reps)
  }
}

fun relogio(seg: Int) = "${seg / 60}:${(seg % 60).toString().padStart(2, '0')}"

/** 62.5 vira "62,5"; 60.0 vira "60". */
fun carga(kg: Double): String = (if (kg % 1.0 == 0.0) kg.toLong().toString() else kg.toString()).replace('.', ',')
