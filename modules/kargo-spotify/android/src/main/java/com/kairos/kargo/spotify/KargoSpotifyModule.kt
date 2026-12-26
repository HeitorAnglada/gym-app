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

private const val SPOTIFY = "com.spotify.music"
private const val ON_CHANGE = "onChange"
private const val ART_PX = 144

/**
 * Lê e controla a música do Spotify deste celular pela sessão de mídia do Android
 * (a mesma da tela de bloqueio): sem login, sem internet e sem conta de desenvolvedor.
 * Todo o estado daqui é mexido só na thread principal.
 */
class KargoSpotifyModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var observing = false
  private var watchingSessions = false
  private var controller: MediaController? = null
  private var art: String? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val component: ComponentName
    get() = ComponentName(context, SpotifyAccessService::class.java)

  private val sessions: MediaSessionManager
    get() = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager

  private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { list ->
    use(list?.firstOrNull { it.packageName == SPOTIFY })
    emit()
  }

  private val callback = object : MediaController.Callback() {
    override fun onPlaybackStateChanged(state: PlaybackState?) = emit()

    override fun onMetadataChanged(metadata: MediaMetadata?) {
      art = encodeArt(metadata)
      emit()
    }

    override fun onSessionDestroyed() {
      use(null)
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

    /** false = não há sessão do Spotify para receber o comando. */
    AsyncFunction("command") { name: String ->
      connect()
      val controls = controller?.transportControls ?: return@AsyncFunction false
      when (name) {
        "play" -> controls.play()
        "pause" -> controls.pause()
        "next" -> controls.skipToNext()
        "previous" -> controls.skipToPrevious()
        else -> return@AsyncFunction false
      }
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openSpotify") {
      val intent = context.packageManager.getLaunchIntentForPackage(SPOTIFY)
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

  private fun installed() = context.packageManager.getLaunchIntentForPackage(SPOTIFY) != null

  private fun hasAccess(): Boolean =
    Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
      .orEmpty()
      .split(":")
      .any { ComponentName.unflattenFromString(it) == component }

  /** Acha a sessão do Spotify. Pode ser chamado à vontade: a liberação pode chegar (ou sair) depois. */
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
      use(sessions.getActiveSessions(component).firstOrNull { it.packageName == SPOTIFY })
    } catch (_: SecurityException) {
      // liberação retirada no meio do caminho
      release()
    }
  }

  private fun use(next: MediaController?) {
    if (next?.sessionToken == controller?.sessionToken) return
    controller?.unregisterCallback(callback)
    controller = next
    art = encodeArt(next?.metadata)
    next?.registerCallback(callback, main)
  }

  private fun release() {
    if (watchingSessions) sessions.removeOnActiveSessionsChangedListener(sessionsListener)
    watchingSessions = false
    use(null)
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
    val metadata = controller?.metadata ?: return null
    val title = metadata.getString(MediaMetadata.METADATA_KEY_TITLE)
      ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
    if (title.isNullOrBlank()) return null
    val state = controller?.playbackState
    val actions = state?.actions ?: 0L
    return mapOf(
      "title" to title,
      "artist" to (
        metadata.getString(MediaMetadata.METADATA_KEY_ARTIST)
          ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
        ).orEmpty(),
      "playing" to (state?.state == PlaybackState.STATE_PLAYING || state?.state == PlaybackState.STATE_BUFFERING),
      "canNext" to (actions and PlaybackState.ACTION_SKIP_TO_NEXT != 0L),
      "canPrevious" to (actions and PlaybackState.ACTION_SKIP_TO_PREVIOUS != 0L),
      "art" to art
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
