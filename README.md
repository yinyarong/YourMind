# YourMind

A mind-map app for the Mac, with Excalidraw's drawing tools on the same canvas. Each map is saved as
one Markdown (`.md`) file that still reads as a clean outline in other editors.

![A map in YourMind: a central topic, branches, and a hand-drawn note](docs/readme.png)

- Add topics with Tab (sub-topic), Enter (sibling) or the "+" button.
- Drag a topic anywhere and it stays there.
- Draw arrows, lines, text, shapes and pen strokes; arrows stay attached to topics.
- A terminal panel beside the map, to run tools such as Claude Code on it (installed separately).

This is an early version (0.1.0).

## What you need

- A Mac with Apple Silicon (M1 or later). There is no Intel version.
- macOS 13.3 or later. It has been **tested only on macOS 27.3**.

## Install

YourMind is free and has not been checked by Apple (that needs a paid developer account), so macOS
blocks it the first time. Download it only from
[this project's releases page](https://github.com/yinyarong/YourMind/releases).

1. Download the `.dmg` file, open it and drag **YourMind** to **Applications**.
2. Open YourMind once. macOS says it could not verify the app. Click **Done** (not "Move to Trash").
3. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to
   YourMind. The button is there for about an hour after step 2.
4. Confirm, and enter your Mac's login password.

You do this once for each new version. After an update macOS may ask again for access to folders
such as Documents.

## 安装

YourMind 是免费软件，没有经过 Apple 检查（那需要付费的开发者账号），所以第一次打开会被 macOS 拦住。
请只从[本项目的发布页面](https://github.com/yinyarong/YourMind/releases)下载。
只支持 Apple 芯片（M1 或更新）的 Mac，需要 macOS 13.3 或更高版本，目前只在 macOS 27.3 上测试过。

1. 下载 `.dmg` 文件，打开后把 **YourMind** 拖到 **应用程序** 文件夹。
2. 打开一次 YourMind。系统提示无法验证此应用时，点 **完成**（不要点“移到废纸篓”）。
3. 打开 **系统设置 → 隐私与安全性**，向下滚动，在 YourMind 旁边点 **仍要打开**。
   这个按钮在第 2 步之后大约保留一小时。
4. 确认，并输入这台 Mac 的登录密码。

每个新版本要做一次。更新后，macOS 可能会再次询问是否允许访问“文稿”等文件夹。

## Your maps and backups

- A map is the `.md` file you chose when you made or saved it. Changes are saved automatically.
- **Close the window before quitting.** Cmd+Q can lose the last moment of work (up to about 2
  seconds).
- Backups (up to 20 old versions of each map) are in
  `~/Library/Application Support/com.yourmind.desktop/backups`. In the app: menu →
  **Show backups of this map**.

## Remove everything

Move YourMind from Applications to the Trash. To remove what it stored, also move these to the Trash
(in Finder: **Go → Go to Folder…**). The first one holds your backups.

- `~/Library/Application Support/com.yourmind.desktop`
- `~/Library/WebKit/com.yourmind.desktop`
- `~/Library/Caches/com.yourmind.desktop`
- `~/Library/Preferences/com.yourmind.desktop.plist`

Your map files stay where you saved them.

## The terminal panel

The terminal panel is a real terminal: it runs your own shell, with your own rights, in the map's
folder. It starts only when you open it. An AI tool reads the files it works on, and a map can hold
hidden or visible text written to instruct the tool. **Start AI tools only on maps and folders you
trust**, and read what a tool asks before you approve it.

## Build from source

You need Node.js (tested with 26), Rust (tested with 1.100) and Apple's Command Line Tools.

```sh
npm ci
npm test
npm run tauri build
```

The app is then in `src-tauri/target/release/bundle/`.

## Licence

[MIT](LICENSE). Fonts, libraries and their licences are listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

YourMind is not affiliated with Excalidraw, Anthropic, OpenAI or Google.
