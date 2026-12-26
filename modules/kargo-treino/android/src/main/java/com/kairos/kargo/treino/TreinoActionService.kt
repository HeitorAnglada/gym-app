package com.kairos.kargo.treino

import android.content.Intent
import android.os.Bundle
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Toque num botão da notificação: roda a tarefa JS "kargo-treino" (src/ui/aoVivoTask.ts), com o
 * app aberto, fechado ou a tela bloqueada. As regras do treino ficam só no JS.
 */
class TreinoActionService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val action = intent?.getStringExtra(EXTRA_ACTION) ?: return null
    val data = Arguments.fromBundle(Bundle().apply { putString("action", action) })
    return HeadlessJsTaskConfig("kargo-treino", data, 20_000, true)
  }

  companion object {
    const val EXTRA_ACTION = "action"
  }
}
