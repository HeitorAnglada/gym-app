package com.kairos.kargo.relogio

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.GraphicsMode

private const val T0 = 1_800_000_000_000L

private fun estado(fase: String, inicio: Long?, alvo: Int?, nome: String = "Supino inclinado com halteres", carga: Double = 62.5, entre: Boolean = false, amigo: String? = null) = """
  {"header":"série 2 de 4","title":"Descanso","overTitle":null,"text":"x","startedAt":$inicio,"targetSec":$alvo,"actions":[],
   "expiresAt":${T0 + 3_600_000},"friend":${amigo?.let { "\"$it\"" }},"watch":{"alertChannel":"descanso-sv"},
   "detail":{"phase":"$fase","routine":"Treino A1","serie":"série 2 de 4","between":$entre,"weId":"we1","done":1,"name":"$nome","load":$carga,"reps":10,"step":2.5}}"""

/** As regras do estado e uma imagem de cada tela (em build/telas), no tamanho de um relógio redondo. */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class TelasTest {
  private fun foto(nome: String, dp: Int = 225, tela: @Composable () -> Unit) {
    RuntimeEnvironment.setQualifiers("w${dp}dp-h${dp}dp-small-notlong-round-watch-xhdpi-keyshidden-nonav")
    captureRoboImage("build/telas/$nome.png") { Box(Modifier.fillMaxSize().clip(CircleShape)) { Tema(tela) } }
  }

  private fun treino(nome: String, json: String, agora: Long, dp: Int = 225, enviando: Boolean = false, falhou: Boolean = false) {
    val t = Treino.ler(json)!!
    foto(nome, dp) { TelaTreino(t, t.detalhe!!, agora, enviando, falhou, {}, {}) }
  }

  @Test fun telas() {
    treino("1-pronto", estado("pronto", null, null), T0)
    treino("2-serie", estado("serie", T0, null), T0 + 42_000)
    treino("3-descanso", estado("descanso", T0, 90), T0 + 51_000)
    treino("4-hora-da-serie", estado("descanso", T0, 90), T0 + 97_000)
    treino("5-pequeno", estado("descanso", T0, 120, nome = "Crucifixo invertido no peck deck com pegada neutra", carga = 102.5, entre = true), T0 + 64_000, dp = 192, falhou = true)
    treino("5-grande", estado("descanso", T0, 120, nome = "Crucifixo invertido no peck deck com pegada neutra", carga = 102.5, entre = true), T0 + 64_000, dp = 240)
    treino("6-peso-do-corpo", estado("serie", T0, null, nome = "Prancha", carga = 0.0), T0 + 754_000, enviando = true)
    treino("3-descanso-junto", estado("descanso", T0, 90, amigo = "Caio 2/4, sua vez"), T0 + 51_000)
    treino("3-descanso-junto-pequeno", estado("descanso", T0, 90, amigo = "Caio 2/4, sua vez"), T0 + 51_000, dp = 192)
    foto("7-ajuste") { TelaAjuste(Treino.ler(estado("serie", T0, null))!!.detalhe!!, {}, {}, {}) }
    foto("8-ajuste-pequeno", 192) { TelaAjuste(Treino.ler(estado("serie", T0, null, carga = 102.5))!!.detalhe!!, {}, {}, {}) }
    foto("9-vazia-pequeno", 192) { TelaVazia("Nenhum treino aberto", "Inicie o treino no kargo do celular. Lá, em Ajustes, deixe ligado \"Treino no relógio\".") }
  }

  @Test fun estadoDoCelular() {
    val t = Treino.ler(estado("descanso", T0, 90))!!
    assertEquals(51, t.segundos(T0 + 51_900))
    assertFalse(t.passouDoAlvo(T0 + 89_999))
    assertTrue(t.passouDoAlvo(T0 + 90_000))
    assertEquals(.5f, t.fracao(T0 + 45_000)!!, .001f)
    assertTrue(t.avisar)
    assertNull(t.amigo)
    assertEquals("Caio 2/4", Treino.ler(estado("serie", T0, null, amigo = "Caio 2/4"))!!.amigo)
    assertNull(Treino.ler("não é json"))
    assertNull(Treino.ler("""{"title":"Todas as séries feitas","startedAt":null,"targetSec":null,"expiresAt":1,"detail":null}""")!!.detalhe)
  }

  @Test fun rascunho() {
    val d = Treino.ler(estado("serie", T0, null))!!.detalhe!!
    val r = Rascunho.de(d).mudaCarga(2.5).mudaReps(-20)
    assertEquals(65.0, r.carga, .0)
    assertEquals(1, r.reps)
    assertTrue(r.serve(d))
    assertFalse(r.serve(d.copy(feitas = 2)))
    assertEquals(0.0, r.mudaCarga(-100.0).carga, .0)
    assertEquals("62,5", carga(62.5))
    assertEquals("60", carga(60.0))
    assertEquals("12:34", relogio(754))
  }
}
