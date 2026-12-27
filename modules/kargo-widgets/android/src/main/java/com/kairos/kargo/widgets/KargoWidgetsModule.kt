package com.kairos.kargo.widgets

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Recebe do JS os dias treinados (src/db/widgets.ts) e redesenha os widgets da tela inicial. */
class KargoWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KargoWidgets")

    AsyncFunction("update") { json: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      TrainedDays.save(context, json)
      KargoWidget.refreshAll(context)
    }
  }
}
