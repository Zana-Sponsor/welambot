/* global AudioWorkletProcessor, registerProcessor */
// The voice recorder's microphone tap (src/lib/audio.ts). It runs in the browser's audio thread, so it does only
// one thing: collect the samples and hand the page a block of 2,048 of them at a time. A real file of the site's own
// (not a blob: or inline script), so the page's security policy needs no `unsafe-inline` for it.
class WelambotRecorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(2048)
    this.filled = 0
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) {
      let at = 0
      while (at < channel.length) {
        const take = Math.min(channel.length - at, this.block.length - this.filled)
        this.block.set(channel.subarray(at, at + take), this.filled)
        this.filled += take
        at += take
        if (this.filled === this.block.length) {
          this.port.postMessage(this.block, [this.block.buffer])
          this.block = new Float32Array(2048)
          this.filled = 0
        }
      }
    }
    // Keeps running until the page disconnects it.
    return true
  }
}

registerProcessor('welambot-recorder', WelambotRecorder)
