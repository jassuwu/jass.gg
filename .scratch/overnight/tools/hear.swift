// What the app itself hears in a clip, with the time of every word.
//
// This is where `HEARD` in src/scripts/demos/dictate/take.ts came from: the
// same recogniser andrew-dictate ships (Parakeet v3, through FluidAudio), run
// on public/sounds/andrew-dictate.mp3. Nothing is downloaded: it uses the
// models the app has already put on this Mac, and says so if they are missing.
//
//   swift package init --type executable --name hear
//   (depend on github.com/FluidInference/FluidAudio, same version as the app)
//   cp hear.swift Sources/hear/main.swift && swift run -c release hear clip.wav
import FluidAudio
import Foundation

let version = AsrModelVersion.v3
let dir = AsrModels.defaultCacheDirectory(for: version)
guard AsrModels.modelsExist(at: dir, version: version) else {
  print("no models at \(dir.path). open andrew-dictate once.")
  exit(1)
}
let asr = AsrManager(
  config: .default, models: try await AsrModels.load(from: dir, version: version))
let layers = await asr.decoderLayerCount
for path in CommandLine.arguments.dropFirst() {
  let samples = try AudioConverter().resampleAudioFile(URL(fileURLWithPath: path))
  var state = TdtDecoderState.make(decoderLayers: layers)
  let heard = try await asr.transcribe(samples, decoderState: &state)
  print("\(path): \(heard.text)")
  for word in buildWordTimings(from: heard.tokenTimings ?? []) { print("  ", word) }
}
