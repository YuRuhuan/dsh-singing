# 工作 BGM（dsh-singing）

默认工作区里有会话在干活时，循环播放播放列表里的歌；所有会话都停下来就暂停，下次开工接着放。
右上角「展开底部面板」左边有一个鲸鱼尾按钮（悬停显示「大肥鱼唱歌」），点开就是播放面板。

## 行为

- **什么时候响**：宿主发出 `agent/status` = `running`，且这个会话的工作目录在「默认工作区」里。子代理会话只要也在这个目录下，同样算作在干活。
- **什么时候停**：默认工作区里没有任何 running 的会话，等待 `pauseDelayMs`（默认 0.7 秒）后暂停。同一轮里连续的小停顿不会打断音乐。
- **再次开工**：从暂停的位置继续播，不从头开始。新的一轮工作开始时会清掉手动暂停，自动恢复。
- **循环**：一首放完自动切下一首；只有一首时循环这一首。
- **长暂停自动退出**：暂停超过 `idleExitMinutes`（默认 20 分钟）后关闭播放进程释放内存；下次播放会从上次进度继续。DSH 退出或插件被停用时，控制文件不再刷新，播放进程最多 45 秒内自行退出。

## 右上角播放面板

- 图标：DSH 官方新版鲸鱼尾（`FishLogo` 路径），播放中右下角有一个小圆点。
- 悬停提示：「大肥鱼唱歌」。
- 点击展开：当前歌名、播放进度、可拖动的进度条、当前时间 / 总时长、上一首、播放 / 暂停、下一首、导入按钮、曲目列表（点条目直接切换）。
- **导入**：选择本地 mp3（也接受 wav/m4a/flac/ogg），上传到 `$DSH_HOME/dsh-singing/songs/` 并自动加入列表、切到这首开始播。
- **删除**：曲目右侧的垃圾桶把这首移出列表；如果是导入到 songs 目录的歌，会同时删掉文件，其他位置的文件只移出列表。
- **工作区**：列表下方读取全部 DSH 工作区（标题 + 目录），勾选哪些工作区有会话在跑时播放；正在跑的工作区会标「在忙」。勾选结果保存到配置的 `workspacePaths`，不选任何工作区时只响应手动播放。
- **歌名 = 文件名**：面板显示磁盘上的文件名；在资源管理器里改名后，宿主按 NTFS 文件号找回新名字，进度条上的歌名会跟着更新。
- 面板只显示在会话标题栏右侧；点击面板外或按 Esc 关闭。

## 配置文件

首次启动自动生成 `$DSH_HOME/dsh-singing.json`（一般就是 `C:\Users\<你>\.dsh\dsh-singing.json`）：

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
| `audioFile` | 初始曲目（播放列表为空时使用）；留空用插件自带的 `assets/let-me-go.mp3`。 |
| `workspacePaths` | 触发播放的工作区目录；也可以用面板里的复选框修改。 |
| `volume` | 音量 0–100。 |
| `startDelayMs` | 开始干活后等多久起播。 |
| `pauseDelayMs` | 全部停下后等多久暂停。 |
| `idleExitMinutes` | 暂停多久后关闭播放进程。 |

运行数据：

- `$DSH_HOME/dsh-singing/playlist.json`：播放列表和当前曲目。
- `$DSH_HOME/dsh-singing/songs/`：导入的歌。
- `%TEMP%\dsh-singing\control.json`、`status.json`、`player.pid`、`player.log`：宿主与播放进程之间的控制、进度和日志。

## 接口

网页端与宿主只走同源 HTTP：

- `GET /api/dsh-singing/state`：播放状态、进度、时长、曲目列表、工作区是否在忙。
- `POST /api/dsh-singing/action`：`{ action: 'play' | 'pause' | 'next' | 'prev' | 'select' | 'seek' | 'remove' | 'workspace' | 'volume', ... }`。
- `POST /api/dsh-singing/import?name=<文件名>`：请求体为音频字节，保存到 songs 目录并加入列表。

## 实现

- `index.js`：宿主侧监听 `agent/status` / `session/disposed`，维护工作区过滤、播放列表、手动暂停和进度；注册上面的接口；每 10 秒刷新控制文件心跳。
- `scripts/player.ps1`：常驻 PowerShell 播放器（单实例互斥锁），每 250ms 读控制文件，优先 WPF `MediaPlayer` 播放，失败时退回 Windows Media Player；负责播放、暂停、续播、拖动进度和自动下一首。
- `client.js`：网页端，注册在 `conversation.session.header.utilities`（order 9，正好在「展开底部面板」左边）。

## 限制

- 仅 Windows（依赖 PowerShell 与 Windows 媒体组件）。
- 音乐跟随「默认工作区」的会话；其他工作区（如 QQ 桥、B 站挂机）在跑不会触发。
- 正在播放的文件被资源管理器占用时可能无法改名；其他曲目改名会立即同步。
- 若宿主没有音频输出权限，`%TEMP%\dsh-singing\player.log` 会给出 `wpf failed` / `wmp` 记录。
