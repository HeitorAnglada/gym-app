package com.kairos.kargo.relogio

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.wear.compose.material3.SwipeToDismissBox
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
  private val permissao = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
    // o atalho no mostrador só aparece com a permissão
    Aviso.atualiza(this, Celular.guardado(this))
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 33 && savedInstanceState == null) permissao.launch(Manifest.permission.POST_NOTIFICATIONS)
    setContent { Tema { App() } }
  }

  override fun onStart() {
    super.onStart()
    Aviso.naTela = true
    Celular.busca(this)
  }

  override fun onStop() {
    Aviso.naTela = false
    super.onStop()
  }
}

/** Quanto esperar o celular responder a um toque antes de dizer que não deu. */
private const val ESPERA_MS = 8_000L

@Composable
private fun App() {
  val context = LocalContext.current
  val treino by Celular.treino.collectAsStateWithLifecycle()
  val agora = relogioVivo()
  var rascunho by remember { mutableStateOf<Rascunho?>(null) }
  var porMandar by remember { mutableStateOf(false) }
  var ajustando by remember { mutableStateOf(false) }
  var enviando by remember { mutableStateOf(false) }
  var falhou by remember { mutableStateOf(false) }

  fun mandaValores() {
    val r = rascunho
    if (!porMandar || r == null) return
    porMandar = false
    Celular.manda(context, "valores", r) { if (!it) falhou = true }
  }

  // chegou estado novo: o toque valeu, e um rascunho de outra série (ou já gravado) não serve mais
  LaunchedEffect(treino) {
    enviando = false
    falhou = false
    val d = treino?.detalhe
    val r = rascunho
    if (r != null && (d == null || !r.serve(d) || (!porMandar && d.carga == r.carga && d.reps == r.reps))) rascunho = null
    if (d == null) ajustando = false
  }
  // junta os toques seguidos no + e no − num envio só
  LaunchedEffect(rascunho) {
    delay(600)
    mandaValores()
  }
  LaunchedEffect(enviando) {
    if (!enviando) return@LaunchedEffect
    delay(ESPERA_MS)
    enviando = false
    falhou = true
  }

  val t = treino?.takeIf { agora <= it.expira }
  val d = t?.detalhe?.let { det -> rascunho?.takeIf { it.serve(det) }?.let { det.copy(carga = it.carga, reps = it.reps) } ?: det }

  val principal = @Composable {
    when {
      t == null -> TelaVazia("Nenhum treino aberto", "Inicie o treino no kargo do celular. Lá, em Ajustes, deixe ligado \"Treino no relógio\".")
      d == null -> TelaVazia("Todas as séries feitas", "Finalize o treino no celular.")
      else -> TelaTreino(t, d, agora, enviando, falhou, ajustar = { ajustando = true }) { acao ->
        mandaValores()
        falhou = false
        enviando = true
        Celular.manda(context, acao) { ok ->
          if (!ok) {
            enviando = false
            falhou = true
          }
        }
      }
    }
  }

  if (ajustando && d != null) {
    SwipeToDismissBox(onDismissed = { ajustando = false }) { fundo ->
      if (fundo) principal()
      else TelaAjuste(
        d,
        mudaCarga = { rascunho = (rascunho?.takeIf { r -> r.serve(d) } ?: Rascunho.de(d)).mudaCarga(it); porMandar = true },
        mudaReps = { rascunho = (rascunho?.takeIf { r -> r.serve(d) } ?: Rascunho.de(d)).mudaReps(it); porMandar = true },
        pronto = { mandaValores(); ajustando = false }
      )
    }
  } else {
    principal()
  }
}

/** A hora, atualizada na virada de cada segundo enquanto o app está na tela. */
@Composable
private fun relogioVivo(): Long {
  var agora by remember { mutableLongStateOf(System.currentTimeMillis()) }
  val dono = LocalLifecycleOwner.current
  LaunchedEffect(dono) {
    dono.repeatOnLifecycle(Lifecycle.State.STARTED) {
      while (true) {
        agora = System.currentTimeMillis()
        val inicio = Celular.treino.value?.inicio ?: 0
        delay(1000 - Math.floorMod(agora - inicio, 1000L) + 10)
      }
    }
  }
  return agora
}
