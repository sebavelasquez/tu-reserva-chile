// Video liviano para celular vertical: recorta el centro y exporta H.264 sin audio con faststart.
// Sólo macOS (usa AVFoundation; no requiere instalar ffmpeg).
// Uso: swift app/scripts/recortar-video.swift <entrada.mp4> <salida.mp4> <ancho> <alto> <bitrate_bps>
// Ej. (Conguillío 2026-12-01): swift app/scripts/recortar-video.swift hero.mp4 hero-movil.mp4 608 1080 1100000  → 3,5 MB a 1,4 MB
// En la vista: <source src="/media/x-movil.mp4" type="video/mp4" media="(max-width: 700px) and (orientation: portrait)"> ANTES del <source> grande.
import AVFoundation
import Foundation

let a = CommandLine.arguments
guard a.count == 6, let outW = Int(a[3]), let outH = Int(a[4]), let bitrate = Int(a[5]) else {
  print("uso: cropvideo in out ancho alto bitrate"); exit(1)
}
let inURL = URL(fileURLWithPath: a[1]), outURL = URL(fileURLWithPath: a[2])
try? FileManager.default.removeItem(at: outURL)

let asset = AVURLAsset(url: inURL)
let sem = DispatchSemaphore(value: 0)
var failure: String?

Task {
  do {
    guard let track = try await asset.loadTracks(withMediaType: .video).first else { failure = "sin video"; sem.signal(); return }
    let size = try await track.load(.naturalSize)
    let fps = try await track.load(.nominalFrameRate)
    let duration = try await asset.load(.duration)
    // Escala para cubrir el alto de salida y recorta el centro horizontal.
    let scale = CGFloat(outH) / size.height
    let tx = (CGFloat(outW) - size.width * scale) / 2
    let comp = AVMutableVideoComposition()
    comp.renderSize = CGSize(width: outW, height: outH)
    comp.frameDuration = CMTime(value: 1, timescale: CMTimeScale(max(1, Int32(fps.rounded()))))
    let instr = AVMutableVideoCompositionInstruction()
    instr.timeRange = CMTimeRange(start: .zero, duration: duration)
    let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: track)
    layer.setTransform(CGAffineTransform(scaleX: scale, y: scale).concatenating(CGAffineTransform(translationX: tx, y: 0)), at: .zero)
    instr.layerInstructions = [layer]
    comp.instructions = [instr]

    let reader = try AVAssetReader(asset: asset)
    let rOut = AVAssetReaderVideoCompositionOutput(videoTracks: [track], videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
    rOut.videoComposition = comp
    reader.add(rOut)

    let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true // moov al inicio (faststart)
    let wIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: outW, AVVideoHeightKey: outH,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: bitrate,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        AVVideoMaxKeyFrameIntervalKey: Int(fps.rounded()) * 2,
      ],
    ])
    wIn.expectsMediaDataInRealTime = false
    writer.add(wIn)
    reader.startReading(); writer.startWriting(); writer.startSession(atSourceTime: .zero)
    let q = DispatchQueue(label: "w")
    wIn.requestMediaDataWhenReady(on: q) {
      while wIn.isReadyForMoreMediaData {
        if let buf = rOut.copyNextSampleBuffer() { wIn.append(buf) }
        else {
          wIn.markAsFinished()
          writer.finishWriting {
            if writer.status != .completed { failure = writer.error?.localizedDescription ?? "falló" }
            if reader.status == .failed { failure = reader.error?.localizedDescription }
            sem.signal()
          }
          return
        }
      }
    }
  } catch { failure = error.localizedDescription; sem.signal() }
}
sem.wait()
if let f = failure { print("ERROR:", f); exit(1) }
print("OK", outURL.path)
