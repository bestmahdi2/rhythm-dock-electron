import AppKit
import Foundation
import MediaPlayer

let application = NSApplication.shared
application.setActivationPolicy(.prohibited)
let center = MPRemoteCommandCenter.shared()
let infoCenter = MPNowPlayingInfoCenter.default()
var locked = false

func send(_ value: [String: Any]) {
    guard !locked, let bytes = try? JSONSerialization.data(withJSONObject: value) else { return }
    FileHandle.standardOutput.write(bytes)
    FileHandle.standardOutput.write(Data([10]))
}
func transport(_ command: MPRemoteCommand, _ name: String) {
    command.addTarget { _ in
        guard !locked else { return .commandFailed }
        send(["command": name])
        return .success
    }
}
transport(center.playCommand, "play")
transport(center.pauseCommand, "pause")
transport(center.togglePlayPauseCommand, "play-pause")
transport(center.stopCommand, "stop")
transport(center.nextTrackCommand, "next")
transport(center.previousTrackCommand, "prev")
center.changePlaybackPositionCommand.addTarget { event in
    guard !locked, let position = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
    send(["command": ["type": "seek", "seconds": position.positionTime]])
    return .success
}
center.changePlaybackRateCommand.supportedPlaybackRates = [0.5, 0.75, 1, 1.25, 1.5, 2]
center.changePlaybackRateCommand.addTarget { event in
    guard !locked, let rate = event as? MPChangePlaybackRateCommandEvent else { return .commandFailed }
    send(["command": ["type": "rate", "value": rate.playbackRate]])
    return .success
}

func update(_ value: [String: Any]) {
    locked = value["locked"] as? Bool ?? false
    let loaded = value["loaded"] as? Bool ?? false
    for command in [center.playCommand, center.pauseCommand, center.togglePlayPauseCommand,
                    center.stopCommand, center.nextTrackCommand, center.previousTrackCommand] {
        command.isEnabled = loaded && !locked
    }
    center.changePlaybackPositionCommand.isEnabled = loaded && !locked
    center.changePlaybackRateCommand.isEnabled = loaded && !locked
    guard value["loaded"] as? Bool == true else {
        infoCenter.nowPlayingInfo = nil
        infoCenter.playbackState = .stopped
        return
    }
    let playing = value["playing"] as? Bool ?? false
    let duration = value["duration"] as? Double ?? 0
    var info: [String: Any] = [
        MPMediaItemPropertyTitle: value["title"] as? String ?? "",
        MPMediaItemPropertyArtist: value["artist"] as? String ?? "",
        MPMediaItemPropertyAlbumTitle: value["album"] as? String ?? "",
        MPMediaItemPropertyPlaybackDuration: duration,
        MPNowPlayingInfoPropertyElapsedPlaybackTime: value["position"] as? Double ?? 0,
        MPNowPlayingInfoPropertyPlaybackRate: playing ? (value["rate"] as? Double ?? 1) : 0,
        MPNowPlayingInfoPropertyDefaultPlaybackRate: 1
    ]
    if let encoded = value["artwork"] as? String, let bytes = Data(base64Encoded: encoded),
       let image = NSImage(data: bytes) {
        info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }
    infoCenter.nowPlayingInfo = info
    infoCenter.playbackState = playing ? .playing : .paused
    for command in [center.playCommand, center.pauseCommand, center.togglePlayPauseCommand,
                    center.stopCommand, center.nextTrackCommand, center.previousTrackCommand] {
        command.isEnabled = !locked
    }
    center.changePlaybackPositionCommand.isEnabled = !locked && duration > 0
    center.changePlaybackRateCommand.isEnabled = !locked
}

DispatchQueue.global(qos: .utility).async {
    while let line = readLine() {
        guard line.utf8.count <= 700000, let data = line.data(using: .utf8),
              let value = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
        DispatchQueue.main.async { update(value) }
    }
    DispatchQueue.main.async {
        infoCenter.nowPlayingInfo = nil
        infoCenter.playbackState = .stopped
        application.terminate(nil)
    }
}
application.run()
