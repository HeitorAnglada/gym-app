package com.kairos.kargo.treino

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Liga, atualiza e desliga a notificação do treino. O que mostrar vem pronto do JS (src/db/aoVivo.ts). */
class KargoTreinoModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("KargoTreino")

    /** Devolve false se o Android não deixou ligar agora (app em segundo plano). */
    AsyncFunction("show") { json: String ->
      LiveState.save(context, json)
      val state = LiveState.load(context)
      Companheiro.publish(context, json.takeIf { state?.watch != null })
      Relogio.sync(context, state)
      val running = TreinoService.running
      if (running != null) {
        running.update()
        return@AsyncFunction true
      }
      try {
        ContextCompat.startForegroundService(context, Intent(context, TreinoService::class.java))
        true
      } catch (_: IllegalStateException) {
        false
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("hide") {
      LiveState.clear(context)
      Companheiro.publish(context, null)
      Relogio.sync(context, null)
      // Pelo próprio serviço: pará-lo de fora antes do startForeground derruba o app.
      TreinoService.running?.update()
      Unit
    }.runOnQueue(Queues.MAIN)

    /** A tela viu o descanso chegar ao alvo: avisa já, sem esperar o alarme. */
    AsyncFunction("restOver") {
      Relogio.restOver(context)
    }.runOnQueue(Queues.MAIN)

    /** Duas notificações de teste em 10 s. O canal do aviso já precisa existir. */
    AsyncFunction("testWatch") { alertChannel: String ->
      Relogio.scheduleTest(context, alertChannel)
    }.runOnQueue(Queues.MAIN)
  }
}
