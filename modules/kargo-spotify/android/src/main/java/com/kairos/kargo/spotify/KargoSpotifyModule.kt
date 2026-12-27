package com.kairos.kargo.spotify

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

private const val ON_CHANGE = "onChange"
private const val ART_PX = 144

/** Apps de música que a barra controla. Um novo também entra no <queries> do manifesto. */
private val PLAYERS = linkedMapOf(
  "spotify" to "com.spotify.music",
  "ytmusic" to "com.google.android.apps.youtube.music"
)

/**
 * Lê e controla a música do Spotify ou do YouTube Music deste celular pela sessão de mídia do
 * Android (a mesma da tela de bloqueio): sem login, sem internet e sem conta de desenvolvedor.
 * Pacote e serviço têm "spotify" no nome porque nasceram só com ele; mudar o nome do serviço
 * faria todo mundo perder o acesso já liberado.
 * Todo o estado daqui é mexido só na thread principal.
 */
class KargoSpotifyModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var observing = false
  private var watchingSessions = false

  /** Players abertos agora. Todos são ouvidos, para a barra trocar quando outro começa a tocar. */
  private var players: List<Player> = emptyList()

  /** O da barra: o que está tocando ou, com tudo pausado, o último que tocou. */
  private var current: Player? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val component: ComponentName
    get() = ComponentName(context, SpotifyAccessService::class.java)

  private val sessions: MediaSessionManager
    get() = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager

  private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { list ->
    use(list.orEmpty())
    emit()
  }

  private inner class Player(val id: String, val controller: MediaController) : MediaController.Callback() {
    var art: String? = encodeArt(controller.metadata)
      private set

    val playing: Boolean
      get() = controller.playbackState?.state.let { it == PlaybackState.STATE_PLAYING || it == PlaybackState.STATE_BUFFERING }

    override fun onPlaybackStateChanged(state: PlaybackState?) {
      choose()
      emit()
    }

    override fun onMetadataChanged(metadata: MediaMetadata?) {
      art = encodeArt(metadata)
      emit()
    }

    override fun onSessionDestroyed() {
      controller.unregisterCallback(this)
      players = players - this
      choose()
      emit()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KargoSpotify")

    Events(ON_CHANGE)

    OnStartObserving(ON_CHANGE) {
      main.post {
        observing = true
        connect()
        emit()
      }
    }

    OnStopObserving(ON_CHANGE) {
      main.post { disconnect() }
    }

    OnDestroy {
      main.post { disconnect() }
    }

    AsyncFunction("getState") {
      connect()
      snapshot()
    }.runOnQueue(Queues.MAIN)

    /** false = não há player aberto para receber o comando. */
    AsyncFunction("command") { name: String ->
      connect()
      val controls = current?.controller?.transportControls ?: return@AsyncFunction false
      when (name) {
        "play" -> controls.play()
        "pause" -> controls.pause()
        "next" -> controls.skipToNext()
        "previous" -> controls.skipToPrevious()
        else -> return@AsyncFunction false
      }
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openPlayer") { id: String ->
      val intent = PLAYERS[id]?.let { context.packageManager.getLaunchIntentForPackage(it) }
      intent != null && open(intent)
    }.runOnQueue(Queues.MAIN)

    /** Tela do Android onde se libera o acesso; a do próprio kargo quando existe (Android 11+). */
    AsyncFunction("openAccessSettings") {
      val direct = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && open(
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
          .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString())
      )
      direct || open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }.runOnQueue(Queues.MAIN)

    /** Página do kargo nas configurações, onde fica o "Permitir configurações restritas". */
    AsyncFunction("openAppInfo") {
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
    }.runOnQueue(Queues.MAIN)
  }

  private fun open(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    } catch (_: SecurityException) {
      false
    }

  private fun installed() = PLAYERS.filterValues { context.packageManager.getLaunchIntentForPackage(it) != null }.keys.toList()

  private fun hasAccess(): Boolean =
    Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
      .orEmpty()
      .split(":")
      .any { ComponentName.unflattenFromString(it) == component }

  /** Acha os players abertos. Pode ser chamado à vontade: a liberação pode chegar (ou sair) depois. */
  private fun connect() {
    if (!hasAccess()) {
      release()
      return
    }
    try {
      if (observing && !watchingSessions) {
        sessions.addOnActiveSessionsChangedListener(sessionsListener, component, main)
        watchingSessions = true
      }
      use(sessions.getActiveSessions(component))
    } catch (_: SecurityException) {
      // liberação retirada no meio do caminho
      release()
    }
  }

  /** Troca a lista de players, mantendo os que continuam (e a capa já lida deles). */
  private fun use(list: List<MediaController>) {
    val next = list.mapNotNull { c ->
      val id = PLAYERS.entries.firstOrNull { it.value == c.packageName }?.key ?: return@mapNotNull null
      players.firstOrNull { it.controller.sessionToken == c.sessionToken }
        ?: Player(id, c).also { c.registerCallback(it, main) }
    }
    (players - next.toSet()).forEach { it.controller.unregisterCallback(it) }
    players = next
    choose()
  }

  private fun choose() {
    val now = current?.takeIf { it in players }
    current = if (now?.playing == true) now else players.firstOrNull { it.playing } ?: now ?: players.firstOrNull()
  }

  private fun release() {
    if (watchingSessions) sessions.removeOnActiveSessionsChangedListener(sessionsListener)
    watchingSessions = false
    use(emptyList())
  }

  private fun disconnect() {
    observing = false
    // ao fechar o app o contexto pode já ter ido embora
    if (appContext.reactContext != null) release()
  }

  private fun emit() {
    if (observing && appContext.reactContext != null) sendEvent(ON_CHANGE, snapshot())
  }

  private fun snapshot(): Map<String, Any?> = mapOf(
    "installed" to installed(),
    "access" to hasAccess(),
    "track" to track()
  )

  private fun track(): Map<String, Any?>? {
    val player = current ?: return null
    val metadata = player.controller.metadata ?: return null
    val title = metadata.getString(MediaMetadata.METADATA_KEY_TITLE)
      ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
    if (title.isNullOrBlank()) return null
    val actions = player.controller.playbackState?.actions ?: 0L
    return mapOf(
      "player" to player.id,
      "title" to title,
      "artist" to (
        metadata.getString(MediaMetadata.METADATA_KEY_ARTIST)
          ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
        ).orEmpty(),
      "playing" to player.playing,
      "canNext" to (actions and PlaybackState.ACTION_SKIP_TO_NEXT != 0L),
      "canPrevious" to (actions and PlaybackState.ACTION_SKIP_TO_PREVIOUS != 0L),
      "art" to player.art
    )
  }

  private fun encodeArt(metadata: MediaMetadata?): String? {
    val source = metadata?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
      ?: metadata?.getBitmap(MediaMetadata.METADATA_KEY_ART)
      ?: metadata?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
      ?: return null
    return try {
      val scale = ART_PX.toFloat() / max(source.width, source.height)
      val small = if (scale >= 1f) source else Bitmap.createScaledBitmap(
        source,
        (source.width * scale).roundToInt().coerceAtLeast(1),
        (source.height * scale).roundToInt().coerceAtLeast(1),
        true
      )
      val out = ByteArrayOutputStream()
      small.compress(Bitmap.CompressFormat.JPEG, 80, out)
      "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    } catch (_: RuntimeException) {
      // capa que não dá para ler: a barra fica sem imagem
      null
    }
  }
}
