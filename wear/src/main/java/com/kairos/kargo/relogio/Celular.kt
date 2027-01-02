package com.kairos.kargo.relogio

import android.content.Context
import android.net.Uri
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject

private const val CAMINHO_TREINO = "/kargo/treino"
private const val CAMINHO_ACAO = "/kargo/acao"
private const val APP_CELULAR = "kargo_celular"

/**
 * Conversa com o kargo do celular: dele vem o treino, daqui vão os toques. O relógio não decide
 * nada sobre o treino. Caminhos e nomes iguais em modules/kargo-treino (Companheiro.kt).
 */
object Celular {
  private val atual = MutableStateFlow<Treino?>(null)
  val treino: StateFlow<Treino?> = atual

  private fun prefs(context: Context) = context.getSharedPreferences("treino", Context.MODE_PRIVATE)

  /** O último treino recebido, para o alarme e para abrir já com algo na tela. */
  fun guardado(context: Context): Treino? =
    Treino.ler(prefs(context).getString("estado", null))?.takeIf { System.currentTimeMillis() <= it.expira }

  private fun recebe(context: Context, json: String?) {
    prefs(context).edit().putString("estado", json).apply()
    val t = guardado(context)
    atual.value = t
    Aviso.atualiza(context, t)
  }

  fun recebe(context: Context, item: DataItem?) =
    recebe(context, item?.let { DataMapItem.fromDataItem(it).dataMap.getString("estado") })

  /** Ao abrir o app: o que está guardado e, logo depois, o que o celular deixou publicado. */
  fun busca(context: Context) {
    val app = context.applicationContext
    atual.value = guardado(app)
    Wearable.getDataClient(app).getDataItems(Uri.Builder().scheme("wear").path(CAMINHO_TREINO).build()).addOnSuccessListener { itens ->
      recebe(app, itens.firstOrNull())
      itens.release()
    }
  }

  /** Manda um toque. `fim` recebe false quando não há celular por perto. */
  fun manda(context: Context, acao: String, valores: Rascunho? = null, fim: (Boolean) -> Unit = {}) {
    val app = context.applicationContext
    val mensagem = JSONObject().put("acao", acao)
    if (valores != null) {
      mensagem.put("dados", JSONObject().put("weId", valores.weId).put("done", valores.feitas).put("load", valores.carga).put("reps", valores.reps))
    }
    val dados = mensagem.toString().toByteArray()
    Wearable.getCapabilityClient(app).getCapability(APP_CELULAR, CapabilityClient.FILTER_REACHABLE)
      .addOnSuccessListener { achados ->
        val celular = achados.nodes.firstOrNull { it.isNearby } ?: achados.nodes.firstOrNull()
        if (celular == null) {
          fim(false)
          return@addOnSuccessListener
        }
        Wearable.getMessageClient(app).sendMessage(celular.id, CAMINHO_ACAO, dados)
          .addOnSuccessListener { fim(true) }
          .addOnFailureListener { fim(false) }
      }
      .addOnFailureListener { fim(false) }
  }
}

/** O Google Play Services chama com o app aberto ou fechado. */
class ReceptorService : WearableListenerService() {
  override fun onDataChanged(eventos: DataEventBuffer) {
    val ultimo = eventos.lastOrNull { it.dataItem.uri.path == CAMINHO_TREINO } ?: return
    Celular.recebe(this, if (ultimo.type == DataEvent.TYPE_DELETED) null else ultimo.dataItem)
  }
}
