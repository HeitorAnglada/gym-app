package com.kairos.kargo.relogio

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.EdgeButton
import androidx.wear.compose.material3.EdgeButtonSize
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text

/** As mesmas cores do app do celular (src/ui/theme.ts). */
private object Cor {
  val cartao = Color(0xFF1E1E1E)
  val linha = Color(0xFF2A2A2A)
  val texto = Color(0xFFEDEDED)
  val texto2 = Color(0xFFB5B5B5)
  val acai = Color(0xFF9B55CC)
  val lilas = Color(0xFFD29BF5)
  val laranja = Color(0xFFFF8A3D)
}

private val numeros = FontFamily(Font(R.font.space_grotesk))

@Composable
fun Tema(conteudo: @Composable () -> Unit) = MaterialTheme(content = conteudo)

@Composable
private fun Linha(texto: String, tamanho: TextUnit, cor: Color = Cor.texto, modifier: Modifier = Modifier, linhas: Int = 1, fonte: FontFamily? = null) =
  Text(texto, modifier, color = cor, fontSize = tamanho, lineHeight = tamanho * 1.15f, textAlign = TextAlign.Center, maxLines = linhas, overflow = TextOverflow.Ellipsis, fontFamily = fonte)

/** As telas foram desenhadas em 225 dp; nos relógios menores, tudo encolhe junto. */
private class Medida(val lado: Dp) {
  private val escala = (lado / 225.dp).coerceIn(.82f, 1.08f)
  val pequeno = lado < 205.dp
  val botao = if (pequeno) EdgeButtonSize.ExtraSmall else EdgeButtonSize.Small
  /** Altura reservada embaixo para o botão da borda. */
  val rodape = if (pequeno) 53.dp else 64.dp
  val textoBotao = if (pequeno) 12.sp else sp(15)
  fun dp(v: Int): Dp = v.dp * escala
  fun sp(v: Int): TextUnit = (v * escala).sp
}

@Composable
fun TelaVazia(titulo: String, texto: String) {
  Column(
    Modifier.fillMaxSize().background(Color.Black).padding(horizontal = 24.dp),
    verticalArrangement = Arrangement.Center,
    horizontalAlignment = Alignment.CenterHorizontally
  ) {
    Linha(titulo, 17.sp, linhas = 2)
    Spacer(Modifier.height(8.dp))
    Linha(texto, 13.sp, Cor.texto2, linhas = 6)
  }
}

/** A tela do treino. `acao`: os mesmos nomes do celular (serie, descanso, mais15). */
@Composable
fun TelaTreino(
  t: Treino,
  d: Treino.Detalhe,
  agora: Long,
  enviando: Boolean,
  falhou: Boolean,
  ajustar: () -> Unit,
  acao: (String) -> Unit
) {
  val passou = t.passouDoAlvo(agora)
  val emSerie = d.fase == Treino.Fase.SERIE
  val destaque = if (passou) Cor.laranja else Cor.acai
  BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
    val m = Medida(maxWidth)
    Anel(t.fracao(agora), destaque)
    Column(Modifier.fillMaxSize().padding(top = m.lado * .08f), horizontalAlignment = Alignment.CenterHorizontally) {
      val topo = if (falhou) "sem resposta" else if (d.aSeguir) "a seguir · ${d.serie.removePrefix("série ")}" else d.serie
      Linha(topo, m.sp(12), if (falhou) Cor.laranja else Cor.texto2, Modifier.width(m.lado * .56f))
      Spacer(Modifier.height(2.dp))
      Linha(d.nome, m.sp(14), modifier = Modifier.width(m.lado * if (m.pequeno) .7f else .76f), linhas = if (m.pequeno || t.amigo != null) 1 else 2)
      if (t.amigo != null) Linha(t.amigo, m.sp(12), Cor.lilas, Modifier.padding(top = 2.dp).width(m.lado * .76f))
      Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
        if (t.inicio != null) {
          Row(verticalAlignment = Alignment.Bottom) {
            Linha(relogio(t.segundos(agora)), m.sp(38), if (passou) Cor.laranja else Cor.texto, fonte = numeros)
            if (t.alvoSeg != null) Linha(" / ${relogio(t.alvoSeg)}", m.sp(14), Cor.texto2, Modifier.padding(bottom = m.dp(6)), fonte = numeros)
          }
        } else {
          Linha(d.rotina, m.sp(26), fonte = numeros)
        }
      }
      Row(horizontalArrangement = Arrangement.spacedBy(m.dp(5)), verticalAlignment = Alignment.CenterVertically) {
        val valores = if (d.carga > 0) "${carga(d.carga)} kg × ${d.reps}" else "${d.reps} reps"
        Pilula(m, valores, Cor.lilas, "$valores, mudar", ajustar)
        if (d.fase == Treino.Fase.DESCANSO && !passou) Pilula(m, "+15s", Cor.texto, "Mais 15 segundos de descanso") { acao("mais15") }
      }
      Spacer(Modifier.height(m.rodape))
    }
    EdgeButton(
      onClick = { acao(if (emSerie) "descanso" else "serie") },
      modifier = Modifier.align(Alignment.BottomCenter),
      buttonSize = m.botao,
      enabled = !enviando,
      colors = ButtonDefaults.buttonColors(
        containerColor = destaque,
        contentColor = if (passou) Color.Black else Color.White,
        disabledContainerColor = Cor.linha,
        disabledContentColor = Cor.texto2
      )
    ) {
      Linha(if (enviando) "enviando…" else if (emSerie) "Descansar" else "Iniciar série", m.textoBotao, Color.Unspecified)
    }
  }
}

