/**
 * dsh-singing — 默认工作区有会话在干活时循环播放播放列表里的歌。
 *
 * 宿主半程：
 * - 观察 `agent/status`，按会话 cwd 过滤默认工作区；
 * - 维护播放列表、当前曲目、手动暂停、播放进度；
 * - 通过 /api/dsh-singing/* 给网页端提供状态与操作（播放 / 暂停 / 上一首 / 下一首 /
 *   拖动进度 / 导入 mp3），网页端只做界面，音频始终由宿主的 PowerShell 小进程播放；
 * - 文件改名：按 NTFS ino 找回新文件名，界面上的歌名随磁盘上的文件名实时更新。
 *
 * 不注册工具、不注入系统提示、不调用模型：日常运行零 token。
 */
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-singing'
export const inject = ['sessions', 'webServer']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLAYER_SCRIPT = path.join(HERE, 'scripts', 'player.ps1')
const BUNDLED_AUDIO = path.join(HERE, 'assets', 'let-me-go.mp3')
const IS_WINDOWS = process.platform === 'win32'
const POWERSHELL = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : 'powershell.exe'

const DEFAULTS = {
  audioFile: '',
  workspacePaths: [],
  volume: 55,
  startDelayMs: 300,
  pauseDelayMs: 700,
  idleExitMinutes: 20,
}

const API = '/api/dsh-singing'
const STATE_DIR = path.join(os.tmpdir(), 'dsh-singing')
const CONTROL_FILE = path.join(STATE_DIR, 'control.json')
const STATUS_FILE = path.join(STATE_DIR, 'status.json')
const PID_FILE = path.join(STATE_DIR, 'player.pid')

const dshHome = () => process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const CONFIG_FILE = path.join(dshHome(), 'dsh-singing.json')
const DATA_DIR = path.join(dshHome(), 'dsh-singing')
const PLAYLIST_FILE = path.join(DATA_DIR, 'playlist.json')
const SONGS_DIR = path.join(DATA_DIR, 'songs')

/** Normalize a directory for comparison (Windows paths are case-insensitive). */
function canonical(dir) {
  try {
    return path.resolve(String(dir)).replace(/[\\/]+$/, '').toLowerCase()
  } catch {
    return String(dir).toLowerCase()
  }
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

function loadConfig() {
  if (!existsSync(CONFIG_FILE)) {
    try {
      mkdirSync(path.dirname(CONFIG_FILE), { recursive: true })
      writeFileSync(CONFIG_FILE, `${JSON.stringify(DEFAULTS, null, 2)}\n`, 'utf8')
    } catch {
      // A read-only home is not fatal: defaults still work.
    }
  }
  const stored = readJson(CONFIG_FILE)
  const merged = { ...DEFAULTS, ...(stored && typeof stored === 'object' ? stored : {}) }
  const paths = Array.isArray(merged.workspacePaths)
    ? merged.workspacePaths.filter((item) => typeof item === 'string' && item.trim())
    : []
  return {
    audioFile: typeof merged.audioFile === 'string' ? merged.audioFile.trim() : '',
    workspacePaths: paths,
    volume: clampNumber(merged.volume, 0, 100, DEFAULTS.volume),
    startDelayMs: clampNumber(merged.startDelayMs, 0, 30_000, DEFAULTS.startDelayMs),
    pauseDelayMs: clampNumber(merged.pauseDelayMs, 0, 30_000, DEFAULTS.pauseDelayMs),
    idleExitMinutes: clampNumber(merged.idleExitMinutes, 1, 600, DEFAULTS.idleExitMinutes),
  }
}

function fileIno(file) {
  try {
    return String(statSync(file, { bigint: true }).ino)
  } catch {
    return null
  }
}

function makeTrack(file) {
  return { path: path.resolve(file), ino: fileIno(file) }
}

function sanitizeFileName(name) {
  const base = String(name || '').split(/[\\/]/).pop() || 'track.mp3'
  const cleaned = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim()
  return (cleaned || 'track.mp3').slice(0, 160)
}

function uniqueDestination(dir, name) {
  const parsed = path.parse(name)
  let candidate = path.join(dir, name)
  let counter = 2
  while (existsSync(candidate)) {
    candidate = path.join(dir, `${parsed.name} (${counter})${parsed.ext}`)
    counter += 1
  }
  return candidate
}

function writeControl(payload) {
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    const temporary = `${CONTROL_FILE}.tmp`
    writeFileSync(temporary, JSON.stringify(payload), 'utf8')
    renameSync(temporary, CONTROL_FILE)
  } catch {
    // The player may be missing; nothing else depends on the write.
  }
}

