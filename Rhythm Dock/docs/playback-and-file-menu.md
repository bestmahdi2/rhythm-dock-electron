# Opening tracks and queue mode

Opening the loaded track again restarts it. Other tracks resume their saved position when their duration is at least five minutes, more than ten seconds have elapsed, and more than ten seconds remain. Positions are saved per file, including MP3s, podcasts and remixes.

Enable **Queue mode** in Settings to add files opened through the file manager, Open Files, folders or drag-and-drop to Play Next without starting playback. Multi-file selections retain their supplied order. Turn it off to play opened files immediately. The setting persists across launches.

# File-manager menu

Open **Settings → Library & files → File manager integration** and choose **Enable right-click action**. This installs the action for the current user and app location. Use **Remove action** to undo it. Enable it again after moving the app.

- Windows Explorer: right-click supported audio files. Windows 11 may put the command under **Show more options**.
- macOS Finder: right-click audio files and select the command in **Services** or **Quick Actions**. macOS may require enabling the service in Keyboard settings.
- Linux Dolphin: the command appears in the file context menu. Nautilus and Nemo expose it under **Scripts**. Restart the file manager if necessary. Other file managers are not currently integrated.

The right-click action appends files to the queue and works with Queue mode on or off. Linux scripts filter selected paths by supported extension; the app also filters launch arguments on every platform.

# Lyrics

Under **Settings → Lyrics → Selection & scrolling**, use **Allow text selection** and **Auto-scroll lyrics during playback**. The Lyrics menu also provides both toggles and **Export Lyrics**. Synced lyrics export as LRC with their original timestamps; plain lyrics export as UTF-8 text. Selection and scrolling preferences persist independently. Disabling auto-scroll keeps lyric highlighting active and lets you scroll manually.

Native Finder and Linux file-manager menu registration still needs validation on those operating systems. The generated shell commands are covered by automated execution tests.
