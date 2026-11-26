# dsh-singing · 工作 BGM

![banner](docs/banner.svg)

[![platform](https://img.shields.io/badge/platform-Windows-0078D6)](#requirements)
[![license](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![dsh](https://img.shields.io/badge/DSH-Plugin-5b8cff)](https://github.com/deepseek-ai/deepseek-harness)

> A Windows-only [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin: plays a looping playlist while sessions in the workspaces you choose are working, pauses when everything is idle, and resumes on the next run. It also adds a whale-tail player panel in the session header.

默认工作区里有会话在干活时，循环播放你的播放列表；所有会话都停下来就暂停，下次开工接着放。
右上角「展开底部面板」左边有一个鲸鱼尾按钮（悬停显示「大肥鱼唱歌」），点开就是播放面板。

## 功能

- **跟着工作状态播放**：监听的默认工作区（可多选）里有会话 `running` 就自动播放，全部 `idle` 后约 0.7 秒暂停，下一轮工作开始自动恢复。
- **播放面板**：右上角鲸鱼尾按钮，显示当前歌名、进度、总时长，可拖动进度条，上一首 / 播放暂停 / 下一首。
- **导入 mp3**：面板里点「导入」选择本地音频（mp3 / wav / m4a / flac / ogg），自动加入播放列表并开始播放。
- **删除曲目**：列表里每首歌右侧的垃圾桶；从本插件 songs 目录导入的歌会连文件一起删掉，其他位置的文件只移出列表。
- **工作区多选**：面板下方列出全部 DSH 工作区（标题 + 目录），勾选哪些工作区有会话在跑时播放；正在忙的工作区会标「在忙」。
- **文件名同步**：歌名就是文件名；在资源管理器里改名后，宿主按 NTFS 文件号找回新名字，面板上的歌名跟着更新。
- **整列表循环**：一首放完自动下一首，最后一首放完回到第一首。
- **零 token**：不注册工具、不注入提示、不调用模型，只监听本地事件和读写控制文件。
- **不占资源**：暂停超过 `idleExitMinutes` 后播放进程自动退出；DSH 退出或插件停用时 45 秒内退出，不留孤儿进程。

<p align="center">
  <i>面板：歌名 / 进度 / 拖动 / 切歌 / 暂停 / 导入 / 删除 / 工作区</i>
</p>

## 安装

### 方式一：DSH 插件管理器（推荐）

DSH Desktop → **插件** → **添加插件** → 填入仓库地址：

```text
https://github.com/YuRuhuan/dsh-singing
```

安装后在插件列表里启用 `dsh-singing`（显示名「工作 BGM」）。如果界面没有马上出现新面板，把 DSH 的界面重新加载一次。

### 方式二：本地目录

```bash
git clone https://github.com/YuRuhuan/dsh-singing.git
```

然后在 **插件 → 添加插件** 里填这个本地目录的路径。

## 快速上手

1. 点会话右上角的鲸鱼尾按钮，打开播放面板。
2. 点「导入」选一首本地 mp3 —— 会自动加入列表并开始播放。
3. 在「工作区」里勾上你平时干活的工作区（例如 `default-workspace`）。
4. 之后只要这些工作区里有会话在跑，音乐就会自动响起；全部停下就暂停。

## 配置

首次启动会在 `$DSH_HOME/dsh-singing.json`（一般 `C:\Users\<你>\.dsh\dsh-singing.json`）生成配置：

```json
{
  "audioFile": "",
  "workspacePaths": [],
  "volume": 55,
  "startDelayMs": 300,
  "pauseDelayMs": 700,
  "idleExitMinutes": 20
}
```

| 字段 | 说明 |
| --- | --- |
| `audioFile` | 初始曲目（播放列表为空时使用）。留空则不预置曲目，从面板导入即可。 |
| `workspacePaths` | 触发播放的工作区目录；也可以用面板里的复选框修改。 |
| `volume` | 音量 0–100。 |
| `startDelayMs` | 开始干活后等多久起播。 |
| `pauseDelayMs` | 全部停下后等多久暂停。 |
| `idleExitMinutes` | 暂停多久后关闭播放进程释放内存。 |

运行数据：

- `$DSH_HOME/dsh-singing/playlist.json`：播放列表和当前曲目。
- `$DSH_HOME/dsh-singing/songs/`：从面板导入的音频。
- `%TEMP%\dsh-singing\`：控制文件、进度、播放器日志（`player.log`）。

## 环境要求

- Windows 10 / 11
- 装有 PowerShell 5.1（Windows 自带）和 Windows 媒体组件
- DSH Desktop / Web 界面

插件没有构建步骤，也不需要 `node_modules`：`client.js` 是手写的 `__ModuleLoader__` 模块。

## 工作原理

- 宿主侧（`index.js`）监听 `agent/status` 与 `session/disposed`，按会话工作目录过滤出勾选的工作区，维护播放列表、手动暂停和进度；通过同源接口 `/api/dsh-singing/*` 给网页端读写状态。
- 网页端（`client.js`）注册在 `conversation.session.header.utilities`，只负责界面，音频始终由宿主的 PowerShell 小进程播放。
- `scripts/player.ps1` 常驻单实例，每 250ms 读一次 `control.json`，优先用 WPF `MediaPlayer`（失败时退回 Windows Media Player）完成播放、暂停、拖动和自动下一首。

### HTTP 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/dsh-singing/state` | 播放状态、进度、曲目、工作区列表 |
| POST | `/api/dsh-singing/action` | `play` / `pause` / `next` / `prev` / `select` / `seek` / `remove` / `workspace` / `volume` |
| POST | `/api/dsh-singing/import?name=<文件名>` | 请求体为音频字节，保存并加入播放列表 |

## 常见问题

- **没有声音**：先看 `%TEMP%\dsh-singing\player.log`；确认面板里勾选了工作区，并且这些工作区确实有会话在跑。
- **面板还是旧样子**：客户端会缓存已加载的组件，把面板关掉再点开，或重启一次 DSH。
- **改名后歌名没变**：正在被播放器占用的文件可能无法改名；其他曲目改名会立即同步。
- **为什么仓库里没有自带音乐**：音乐版权原因，仓库不附带任何音频，请自己导入喜欢的歌。

## 许可证

[MIT](LICENSE)

## 说明

- 插件里的鲸鱼尾按钮使用 DSH 官方的 `FishLogo` 图形，仅用于在 DSH 内做入口图标；本项目与 DeepSeek 官方无关。
- 所有数据都在本机，插件不联网、不上传任何内容。
