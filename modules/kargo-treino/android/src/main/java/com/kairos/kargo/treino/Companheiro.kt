package com.kairos.kargo.treino

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONException
import org.json.JSONObject

private const val TAG = "KargoRelogio"

/**
 * Conversa com o app do relógio (pasta wear/). Daqui vai o estado do treino, o mesmo JSON da
 * notificação; de lá voltam os toques. As regras do treino continuam só no JS.
 * Caminhos e nomes iguais em wear/src/main/java/com/kairos/kargo/relogio/Celular.kt.
 */
object Companheiro {
  private const val STATE_PATH = "/kargo/treino"
  const val ACTION_PATH = "/kargo/acao"
  private const val WATCH_APP = "kargo_relogio"
  private const val KEY = "instalado"

  private fun prefs(context: Context) = context.getSharedPreferences("kargo-companheiro", Context.MODE_PRIVATE)

  /** O último resultado de `check`: há um relógio com o app do kargo? */
  fun installed(context: Context): Boolean = prefs(context).getBoolean(KEY, false)

  /** Confere de novo e chama `then` na thread principal. Sem Google Play Services, conta como não. */
  fun check(context: Context, then: () -> Unit) {
    val app = context.applicationContext
    Wearable.getCapabilityClient(app).getCapability(WATCH_APP, CapabilityClient.FILTER_ALL).addOnCompleteListener {
      prefs(app).edit().putBoolean(KEY, it.isSuccessful && it.result.nodes.isNotEmpty()).apply()
      then()
    }
  }

  /** O relógio guarda o último estado e o recebe ao reconectar. null = não há treino. */
  fun publish(context: Context, state: String?) {
    val client = Wearable.getDataClient(context.applicationContext)
    val task = if (state == null) {
      client.deleteDataItems(Uri.Builder().scheme("wear").path(STATE_PATH).build())
    } else {
      client.putDataItem(PutDataMapRequest.create(STATE_PATH).apply { dataMap.putString("estado", state) }.asPutDataRequest().setUrgent())
    }
    task.addOnFailureListener { Log.w(TAG, "sem relógio: ${it.message}") }
  }
}

/** Toque no app do relógio: { acao, dados? }. */
class CompanheiroService : WearableListenerService() {
  override fun onMessageReceived(event: MessageEvent) {
    if (event.path != Companheiro.ACTION_PATH) return
    try {
      val message = JSONObject(String(event.data, Charsets.UTF_8))
      val intent = Intent(this, TreinoActionService::class.java)
        .putExtra(TreinoActionService.EXTRA_ACTION, message.getString("acao"))
        .putExtra(TreinoActionService.EXTRA_DATA, message.optJSONObject("dados")?.toString())
      startService(intent)
    } catch (e: JSONException) {
      Log.w(TAG, "mensagem estranha do relógio", e)
    } catch (e: IllegalStateException) {
      // sem treino aberto o kargo não está em primeiro plano, e o Android não deixa ligar
      Log.w(TAG, "toque do relógio ignorado", e)
    }
  }
}
