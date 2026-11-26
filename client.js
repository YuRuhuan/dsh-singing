/**
 * dsh-singing — 会话标题栏右侧的「大肥鱼唱歌」入口。
 *
 * 按钮用 DSH 官方的新版鲸鱼尾图标（FishLogo 路径），悬停显示「大肥鱼唱歌」；
 * 点击展开播放面板：歌名、进度、拖动、上一首/下一首、播放/暂停、导入 mp3。
 * 音频由宿主播放，这里只通过同源 /api/dsh-singing/* 读写状态。
 */
window.__ModuleLoader__.load({
  id: 'dsh-singing',
  factory: function (require) {
    var React = require('react')
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useRef = React.useRef
    var useCallback = React.useCallback

    var API = '/api/dsh-singing'
    var FISH_PATH = 'M22.9168 1.43018C22.6713 1.31018 22.5658 1.53918 22.4223 1.65519C22.3733 1.69269 22.3318 1.74169 22.2903 1.78669C21.9317 2.1697 21.5127 2.42121 20.9657 2.39121C20.1657 2.34621 19.4827 2.59771 18.8787 3.20973C18.7502 2.45521 18.3236 2.0047 17.6746 1.71569C17.3351 1.56568 16.9916 1.41518 16.7536 1.08867C16.5876 0.856163 16.5421 0.597155 16.4591 0.341647C16.4061 0.187643 16.3536 0.0301382 16.1761 0.00363739C15.9836 -0.0263635 15.9081 0.135141 15.8326 0.270145C15.5306 0.822162 15.4136 1.43018 15.4251 2.0462C15.4516 3.43174 16.0366 4.53527 17.1991 5.3203C17.3311 5.4103 17.3651 5.5003 17.3236 5.63181C17.2441 5.90231 17.1501 6.16482 17.0671 6.43533C17.0141 6.60784 16.9351 6.64584 16.7501 6.57033C16.1121 6.30383 15.5611 5.90931 15.074 5.4328C14.2475 4.63328 13.5 3.75075 12.568 3.05973C12.349 2.89822 12.13 2.74822 11.9034 2.60522C10.9524 1.68169 12.028 0.923165 12.277 0.833162C12.5375 0.739159 12.3675 0.41615 11.5259 0.42015C10.6844 0.42365 9.91439 0.705658 8.93286 1.08117C8.78935 1.13767 8.63835 1.17867 8.48384 1.21267C7.59332 1.04367 6.66829 1.00617 5.70226 1.11517C3.88321 1.31768 2.43016 2.1777 1.36213 3.64575C0.0790928 5.4103 -0.222916 7.41536 0.146595 9.50642C0.535106 11.7105 1.66014 13.535 3.38869 14.9616C5.18125 16.4406 7.24581 17.1657 9.60138 17.0266C11.0319 16.9441 12.6245 16.7526 14.421 15.2321C14.874 15.4576 15.3496 15.5476 16.1381 15.6151C16.7456 15.6716 17.3306 15.5851 17.7836 15.4911C18.4931 15.3411 18.4441 14.6841 18.1876 14.5636C16.1081 13.595 16.5646 13.9891 16.1496 13.67C17.2061 12.42 18.8202 10.1979 19.3182 7.17235C19.3672 6.83834 19.4297 6.36783 19.4222 6.09732C19.4182 5.93231 19.4562 5.86831 19.6447 5.84931C20.1657 5.78931 20.6712 5.64681 21.1357 5.3913C22.4833 4.65528 23.0268 3.44624 23.1548 1.9972C23.1738 1.77569 23.1508 1.54668 22.9168 1.43018ZM11.1749 14.4736C9.15936 12.889 8.18184 12.3675 7.77832 12.39C7.40081 12.4125 7.46881 12.8445 7.55182 13.126C7.63882 13.404 7.75182 13.5955 7.91033 13.8396C8.01983 14.0011 8.09533 14.2411 7.80083 14.4216C7.15181 14.8231 6.02327 14.2866 5.97027 14.2601C4.65673 13.4865 3.5587 12.4655 2.78467 11.069C2.03715 9.72493 1.60314 8.28289 1.53164 6.74384C1.51264 6.37233 1.62214 6.24082 1.99215 6.17332C2.47916 6.08332 2.98118 6.06432 3.46769 6.13582C5.52476 6.43633 7.27581 7.35586 8.74385 8.8129C9.58188 9.64243 10.2159 10.634 10.8689 11.6025C11.5634 12.631 12.3105 13.611 13.262 14.4146C13.598 14.6961 13.866 14.9101 14.1225 15.0681C13.349 15.1546 12.058 15.1731 11.1749 14.4746L11.1749 14.4736ZM12.141 8.25988C12.141 8.09488 12.273 7.96338 12.439 7.96338C12.4765 7.96338 12.5105 7.97088 12.541 7.98188C12.5825 7.99688 12.6205 8.01938 12.6505 8.05338C12.7035 8.10588 12.7335 8.18088 12.7335 8.25988C12.7335 8.42489 12.6015 8.55639 12.4355 8.55639C12.2695 8.55639 12.141 8.42489 12.141 8.25988ZM15.1415 9.79893C14.949 9.87793 14.7565 9.94544 14.5715 9.95294C14.2845 9.96794 13.9715 9.85143 13.8015 9.70893C13.5375 9.48742 13.3485 9.36342 13.2695 8.97691C13.2355 8.8119 13.2545 8.55639 13.2845 8.40989C13.3525 8.09438 13.277 7.89187 13.0545 7.70787C12.8735 7.55786 12.643 7.51636 12.39 7.51636C12.2955 7.51636 12.209 7.47486 12.1445 7.44136C12.039 7.38886 11.9519 7.25735 12.035 7.09585C12.0615 7.04335 12.19 6.91584 12.22 6.89334C12.5635 6.69784 12.9595 6.76184 13.326 6.90834C13.6655 7.04735 13.9225 7.30236 14.292 7.66287C14.6695 8.09838 14.7375 8.21838 14.9525 8.54539C15.1225 8.8009 15.277 9.06341 15.3831 9.36392C15.4471 9.55142 15.3641 9.70493 15.1415 9.79893Z'
    var FISH_VIEWBOX = '0 0 23.16 17.04'

    function request(path, options) {
      return fetch(API + path, options || {}).then(function (res) {
        return res.text().then(function (text) {
          var data = null
          try { data = text ? JSON.parse(text) : null } catch (e) { data = null }
          if (!res.ok) throw new Error(data && data.error ? data.error : 'HTTP ' + res.status)
          return data
        })
      })
    }

    function getState() {
      return request('/state', { cache: 'no-store' })
    }

    function postAction(body) {
      return request('/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
    }

    function upload(file) {
      return request('/import?name=' + encodeURIComponent(file.name || 'track.mp3'), {
        method: 'POST',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
      })
    }

    function clock(ms) {
      var total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
      var minutes = Math.floor(total / 60)
      var seconds = total % 60
      return minutes + ':' + (seconds < 10 ? '0' : '') + seconds
    }

    function FishIcon(size) {
      return h('svg', {
        width: size,
        height: size * 17.04 / 23.16,
        viewBox: FISH_VIEWBOX,
        fill: 'none',
        'aria-hidden': 'true',
        style: { display: 'block' },
      }, h('path', { d: FISH_PATH, fill: 'currentColor' }))
    }

    function Glyph(props) {
      var size = props.size || 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        style: { display: 'block' },
      }, props.children)
    }

    var STYLE = [
      '.dsg-wrap{position:relative;display:inline-flex;align-items:center}',
      '.dsg-button{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border:none;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0;transition:background .15s ease,color .15s ease}',
      '.dsg-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16));color:var(--dsw-alias-label-primary)}',
      '.dsg-button[data-open="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16));color:var(--dsw-alias-label-primary)}',
      '.dsg-dot{position:absolute;right:4px;bottom:4px;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-brand-primary,#5b8cff);pointer-events:none}',
      '.dsg-panel{position:fixed;z-index:9999;width:344px;box-sizing:border-box;padding:12px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.25));background:var(--dsw-alias-bg-layer-1,#1f2026);backdrop-filter:blur(18px);overflow-y:auto;color:var(--dsw-alias-label-primary,#eee);box-shadow:0 18px 48px rgba(0,0,0,.35);font-size:13px;line-height:1.4}',
      '.dsg-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}',
      '.dsg-brand{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-brand-primary,#5b8cff)}',
      '.dsg-title{font-weight:600;letter-spacing:.01em}',
      '.dsg-badge{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa);padding:2px 7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14))}',
      '.dsg-track{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px}',
      '.dsg-times{display:flex;justify-content:space-between;font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa);margin-bottom:6px;font-variant-numeric:tabular-nums}',
      '.dsg-range{width:100%;margin:0 0 8px;accent-color:var(--dsw-alias-brand-primary,#5b8cff);height:14px;cursor:pointer}',
      '.dsg-controls{display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:10px}',
      '.dsg-ctrl{display:flex;align-items:center;justify-content:center;width:30px;height:30px;border:none;border-radius:9px;background:transparent;color:var(--dsw-alias-label-secondary,#bbb);cursor:pointer;padding:0}',
      '.dsg-ctrl:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16));color:var(--dsw-alias-label-primary,#eee)}',
      '.dsg-play{width:34px;height:34px;border-radius:50%;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.2));color:var(--dsw-alias-label-primary,#f2f2f2)}',
      '.dsg-play:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.3));color:var(--dsw-alias-label-primary,#f2f2f2)}',
      '.dsg-import{margin-left:auto;display:flex;align-items:center;gap:5px;font-size:12px;color:var(--dsw-alias-label-secondary,#bbb);background:transparent;border:1px dashed var(--dsw-alias-border-l2,rgba(127,127,127,.4));border-radius:9px;padding:5px 8px;cursor:pointer}',
      '.dsg-import:hover{color:var(--dsw-alias-label-primary,#eee);border-color:var(--dsw-alias-brand-primary,#5b8cff)}',
      '.dsg-list{max-height:172px;overflow-y:auto;margin:0 -4px;padding:0 4px;display:flex;flex-direction:column;gap:2px}',
      '.dsg-item{display:flex;align-items:center;gap:2px;width:100%;background:transparent;padding:0 4px 0 8px;border-radius:8px;font-size:12px}',
      '.dsg-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16))}',
      '.dsg-item[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14))}',
      '.dsg-item-main{display:flex;align-items:center;gap:6px;flex:1;min-width:0;border:none;background:transparent;color:var(--dsw-alias-label-secondary,#bbb);text-align:left;padding:6px 0;cursor:pointer;font-size:12px}',
      '.dsg-item[data-active="true"] .dsg-item-main{color:var(--dsw-alias-label-primary,#eee)}',
      '.dsg-item-main:hover{color:var(--dsw-alias-label-primary,#eee)}',
      '.dsg-item-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}',
      '.dsg-item-missing{color:var(--dsw-alias-state-error-primary,#e66);font-size:10px;flex:none}',
      '.dsg-trash{display:flex;align-items:center;justify-content:center;width:24px;height:24px;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,#9aa);cursor:pointer;opacity:.55;flex:none;padding:0}',
      '.dsg-item:hover .dsg-trash{opacity:1}',
      '.dsg-trash:hover{background:var(--dsw-alias-state-error-primary,#e66);color:#fff;opacity:1}',
      '.dsg-empty{padding:10px 4px;color:var(--dsw-alias-label-tertiary,#9aa);font-size:12px}',
      '.dsg-section{margin-top:10px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18));display:flex;flex-direction:column;gap:4px}',
      '.dsg-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa)}',
      '.dsg-ws-list{max-height:132px;overflow-y:auto;display:flex;flex-direction:column;gap:2px}',
      '.dsg-ws{display:flex;align-items:center;gap:7px;padding:5px 6px;border-radius:7px;cursor:pointer}',
      '.dsg-ws:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16))}',
      '.dsg-ws input{accent-color:var(--dsw-alias-brand-primary,#5b8cff);margin:0;flex:none}',
      '.dsg-ws-text{display:flex;flex-direction:column;min-width:0;flex:1}',
      '.dsg-ws-title{color:var(--dsw-alias-label-secondary,#bbb);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px}',
      '.dsg-ws-path{color:var(--dsw-alias-label-tertiary,#9aa);font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsg-ws-busy{font-size:10px;color:var(--dsw-alias-state-success-primary,#6c6);flex:none}',
      '.dsg-foot{display:flex;align-items:center;gap:6px;margin-top:10px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18));font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa)}',
      '.dsg-err{color:var(--dsw-alias-state-error-primary,#e66);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    ].join('')

    function SingingPlayer() {
      var buttonRef = useRef(null)
      var panelRef = useRef(null)
      var inputRef = useRef(null)
      var [open, setOpen] = useState(false)
      var [pos, setPos] = useState(null)
      var [state, setState] = useState(null)
      var [drag, setDrag] = useState(null)
      var [busy, setBusy] = useState(false)
      var [error, setError] = useState('')
      var [now, setNow] = useState(Date.now())

      var refresh = useCallback(function () {
        getState().then(function (next) { setState(next); setError('') }).catch(function (e) { setError(String(e.message || e)) })
      }, [])

      useEffect(function () {
        var alive = true
        var timer = null
        function loop() {
          getState()
            .then(function (next) { if (alive) { setState(next); setError('') } })
            .catch(function (e) { if (alive) setError(String(e.message || e)) })
          if (alive) timer = setTimeout(loop, open ? 1000 : 5000)
        }
        loop()
        return function () { alive = false; clearTimeout(timer) }
      }, [open])

      useEffect(function () {
        if (!open) return undefined
        var timer = setInterval(function () { setNow(Date.now()) }, 500)
        return function () { clearInterval(timer) }
      }, [open])

      useEffect(function () {
        if (!open) return undefined
        function place() {
          var node = buttonRef.current
          if (!node) return
          var rect = node.getBoundingClientRect()
          var width = 344
          var right = Math.max(8, window.innerWidth - rect.right)
          var top = rect.bottom + 8
          var height = Math.min(560, window.innerHeight - top - 12)
          setPos({ right: right, top: top, maxHeight: Math.max(240, height) })
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return function () {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [open])

      useEffect(function () {
        if (!open) return undefined
        function onPointer(event) {
          var target = event.target
          if (panelRef.current && panelRef.current.contains(target)) return
          if (buttonRef.current && buttonRef.current.contains(target)) return
          setOpen(false)
        }
        function onKey(event) {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', onPointer, true)
        document.addEventListener('keydown', onKey)
        return function () {
          document.removeEventListener('mousedown', onPointer, true)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      function doAction(body) {
        postAction(body).then(function (next) { setState(next); setError('') }).catch(function (e) { setError(String(e.message || e)) })
      }

      function toggle() {
        if (!state) return
        doAction({ action: state.playing ? 'pause' : 'play' })
      }

      var duration = state ? state.durationMs : 0
      var base = state ? state.positionMs : 0
      var elapsed = state && state.playing && drag === null && state.sampledAt ? Math.min(1000, Math.max(0, now - state.sampledAt)) : 0
      var shown = drag !== null ? drag : Math.min(duration || base + elapsed, base + elapsed)
      var name = state && state.tracks && state.tracks[state.index] ? state.tracks[state.index].name : ''

      function commitSeek(value) {
        setDrag(null)
        doAction({ action: 'seek', positionMs: Math.round(value) })
      }

      function onRange(event) {
        var value = Number(event.target.value)
        setDrag(value)
        if (rangeTimer.current) clearTimeout(rangeTimer.current)
        rangeTimer.current = setTimeout(function () { commitSeek(value) }, 220)
      }

      var rangeTimer = useRef(null)

      function onImport(event) {
        var files = Array.prototype.slice.call(event.target.files || [])
        event.target.value = ''
        if (files.length === 0) return
        setBusy(true)
        var chain = Promise.resolve()
        files.forEach(function (file) {
          chain = chain.then(function () { return upload(file) }).then(function (next) { setState(next) })
        })
        chain.catch(function (e) { setError(String(e.message || e)) }).finally(function () { setBusy(false); refresh() })
      }

      var playing = Boolean(state && state.playing)

      return h('div', { className: 'dsg-wrap' },
        h('style', { key: 'style' }, STYLE),
        h('button', {
          key: 'button',
          ref: buttonRef,
          type: 'button',
          className: 'dsg-button',
          'data-open': open ? 'true' : undefined,
          title: '大肥鱼唱歌',
          'aria-label': '大肥鱼唱歌',
          'aria-expanded': open,
          onClick: function () { setOpen(!open) },
        },
          FishIcon(21),
          playing ? h('span', { className: 'dsg-dot', key: 'dot' }) : null,
        ),
        open ? h('div', {
          key: 'panel',
          ref: panelRef,
          className: 'dsg-panel',
          style: pos ? { right: pos.right, top: pos.top, maxHeight: pos.maxHeight } : { right: 16, top: 56 },
        },
          h('div', { className: 'dsg-head' },
            h('span', { className: 'dsg-brand' }, FishIcon(18)),
            h('span', { className: 'dsg-title' }, '大肥鱼唱歌'),
            h('span', { className: 'dsg-badge' }, busy ? '导入中…' : state && state.working ? '工作中' : '空闲'),
          ),
          h('div', { className: 'dsg-track', title: name }, name || '还没有歌'),
          h('div', { className: 'dsg-times' },
            h('span', null, clock(shown)),
            h('span', null, clock(duration)),
          ),
          h('input', {
            type: 'range',
            className: 'dsg-range',
            min: 0,
            max: Math.max(1, duration || 1),
            step: 100,
            value: Math.min(shown, Math.max(1, duration || 1)),
            disabled: !duration,
            onChange: onRange,
            onPointerUp: function () { if (drag !== null) commitSeek(drag) },
          }),
          h('div', { className: 'dsg-controls' },
            h('button', { type: 'button', className: 'dsg-ctrl', title: '上一首', onClick: function () { doAction({ action: 'prev' }) } },
              h(Glyph, null, h('path', { d: 'M5 3v10M12 3 6 8l6 5z' }))),
            h('button', { type: 'button', className: 'dsg-ctrl dsg-play', title: playing ? '暂停' : '播放', onClick: toggle },
              playing
                ? h(Glyph, { size: 18 },
                  h('rect', { x: 4.6, y: 3.4, width: 2.6, height: 9.2, rx: 1.1, fill: 'currentColor', stroke: 'none' }),
                  h('rect', { x: 8.8, y: 3.4, width: 2.6, height: 9.2, rx: 1.1, fill: 'currentColor', stroke: 'none' }))
                : h(Glyph, { size: 18 },
                  h('path', { d: 'M4.8 2.6v10.8L13.4 8z', fill: 'currentColor', stroke: 'none' }))),
            h('button', { type: 'button', className: 'dsg-ctrl', title: '下一首', onClick: function () { doAction({ action: 'next' }) } },
              h(Glyph, null, h('path', { d: 'M11 3v10M4 3l6 5-6 5z' }))),
            h('button', { type: 'button', className: 'dsg-import', title: '导入 mp3', onClick: function () { inputRef.current && inputRef.current.click() }, disabled: busy },
              h(Glyph, null, h('path', { d: 'M8 3v7M5 6l3-3 3 3M3.5 12.5h9' })),
              h('span', null, '导入'),
            ),
            h('input', { ref: inputRef, type: 'file', accept: 'audio/*,.mp3,.wav,.m4a,.flac,.ogg', multiple: true, style: { display: 'none' }, onChange: onImport }),
          ),
          h('div', { className: 'dsg-list' },
            state && state.tracks && state.tracks.length
              ? state.tracks.map(function (track, i) {
                return h('div', {
                  key: track.path || i,
                  className: 'dsg-item',
                  'data-active': i === state.index ? 'true' : undefined,
                },
                  h('button', {
                    type: 'button',
                    className: 'dsg-item-main',
                    title: track.path,
                    onClick: function () { doAction({ action: 'select', index: i }) },
                  },
                    h('span', { className: 'dsg-item-name' }, (i + 1) + '. ' + track.name),
                    track.exists ? null : h('span', { className: 'dsg-item-missing' }, '文件缺失'),
                  ),
                  h('button', {
                    type: 'button',
                    className: 'dsg-trash',
                    title: '删除这首（导入的歌会同时删掉文件）',
                    onClick: function (event) {
                      event.stopPropagation()
                      doAction({ action: 'remove', index: i })
                    },
                  }, h(Glyph, { size: 14 }, h('path', { d: 'M3.2 4.6h9.6M6.6 4.6V3.4h2.8v1.2M4.6 4.6l.5 8.2h5.8l.5-8.2M6.6 7.2v3.4M9.4 7.2v3.4' }))),
                )
              })
              : h('div', { className: 'dsg-empty' }, '还没有歌。点「导入」选一个 mp3。'),
          ),
          h('div', { className: 'dsg-section' },
            h('div', { className: 'dsg-section-head' },
              h('span', null, '工作区'),
              h('span', null, '勾选的有会话在跑时播放'),
            ),
            h('div', { className: 'dsg-ws-list' },
              state && state.workspaces && state.workspaces.length
                ? state.workspaces.map(function (workspace) {
                  return h('label', {
                    key: workspace.id || workspace.path,
                    className: 'dsg-ws',
                    title: workspace.path,
                  },
                    h('input', {
                      type: 'checkbox',
                      checked: Boolean(workspace.selected),
                      onChange: function () {
                        doAction({ action: 'workspace', path: workspace.path, enabled: !workspace.selected })
                      },
                    }),
                    h('span', { className: 'dsg-ws-text' },
                      h('span', { className: 'dsg-ws-title' }, workspace.title),
                      h('span', { className: 'dsg-ws-path' }, workspace.path),
                    ),
                    workspace.busy ? h('span', { className: 'dsg-ws-busy' }, '在忙') : null,
                  )
                })
                : h('div', { className: 'dsg-empty' }, '没有读到工作区'),
            ),
          ),
          h('div', { className: 'dsg-foot' },
            h('span', null, '勾选的工作区工作时自动播放'),
            error ? h('span', { className: 'dsg-err', title: error }, error) : null,
          ),
        ) : null,
      )
    }

    return {
      inject: ['slots'],
      apply: function (ctx) {
        ctx.slots.inject('conversation.session.header.utilities', function () {
          return ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'dsh-singing:player',
            order: 9,
          }, SingingPlayer)
        })
      },
    }
  },
})