function helperAlive() {
  try {
    const pid = Number(readFileSync(PID_FILE, 'utf8').trim())
    if (!Number.isInteger(pid) || pid <= 0) return false
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      return error?.code === 'EPERM'
    }
  } catch {
    return false
  }
}

export function apply(ctx) {
  if (!IS_WINDOWS) return
  if (!existsSync(PLAYER_SCRIPT)) return

  const logger = (() => {
    try {
      return typeof ctx.logger === 'function' ? ctx.logger('dsh-singing') : ctx.logger
    } catch {
      return null
    }
  })()
  const log = (level, message) => {
    try {
      logger?.[level]?.(message)
    } catch {
      // Logging must never break playback control.
    }
  }
  log('info', 'dsh-singing loaded (with player panel)')

  let config = loadConfig()
  let workspaceSet = new Set(config.workspacePaths.map(canonical))
  const runningAgents = new Set()

  /** @type {{ path: string, ino: string | null }[]} */
  let tracks = []
  let index = 0
  let userPaused = false
  let manualWanted = false
  let seekToken = 0
  let seekMs = 0
  let indexToken = 0
  let appliedPlaying = false
  let lastStatus = null
  let controlUpdatedAt = 0
  let disposed = false
  let startTimer = null
  let pauseTimer = null

  // ---- persistence -------------------------------------------------------
  function savePlaylist() {
    try {
      mkdirSync(DATA_DIR, { recursive: true })
      writeFileSync(
        PLAYLIST_FILE,
        `${JSON.stringify({ index, tracks: tracks.map(({ path: p, ino }) => ({ path: p, ino })) }, null, 2)}\n`,
        'utf8',
      )
    } catch {
      // ignore write failures
    }
  }

  function clampIndex(value) {
    const number = Number(value)
    if (!Number.isInteger(number) || number < 0) return 0
    return tracks.length > 0 ? number % tracks.length : 0
  }

  function loadPlaylist() {
    const stored = readJson(PLAYLIST_FILE)
    if (stored && Array.isArray(stored.tracks)) {
      tracks = stored.tracks
        .filter((track) => track && typeof track.path === 'string' && track.path)
        .map((track) => ({ path: path.resolve(track.path), ino: track.ino ? String(track.ino) : null }))
      index = clampIndex(stored.index)
    }
    if (tracks.length === 0) {
      const legacy = config.audioFile || BUNDLED_AUDIO
      if (existsSync(legacy)) tracks = [makeTrack(legacy)]
      index = 0
    }
    for (const track of tracks) if (!track.ino) track.ino = fileIno(track.path)
  }

  // ---- helper status -----------------------------------------------------
  function readStatus() {
    const status = readJson(STATUS_FILE)
    lastStatus = status && typeof status === 'object' ? status : null
    return lastStatus
  }

  /** Adopt a track the player advanced to on its own (track end). */
  function adoptStatusIndex() {
    const status = lastStatus
    if (!status) return
    const seen = Number(status.seenUpdatedAt) || 0
    const next = Number(status.index)
    if (!seen) return
    if (seen === controlUpdatedAt && Number.isInteger(next) && next >= 0 && next < tracks.length && next !== index) {
      index = next
      savePlaylist()
    }
  }

  /** If a track file was renamed, find the new name through its NTFS file id. */
  function syncRenamedTracks() {
    let changed = false
    for (const track of tracks) {
      if (!track.path) continue
      try {
        statSync(track.path)
        if (!track.ino) track.ino = fileIno(track.path)
        continue
      } catch {
        // missing: try to find the renamed file in its directory
      }
      if (!track.ino) continue
      const dir = path.dirname(track.path)
      let found = null
      try {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isFile()) continue
          const candidate = path.join(dir, entry.name)
          if (fileIno(candidate) === track.ino) {
            found = candidate
            break
          }
        }
      } catch {
        // directory unreadable
      }
      if (found && found !== track.path) {
        track.path = found
        changed = true
      }
    }
    if (changed) {
      savePlaylist()
      adoptStatusIndex()
      const status = readStatus()
      seekMs = Math.max(0, Math.trunc(Number(status?.positionMs) || 0))
      seekToken += 1
      applyControl(false)
    }
  }

  // ---- control -----------------------------------------------------------
  function desiredPlaying() {
    return !userPaused && (runningAgents.size > 0 || manualWanted)
  }

  function ensureHelper() {
    if (helperAlive()) return
    try {
      mkdirSync(STATE_DIR, { recursive: true })
      const child = spawn(
        POWERSHELL,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Sta',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          PLAYER_SCRIPT,
          '-ControlPath',
          CONTROL_FILE,
        ],
        { cwd: HERE, windowsHide: true, stdio: 'ignore' },
      )
      child.on('error', () => {})
      child.unref()
      log('info', 'player started')
    } catch (error) {
      log('warn', `player failed to start: ${error?.message ?? error}`)
    }
  }

  function applyControl(allowResume = true) {
    if (disposed) return
    const wasAlive = helperAlive()
    if (!wasAlive && allowResume && desiredPlaying()) {
      // A paused player that has already exited lost its position; resume from the last sample.
      const last = readStatus()?.positionMs
      if (Number(last) > 500 && seekMs === 0) {
        seekMs = Math.trunc(Number(last))
        seekToken += 1
      }
    }
    const payload = {
      state: desiredPlaying() ? 'playing' : 'paused',
      tracks: tracks.map((track) => track.path),
      index,
      indexToken,
      seekToken,
      seekMs,
      volume: config.volume,
      idleExitMinutes: config.idleExitMinutes,
      hostPid: process.pid,
      updatedAt: Date.now(),
    }
    controlUpdatedAt = payload.updatedAt
    appliedPlaying = payload.state === 'playing'
    writeControl(payload)
    if (appliedPlaying) ensureHelper()
  }

  function evaluate() {
    if (disposed) return
    const desired = desiredPlaying()
    if (desired) {
      if (pauseTimer !== null) {
        clearTimeout(pauseTimer)
        pauseTimer = null
      }
      if (appliedPlaying || startTimer !== null) return
      startTimer = setTimeout(() => {
        startTimer = null
        if (desiredPlaying()) applyControl()
      }, config.startDelayMs)
      startTimer.unref?.()
    } else {
      if (startTimer !== null) {
        clearTimeout(startTimer)
        startTimer = null
      }
      if (!appliedPlaying || pauseTimer !== null) return
      pauseTimer = setTimeout(() => {
        pauseTimer = null
        if (!desiredPlaying()) applyControl()
      }, config.pauseDelayMs)
      pauseTimer.unref?.()
    }
  }

  function trackCount() {
    return tracks.length
  }

  function currentTrack() {
    return tracks[index] || null
  }

  function updateConfig(patch) {
    config = { ...config, ...patch }
    try {
      const stored = readJson(CONFIG_FILE) || {}
      writeFileSync(CONFIG_FILE, `${JSON.stringify({ ...stored, ...patch }, null, 2)}\n`, 'utf8')
    } catch {
      // ignore config write failures
    }
  }

  function workspaceBusy(target) {
    const key = canonical(target)
    for (const id of runningAgents) {
      try {
        const session = ctx.sessions.get(id)
        if (session && canonical(session.header?.cwd) === key) return true
      } catch {
        // ignore
      }
    }
    return false
  }

  /** Workspaces the user can choose as the trigger, with live busy state. */
  function workspaceEntries() {
    const map = new Map()
    try {
      const registry = ctx.get('workspaceRegistry')
      for (const workspace of registry?.list?.() ?? []) {
        const dir = typeof workspace?.path === 'string' ? workspace.path : ''
        if (!dir) continue
        map.set(canonical(dir), {
          id: String(workspace.id),
          title: String(workspace.title || path.basename(dir)),
          path: dir,
        })
      }
    } catch {
      // registry unavailable
    }
    for (const dir of config.workspacePaths) {
      const key = canonical(dir)
      if (!map.has(key)) map.set(key, { id: `path:${key}`, title: path.basename(dir), path: dir })
    }
    const list = [...map.values()].map((workspace) => ({
      ...workspace,
      selected: workspaceSet.has(canonical(workspace.path)),
      busy: workspaceBusy(workspace.path),
    }))
    list.sort((a, b) =>
      Number(b.selected) - Number(a.selected)
      || Number(b.busy) - Number(a.busy)
      || a.title.localeCompare(b.title, 'zh-CN'),
    )
    return list
  }

  /** Rebuild the running set after the workspace selection changed. */
  function refreshRunningAgents() {
    runningAgents.clear()
    try {
      const agents = ctx.get('agents')
      for (const agent of agents?.list?.() ?? []) {
        if (belongs(agent) && isRunning(agent)) runningAgents.add(String(agent.id))
      }
    } catch {
      // ignore
    }
  }

  function selectIndex(next, options = {}) {
    if (trackCount() === 0) return
    adoptStatusIndex()
    index = ((Number(next) % trackCount()) + trackCount()) % trackCount()
    indexToken += 1
    seekToken += 1
    seekMs = 0
    if (options.resume !== false) {
      userPaused = false
      if (runningAgents.size === 0) manualWanted = true
    }
    savePlaylist()
    applyControl(false)
    evaluate()
  }

  function applyAction(action) {
    const body = action && typeof action === 'object' ? action : {}
    const name = String(body.action || '')
    if (name === 'play') {
      config = loadConfig()
      userPaused = false
      if (runningAgents.size === 0) manualWanted = true
      applyControl()
      return
    }
    if (name === 'pause') {
      userPaused = true
      manualWanted = false
      applyControl()
      return
    }
    if (name === 'next') return selectIndex(index + 1)
    if (name === 'prev') return selectIndex(index - 1)
    if (name === 'select') return selectIndex(Math.trunc(Number(body.index) || 0))
    if (name === 'seek') {
      seekMs = Math.max(0, Math.trunc(Number(body.positionMs) || 0))
      seekToken += 1
      applyControl(false)
      return
    }
    if (name === 'volume') {
      updateConfig({ volume: clampNumber(body.volume, 0, 100, config.volume) })
      applyControl(false)
      return
    }
    if (name === 'workspace') {
      const target = typeof body.path === 'string' ? body.path.trim() : ''
      if (!target) return
      const enabled = body.enabled !== false
      const next = new Map(config.workspacePaths.map((dir) => [canonical(dir), dir]))
      if (enabled) next.set(canonical(target), target)
      else next.delete(canonical(target))
      const paths = [...next.values()]
      updateConfig({ workspacePaths: paths })
      workspaceSet = new Set(paths.map(canonical))
      if (enabled) userPaused = false
      refreshRunningAgents()
      evaluate()
      return
    }
    if (name === 'remove') {
      removeTrack(body.index)
    }
  }

  function removeTrack(target) {
    const at = Math.trunc(Number(target))
    if (!Number.isInteger(at) || at < 0 || at >= tracks.length) return
    const track = tracks[at]
    const isCurrent = at === index
    let insideSongs = false
    try {
      insideSongs = path.resolve(track.path).toLowerCase().startsWith(`${path.resolve(SONGS_DIR).toLowerCase()}${path.sep}`)
    } catch {
      // ignore
    }
    tracks.splice(at, 1)
    // Imported songs live in the plugin's own folder; other files stay on disk.
    if (insideSongs) {
      try {
        unlinkSync(track.path)
      } catch {
        // ignore
      }
    }
    if (tracks.length === 0) {
      index = 0
      seekMs = 0
      seekToken += 1
      indexToken += 1
      userPaused = true
      manualWanted = false
      savePlaylist()
      applyControl(false)
      return
    }
    if (isCurrent) {
      index = at % tracks.length
      indexToken += 1
      seekToken += 1
      seekMs = 0
    } else if (at < index) {
      index -= 1
    }
    savePlaylist()
    applyControl(false)
    evaluate()
  }

  function handleImport(name, buffer) {
    mkdirSync(SONGS_DIR, { recursive: true })
    const destination = uniqueDestination(SONGS_DIR, sanitizeFileName(name))
    writeFileSync(destination, buffer)
    tracks.push(makeTrack(destination))
    index = tracks.length - 1
    indexToken += 1
    seekToken += 1
    seekMs = 0
    userPaused = false
    manualWanted = true
    savePlaylist()
    applyControl(false)
    evaluate()
    log('info', `imported ${path.basename(destination)}`)
  }

  // ---- state payload -----------------------------------------------------
  function statePayload() {
    syncRenamedTracks()
    adoptStatusIndex()
    const status = readStatus()
    const track = currentTrack()
    const playing = appliedPlaying && desiredPlaying()
    return {
      working: runningAgents.size > 0,
      playing,
      userPaused,
      manual: manualWanted,
      index,
      tracks: tracks.map((item) => {
        const exists = (() => {
          try {
            statSync(item.path)
            return true
          } catch {
            return false
          }
        })()
        return { name: path.basename(item.path), path: item.path, exists }
      }),
      positionMs: Math.max(0, Math.trunc(Number(status?.positionMs) || 0)),
      durationMs: Math.max(0, Math.trunc(Number(status?.durationMs) || 0)),
      engine: status?.engine || null,
      error: status?.error || null,
      sampledAt: Number(status?.updatedAt) || 0,
      volume: config.volume,
      name: track ? path.basename(track.path) : '',
      idleExitMinutes: config.idleExitMinutes,
      workspaces: workspaceEntries(),
    }
  }

  function sendJson(res, code, body) {
    const bytes = Buffer.from(JSON.stringify(body), 'utf8')
    res.writeHead(code, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(bytes.length),
      'cache-control': 'no-store',
    })
    res.end(bytes)
  }

  function readRawBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > limit) {
          req.destroy()
          reject(new Error('file too large'))
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks)))
      req.on('error', reject)
    })
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = url.pathname.slice(API.length) || '/'
    try {
      if (route === '/state' && req.method === 'GET') {
        return sendJson(res, 200, statePayload())
      }
      if (route === '/action' && req.method === 'POST') {
        const raw = await readRawBody(req, 1024 * 1024)
        let body = {}
        try {
          body = raw.length ? JSON.parse(raw.toString('utf8')) : {}
        } catch {
          body = {}
        }
        applyAction(body)
        return sendJson(res, 200, statePayload())
      }
      if (route === '/import' && req.method === 'POST') {
        const name = url.searchParams.get('name') || 'track.mp3'
        const raw = await readRawBody(req, 80 * 1024 * 1024)
        if (raw.length === 0) return sendJson(res, 400, { error: 'empty file' })
        handleImport(name, raw)
        return sendJson(res, 200, statePayload())
      }
      return sendJson(res, 404, { error: `unknown route ${route}` })
    } catch (error) {
      return sendJson(res, 500, { error: String(error?.message || error) })
    }
  }

  // ---- wiring ------------------------------------------------------------
  loadPlaylist()

  function belongs(agent) {
    try {
      const session = ctx.sessions.get(agent.id)
      const cwd = session?.header?.cwd
      if (!cwd) return false
      return workspaceSet.has(canonical(cwd))
    } catch {
      return false
    }
  }

  function isRunning(agent) {
    try {
      if (agent?.status === 'running') return true
      if (agent?.status === 'idle') return false
      if (typeof agent?.isRunning === 'boolean') return agent.isRunning
    } catch {
      // fall through to the event log
    }
    try {
      const events = ctx.sessions.get(agent.id)?.ownEvents?.() ?? []
      for (let cursor = events.length - 1; cursor >= 0; cursor -= 1) {
        const type = events[cursor]?.type
        if (type === 'turn/end') return false
        if (type === 'turn/start') return true
      }
    } catch {
      // unknown; treat as idle
    }
    return false
  }

  function onStatus(payload) {
    const agent = payload?.agent
    if (!agent) return
    const id = String(agent.id)
    const wasWorking = runningAgents.size > 0
    if (payload.status === 'running') {
      if (!belongs(agent)) {
        if (runningAgents.delete(id)) evaluate()
        return
      }
      runningAgents.add(id)
    } else if (!runningAgents.delete(id)) {
      return
    }
    const working = runningAgents.size > 0
    config = loadConfig()
    if (working && !wasWorking) {
      // A new work cycle resumes playback even after a manual pause.
      userPaused = false
    }
    if (!working && wasWorking) {
      manualWanted = false
    }
    evaluate()
  }

  ctx.on('agent/status', onStatus)
  ctx.on('session/disposed', (session) => {
    if (runningAgents.delete(String(session?.id))) evaluate()
  })

  try {
    const agents = ctx.get('agents')
    for (const agent of agents?.list?.() ?? []) {
      if (!belongs(agent)) continue
      if (isRunning(agent)) runningAgents.add(String(agent.id))
    }
  } catch {
    // No agent registry: status events still start the music.
  }

  const watchdog = setInterval(() => {
    if (disposed) return
    if (appliedPlaying && !helperAlive()) ensureHelper()
  }, 15_000)
  watchdog.unref?.()

  // Keep the control file fresh: the player treats a stale file as abandoned.
  const heartbeat = setInterval(() => {
    if (disposed) return
    adoptStatusIndex()
    applyControl(false)
  }, 10_000)
  heartbeat.unref?.()

  const routeDisposer = ctx.webServer.register({ kind: 'prefix', path: API, handler: handleRequest })
  ctx.effect(() => routeDisposer)

  const cleanup = () => {
    disposed = true
    if (startTimer !== null) clearTimeout(startTimer)
    if (pauseTimer !== null) clearTimeout(pauseTimer)
    startTimer = null
    pauseTimer = null
    clearInterval(watchdog)
    clearInterval(heartbeat)
    writeControl({
      state: 'quit',
      tracks: tracks.map((track) => track.path),
      index,
      indexToken,
      seekToken,
      seekMs,
      volume: config.volume,
      idleExitMinutes: config.idleExitMinutes,
      hostPid: process.pid,
      updatedAt: Date.now(),
    })
  }
  ctx.effect(() => cleanup)

  // Start in whatever state the current sessions imply.
  if (runningAgents.size > 0) config = loadConfig()
  applyControl(false)
}
