package io.github.kleenpulse.raven

import java.io.Closeable
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

class FakeRaven : Closeable {
    class Ask(val path: String, val headers: Map<String, String>)

    class Answer(val status: Int, val body: String, vararg val headers: String)

    companion object {
        val SIGNED_OUT = Answer(401, """{"ok":false,"error":"Not signed in.","code":"unauthorized"}""")
    }

    private val socket = ServerSocket(0, 10, InetAddress.getLoopbackAddress())
    val url = "http://127.0.0.1:${socket.localPort}"
    val asks = CopyOnWriteArrayList<Ask>()

    @Volatile
    var answer: (Ask) -> Answer = { SIGNED_OUT }

    init {
        thread(isDaemon = true) {
            while (!socket.isClosed) {
                try {
                    socket.accept().use(::serve)
                } catch (e: IOException) {
                    continue
                }
            }
        }
    }

    private fun serve(client: Socket) {
        val lines = client.getInputStream().bufferedReader()
        val first = lines.readLine() ?: return
        val headers = generateSequence { lines.readLine()?.takeIf { it.isNotEmpty() } }
            .associate { it.substringBefore(':').lowercase() to it.substringAfter(':').trim() }
        val ask = Ask(first.split(' ')[1], headers)
        asks.add(ask)
        val reply = answer(ask)
        val body = reply.body.toByteArray()
        val head = listOf("HTTP/1.1 ${reply.status} Answer", "Content-Length: ${body.size}", "Connection: close") + reply.headers
        val out = client.getOutputStream()
        out.write((head.joinToString("\r\n") + "\r\n\r\n").toByteArray() + body)
        out.flush()
    }

    override fun close() = socket.close()
}
