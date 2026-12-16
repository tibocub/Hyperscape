package org.hyperscape.app

import android.content.Context
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import org.json.JSONObject
import to.holepunch.bare.kit.Ipc
import to.holepunch.bare.kit.Worklet
import java.io.ByteArrayOutputStream

// A Bare worklet spoken to in JSON lines. Create and send on the main thread; messages arrive on it.
class Bare(context: Context, bundle: String, args: List<String>, var onMessage: (JSONObject) -> Unit) {
  private val worklet = Worklet(context)
  private val scope = MainScope()
  private val outbox = Channel<ByteArray>(Channel.UNLIMITED)

  init {
    worklet.start("/$bundle", context.assets.open(bundle).use { it.readBytes() }, args)
    val ipc = Ipc(worklet)
    scope.launch { for (bytes in outbox) ipc.write(bytes) }
    scope.launch {
      val line = ByteArrayOutputStream()
      ipc.data.collect { chunk ->
        var from = 0
        for (i in chunk.indices) {
          if (chunk[i] != '\n'.code.toByte()) continue
          line.write(chunk, from, i - from)
          from = i + 1
          val text = line.toString("UTF-8")
          line.reset()
          onMessage(JSONObject(text))
        }
        line.write(chunk, from, chunk.size - from)
      }
    }
  }

  fun send(message: JSONObject) {
    outbox.trySend((message.toString() + "\n").toByteArray())
  }

  fun suspend() = worklet.suspend()
  fun resume() = worklet.resume()
}