/** O descanso correndo pela borda da tela, com a parte de baixo livre para o botão. */
@Composable
private fun Anel(fracao: Float?, cor: Color) {
  if (fracao == null) return
  Canvas(Modifier.fillMaxSize().padding(3.dp)) {
    val traco = 5.dp.toPx()
    val canto = Offset(traco / 2, traco / 2)
    val area = Size(size.width - traco, size.height - traco)
    val estilo = Stroke(traco, cap = StrokeCap.Round)
    drawArc(Cor.linha, 155f, 230f, false, canto, area, style = estilo)
    if (fracao > 0f) drawArc(cor, 155f, 230f * fracao, false, canto, area, style = estilo)
  }
}

@Composable
private fun Pilula(m: Medida, texto: String, cor: Color, descricao: String, toque: () -> Unit) {
  Box(
    Modifier.clip(CircleShape).background(Cor.cartao).clickable(onClick = toque).semantics { contentDescription = descricao }
      .height(m.dp(36)).padding(horizontal = m.dp(11)),
    contentAlignment = Alignment.Center
  ) {
    Linha(texto, m.sp(15), cor, fonte = numeros)
  }
}

/** Carga e repetições da série, com − e + grandes o bastante para o dedo suado. */
@Composable
fun TelaAjuste(d: Treino.Detalhe, mudaCarga: (Double) -> Unit, mudaReps: (Int) -> Unit, pronto: () -> Unit) {
  BackHandler(onBack = pronto)
  BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
    val m = Medida(maxWidth)
    Column(Modifier.fillMaxSize().padding(top = m.lado * .08f), horizontalAlignment = Alignment.CenterHorizontally) {
      Linha(d.serie, m.sp(12), Cor.texto2)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.SpaceEvenly) {
        Ajuste(m, carga(d.carga), "kg", "carga", { mudaCarga(-d.passo) }, { mudaCarga(d.passo) })
        Ajuste(m, d.reps.toString(), "reps", "repetições", { mudaReps(-1) }, { mudaReps(1) })
      }
      Spacer(Modifier.height(m.rodape))
    }
    EdgeButton(
      onClick = pronto,
      modifier = Modifier.align(Alignment.BottomCenter),
      buttonSize = m.botao,
      colors = ButtonDefaults.buttonColors(containerColor = Cor.acai, contentColor = Color.White)
    ) {
      Linha("Pronto", m.textoBotao, Color.Unspecified)
    }
  }
}

@Composable
private fun Ajuste(m: Medida, valor: String, unidade: String, nome: String, menos: () -> Unit, mais: () -> Unit) {
  Row(Modifier.width(m.lado * .86f), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
    Botao(m, "−", "Diminuir $nome", menos)
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
      Linha(valor, m.sp(26), fonte = numeros)
      Linha(unidade, m.sp(11), Cor.texto2)
    }
    Botao(m, "+", "Aumentar $nome", mais)
  }
}

@Composable
private fun Botao(m: Medida, texto: String, descricao: String, toque: () -> Unit) {
  Box(
    Modifier.size(m.dp(48)).clip(CircleShape).background(Cor.cartao).clickable(onClick = toque).semantics { contentDescription = descricao },
    contentAlignment = Alignment.Center
  ) {
    Linha(texto, m.sp(24), Cor.lilas)
  }
}
