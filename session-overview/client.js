/**
 * Session overview — a Conversation View registered beside Chat and Trajectory.
 *
 * It reads only the session's durable projections (title, model selection,
 * activity stats, token usage, context pressure) through the standard slot
 * props. Activity counts and token totals cover the whole durable log, so
 * paging and compaction do not change them; the context card is a live
 * estimate. No request leaves the browser.
 */
window.__ModuleLoader__.load({
  id: '@local/session-overview',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'session-overview'

    const en = {
      'view.label': 'Overview',
      'title.fallback': 'Untitled session',
      'status.running': 'Running',
      'status.ready': 'Ready',
      'status.blank': 'New session',
      'subtitle.label': 'Session',
      'stats.title': 'Activity',
      'stats.empty': 'Activity appears after the first turn completes.',
      'stat.turns': 'Completed turns',
      'stat.steps': 'Completed steps',
      'stat.modelTime': 'Model time',
      'stat.toolTime': 'Tool time',
      'tokens.title': 'Token usage',
      'tokens.source': 'Whole session',
      'tokens.total': 'Total',
      'tokens.input': 'Input',
      'tokens.cacheRead': 'Cache read',
      'tokens.cacheWrite': 'Cache write',
      'tokens.output': 'Output',
      'tokens.cacheHit': 'Cache hit',
      'tokens.empty': 'No token usage recorded yet.',
      'model.title': 'Model',
      'model.source.next': 'Next request',
      'model.source.lastUsed': 'Last request',
      'model.provider': 'Provider',
      'model.reasoning': 'Reasoning',
      'model.empty': 'No model request yet.',
      'context.title': 'Context',
      'context.approx': 'Approximate',
      'context.projected': 'Next prompt',
      'context.last': 'Last prompt',
      'context.window': 'Context window',
      'context.empty': 'Context usage appears after the model reports usage.',
      'context.unreported': 'Usage has not been reported yet.',
      'performance.title': 'Throughput',
      'performance.ttft': 'Avg first token',
      'performance.speed': 'Output speed',
      'performance.unit': 'tok/s',
      'performance.empty': 'No timing recorded yet.',
      'details.title': 'Session',
      'details.id': 'Session ID',
      'details.cwd': 'Working directory',
      'details.updated': 'Last activity',
      'error.title': 'Last error',
      'duration.ms': '{value} ms',
      'duration.seconds': '{value} s',
      'duration.minutes': '{minutes}m {seconds}s',
      'value.none': '—',
    }

    const zh = {
      'view.label': '概览',
      'title.fallback': '未命名会话',
      'status.running': '运行中',
      'status.ready': '就绪',
      'status.blank': '新会话',
      'subtitle.label': '会话',
      'stats.title': '活动',
      'stats.empty': '首轮完成后显示活动统计。',
      'stat.turns': '已完成轮次',
      'stat.steps': '已完成步数',
      'stat.modelTime': '模型耗时',
      'stat.toolTime': '工具耗时',
      'tokens.title': 'Token 用量',
      'tokens.source': '整段会话',
      'tokens.total': '总计',
      'tokens.input': '输入',
      'tokens.cacheRead': '缓存读取',
      'tokens.cacheWrite': '缓存写入',
      'tokens.output': '输出',
      'tokens.cacheHit': '缓存命中',
      'tokens.empty': '暂无 Token 用量记录。',
      'model.title': '模型',
      'model.source.next': '下次请求',
      'model.source.lastUsed': '最近请求',
      'model.provider': '提供方',
      'model.reasoning': '推理强度',
      'model.empty': '尚未发起模型请求。',
      'context.title': '上下文',
      'context.approx': '估算',
      'context.projected': '下次提示词',
      'context.last': '最近提示词',
      'context.window': '上下文窗口',
      'context.empty': '模型上报用量后才会显示上下文占用。',
      'context.unreported': '用量尚未上报。',
      'performance.title': '生成速度',
      'performance.ttft': '平均首字延迟',
      'performance.speed': '输出速度',
      'performance.unit': 'tok/s',
      'performance.empty': '暂无计时数据。',
      'details.title': '会话信息',
      'details.id': '会话 ID',
      'details.cwd': '工作目录',
      'details.updated': '最近活动',
      'error.title': '最近错误',
      'duration.ms': '{value} 毫秒',
      'duration.seconds': '{value} 秒',
      'duration.minutes': '{minutes} 分 {seconds} 秒',
      'value.none': '—',
    }

    const browserLocale = (typeof navigator !== 'undefined' && navigator.language) || 'en'

    // The locale plugin keeps <html lang> on the active UI language, which can
    // differ from the browser's own language; read it per call so a locale
    // switch also switches number and date formatting.
    function activeLocale() {
      if (typeof document !== 'undefined') {
        const lang = document.documentElement.lang
        if (typeof lang === 'string' && lang !== '') return lang
      }
      return browserLocale
    }

    function formatInteger(value, locale) {
      try {
        return new Intl.NumberFormat(locale ?? activeLocale()).format(value)
      } catch {
        return String(value)
      }
    }

    function formatDateTime(value, locale) {
      try {
        return new Date(value).toLocaleString(locale ?? activeLocale(), { dateStyle: 'medium', timeStyle: 'short' })
      } catch {
        return new Date(value).toISOString()
      }
    }

    function formatDuration(ms, t) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return t('value.none')
      if (ms < 1000) return t('duration.ms', { value: Math.round(ms) })
      // Round the total first so a remainder never prints as "60 s".
      const total = Math.round(ms / 1000)
      if (total < 60) return t('duration.seconds', { value: (Math.round(ms / 100) / 10).toFixed(1) })
      const minutes = Math.floor(total / 60)
      return t('duration.minutes', { minutes, seconds: total % 60 })
    }

    function shortId(value) {
      if (typeof value !== 'string') return ''
      return value.length > 8 ? value.slice(0, 8) : value
    }

    function numberOf(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }

    function MetaRow(props) {
      return h(
        'div',
        { className: 'dso-row' },
        h('dt', { className: 'dso-rowLabel' }, props.label),
        h('dd', { className: 'dso-rowValue', title: props.title }, props.value),
      )
    }

    function Tile(props) {
      return h(
        'div',
        { className: 'dso-tile' },
        h('span', { className: 'dso-tileLabel' }, props.label),
        h('span', { className: 'dso-tileValue', title: props.title }, props.value),
      )
    }

    function Card(props) {
      return h(
        'section',
        { className: 'dso-card' },
        h(
          'div',
          { className: 'dso-cardHead' },
          h('h2', { className: 'dso-cardTitle' }, props.title),
          props.note ? h('span', { className: 'dso-cardNote' }, props.note) : null,
        ),
        props.children,
      )
    }

    function EmptyNote(props) {
      return h('p', { className: 'dso-empty' }, props.children)
    }

    function BadgeIcon() {
      return h(
        'svg',
        {
          width: 20,
          height: 20,
          viewBox: '0 0 20 20',
          fill: 'none',
          'aria-hidden': true,
          focusable: false,
        },
        h('rect', {
          x: 3,
          y: 3.5,
          width: 14,
          height: 13,
          rx: 3,
          stroke: 'currentColor',
          strokeWidth: 1.5,
        }),
        h('path', {
          d: 'M6.5 12.5l3-3 2 1.6 2.8-3.4',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    const CSS = `
.dso-root {
  box-sizing: border-box;
  width: 100%;
  /* Same message column as Chat: its scroller pads by composer clearance + 16px
     and caps the column at the shared chat width. */
  max-width: calc(var(--dsh-chat-content-width, 760px) + 2 * (var(--dsh-composer-side-clearance, 16px) + 16px));
  margin: 0 auto;
  padding: 16px calc(var(--dsh-composer-side-clearance, 16px) + 16px) 56px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 20px;
}
.dso-header { display: flex; align-items: center; gap: 14px; min-width: 0; }
.dso-badge {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-brand-primary);
}
.dso-headings { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dso-title {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dso-subtitle {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dso-chip {
  flex: none;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-1);
}
.dso-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.dso-chip[data-status='running'] .dso-dot {
  background: var(--dsw-alias-state-success-primary);
  animation: dso-pulse 1.6s ease-in-out infinite;
}
@keyframes dso-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) {
  .dso-chip[data-status='running'] .dso-dot { animation: none; }
}
.dso-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
  gap: 10px;
}
.dso-tile {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.dso-tileLabel { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dso-tileValue {
  font-size: 20px;
  line-height: 28px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dso-card {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.dso-cardHead { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.dso-cardTitle { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; }
.dso-cardNote {
  margin-left: auto;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.dso-split {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px;
  align-items: stretch;
}
.dso-lead { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; min-width: 0; }
.dso-leadValue {
  font-size: 18px;
  line-height: 26px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dso-leadUnit { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dso-bar {
  display: flex;
  width: 100%;
  height: 8px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-2);
}
.dso-barSegment { height: 100%; }
.dso-barSegment[data-part='input'] { background: var(--dsw-alias-brand-primary); }
.dso-barSegment[data-part='cacheRead'] { background: var(--dsw-alias-state-success-primary); }
.dso-barSegment[data-part='cacheWrite'] { background: var(--dsw-alias-state-warn-primary); }
.dso-barSegment[data-part='output'] { background: var(--dsw-alias-label-secondary); }
.dso-barSegment[data-state='warn'] { background: var(--dsw-alias-state-warn-primary); }
.dso-barSegment[data-state='over'] { background: var(--dsw-alias-state-error-primary); }
.dso-legend {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 6px 16px;
  margin: 0;
}
.dso-legendItem { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dso-legendSwatch { flex: none; width: 8px; height: 8px; border-radius: 2px; }
.dso-legendSwatch[data-part='input'] { background: var(--dsw-alias-brand-primary); }
.dso-legendSwatch[data-part='cacheRead'] { background: var(--dsw-alias-state-success-primary); }
.dso-legendSwatch[data-part='cacheWrite'] { background: var(--dsw-alias-state-warn-primary); }
.dso-legendSwatch[data-part='output'] { background: var(--dsw-alias-label-secondary); }
.dso-legendLabel {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dso-legendValue {
  margin-left: auto;
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dso-rows {
  display: grid;
  grid-template-columns: minmax(96px, max-content) minmax(0, 1fr);
  gap: 6px 16px;
  margin: 0;
}
.dso-row { display: contents; }
.dso-rowLabel { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dso-rowValue {
  margin: 0;
  font-size: 13px;
  line-height: 18px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.dso-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.dso-tag {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2);
  font-size: 12px;
  line-height: 18px;
}
.dso-empty { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dso-error {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-left: 3px solid var(--dsw-alias-state-error-primary);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dso-errorTitle { flex: none; font-weight: 600; color: var(--dsw-alias-state-error-primary); }
`

    function SessionOverview(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const sessionId = props.sessionId
      const { useSession, useProjection, useSessions } = props

      const session = useSession(snapshot => snapshot)
      const summary = useSessions(list => list.byId[sessionId])
      const title = useProjection('title')
      const stats = useProjection('sessionStats')
      const usage = useProjection('tokenUsage')
      const pressure = useProjection('contextPressure')
      const modelSelection = useProjection('modelSelection')
      const projectedCwd = useProjection('workingDirectory')

      const status = session.running ? 'running' : session.blank ? 'blank' : 'ready'
      // The title projection can trail the list row; displayTitle already
      // resolves title → project basename → session id like the header does.
      const fallbackTitle = summary !== undefined && typeof summary.displayTitle === 'string'
        ? summary.displayTitle
        : ''
      const titleText = typeof title === 'string' && title.trim() !== ''
        ? title
        : (fallbackTitle !== '' ? fallbackTitle : t('title.fallback'))
      const updatedAt = summary === undefined ? null : summary.updatedAt
      const subtitle = t('subtitle.label') + ' ' + shortId(sessionId)
        + (typeof updatedAt === 'number' ? ' · ' + formatDateTime(updatedAt) : '')
      const cwd = summary !== undefined && typeof summary.cwd === 'string' && summary.cwd !== ''
        ? summary.cwd
        : (typeof projectedCwd === 'string' && projectedCwd !== '' ? projectedCwd : null)

      const usageValue = usage === undefined || usage === null
        ? null
        : {
            input: numberOf(usage.uncachedInputTokens),
            cacheRead: numberOf(usage.cacheReadTokens),
            cacheWrite: numberOf(usage.cacheWriteTokens),
            output: numberOf(usage.outputTokens),
          }
      const billedInput = usageValue === null ? 0 : usageValue.input + usageValue.cacheRead + usageValue.cacheWrite
      const totalTokens = usageValue === null ? 0 : billedInput + usageValue.output
      const cacheHit = billedInput > 0 ? Math.round((usageValue.cacheRead / billedInput) * 100) : null

      const contextWindow = pressure === undefined || pressure === null ? undefined : pressure.contextWindow
      const nextPromptTokens = pressure === undefined || pressure === null ? undefined : pressure.projectedTokens
      const lastPressureTokens = pressure === undefined || pressure === null ? undefined : pressure.pressureTokens
      // Best available estimate: the projected next prompt, otherwise the last
      // reported prompt. Only the former is labelled as the next prompt.
      const projectedTokens = nextPromptTokens ?? lastPressureTokens
      const projectedIsNext = typeof nextPromptTokens === 'number'
      // Report the real ratio: a projected prompt can exceed the window, and
      // clamping the percentage would hide exactly that state. Only the bar
      // width is clamped. Thresholds use the raw sizes so a 99.5% reading is
      // not rounded into the over-window state.
      const contextPercent = typeof contextWindow === 'number' && contextWindow > 0 && typeof projectedTokens === 'number'
        ? Math.round((projectedTokens / contextWindow) * 100)
        : null
      const contextRatio = contextPercent === null ? null : Math.min(1, contextPercent / 100)
      const contextOver = typeof contextWindow === 'number' && typeof projectedTokens === 'number'
        ? projectedTokens >= contextWindow
        : false
      const contextWarn = !contextOver && typeof contextWindow === 'number' && typeof projectedTokens === 'number'
        ? projectedTokens >= contextWindow * 0.85
        : false
      const contextBarState = contextOver ? 'over' : contextWarn ? 'warn' : undefined
      const hasContext = pressure !== undefined && pressure !== null
        && (typeof projectedTokens === 'number'
          || typeof lastPressureTokens === 'number'
          || typeof contextWindow === 'number')

      const selection = modelSelection === undefined || modelSelection === null
        ? null
        : (modelSelection.next ?? modelSelection.lastUsed)
      const selectionSource = modelSelection !== undefined && modelSelection !== null && modelSelection.next !== null
        ? t('model.source.next')
        : t('model.source.lastUsed')

      const turns = stats === undefined || stats === null ? null : numberOf(stats.turns)
      const steps = stats === undefined || stats === null ? null : numberOf(stats.steps)
      const llmMs = stats === undefined || stats === null ? null : numberOf(stats.llmMs)
      const toolMs = stats === undefined || stats === null ? null : numberOf(stats.toolMs)
      const ttft = stats === undefined || stats === null || numberOf(stats.ttftSteps) === 0
        ? null
        : numberOf(stats.ttftMs) / numberOf(stats.ttftSteps)
      const tokensPerSecond = stats === undefined || stats === null || numberOf(stats.decodeMs) <= 0
        ? null
        : numberOf(stats.decodeTokens) / (numberOf(stats.decodeMs) / 1000)
      // The stats projection starts at zero and only grows on closed steps, so
      // an all-zero value means the first turn has not completed yet.
      const statsMissing = stats === undefined || stats === null
        || (turns === 0 && steps === 0 && llmMs === 0 && toolMs === 0)

      const none = t('value.none')
      const segments = usageValue === null ? [] : [
        { part: 'input', label: t('tokens.input'), value: usageValue.input },
        { part: 'cacheRead', label: t('tokens.cacheRead'), value: usageValue.cacheRead },
        { part: 'cacheWrite', label: t('tokens.cacheWrite'), value: usageValue.cacheWrite },
        { part: 'output', label: t('tokens.output'), value: usageValue.output },
      ].filter(segment => segment.value > 0)

      return h(
        'div',
        { className: 'dso-root', 'data-session-overview': '' },
        h('style', null, CSS),
        h(
          'header',
          { className: 'dso-header' },
          h('div', { className: 'dso-badge' }, h(BadgeIcon, null)),
          h(
            'div',
            { className: 'dso-headings' },
            h('h1', { className: 'dso-title', title: titleText }, titleText),
            h('p', { className: 'dso-subtitle', title: subtitle }, subtitle),
          ),
          h(
            'span',
            { className: 'dso-chip', 'data-status': status },
            h('span', { className: 'dso-dot', 'aria-hidden': true }),
            t('status.' + status),
          ),
        ),
        session.lastAgentError
          ? h(
              'div',
              { className: 'dso-error', role: 'status' },
              h('span', { className: 'dso-errorTitle' }, t('error.title')),
              h('span', null, session.lastAgentError),
            )
          : null,
        statsMissing
          ? h(
              Card,
              { title: t('stats.title') },
              h(EmptyNote, null, t('stats.empty')),
            )
          : h(
              'section',
              { className: 'dso-grid', 'aria-label': t('stats.title') },
              h(Tile, { label: t('stat.turns'), value: turns === null ? none : formatInteger(turns) }),
              h(Tile, { label: t('stat.steps'), value: steps === null ? none : formatInteger(steps) }),
              h(Tile, { label: t('stat.modelTime'), value: llmMs === null ? none : formatDuration(llmMs, t) }),
              h(Tile, { label: t('stat.toolTime'), value: toolMs === null ? none : formatDuration(toolMs, t) }),
            ),
        h(
          Card,
          { title: t('tokens.title'), note: t('tokens.source') },
          usageValue === null || totalTokens === 0
            ? h(EmptyNote, null, t('tokens.empty'))
            : h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'dso-lead' },
                  h('span', { className: 'dso-leadValue' }, formatInteger(totalTokens)),
                  h('span', { className: 'dso-leadUnit' }, t('tokens.total')),
                  cacheHit === null
                    ? null
                    : h('span', { className: 'dso-leadUnit' }, t('tokens.cacheHit') + ' ' + cacheHit + '%'),
                ),
                totalTokens > 0
                  ? h(
                      'div',
                      {
                        className: 'dso-bar',
                        role: 'img',
                        'aria-label': t('tokens.title') + ' ' + formatInteger(totalTokens),
                      },
                      segments.map((segment) => h('div', {
                        key: segment.part,
                        className: 'dso-barSegment',
                        'data-part': segment.part,
                        style: { width: (segment.value / totalTokens * 100) + '%' },
                      })),
                    )
                  : null,
                h(
                  'div',
                  { className: 'dso-legend' },
                  segments.map((segment) => h(
                    'div',
                    { key: segment.part, className: 'dso-legendItem' },
                    h('span', { className: 'dso-legendSwatch', 'data-part': segment.part }),
                    h('span', { className: 'dso-legendLabel' }, segment.label),
                    h('span', { className: 'dso-legendValue' }, formatInteger(segment.value)),
                  )),
                ),
              ),
        ),
        h(
          'div',
          { className: 'dso-split' },
          h(
            Card,
            {
              title: t('model.title'),
              note: selection === null ? null : selectionSource,
            },
            selection === null
              ? h(EmptyNote, null, t('model.empty'))
              : h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'dso-lead' },
                    h('span', { className: 'dso-leadValue', title: selection.model }, selection.model),
                  ),
                  h(
                    'dl',
                    { className: 'dso-rows' },
                    h(MetaRow, { label: t('model.provider'), value: selection.provider }),
                    selection.reasoningEffort
                      ? h(MetaRow, {
                          label: t('model.reasoning'),
                          value: h('span', { className: 'dso-tag' }, selection.reasoningEffort),
                        })
                      : null,
                  ),
                ),
          ),
          h(
            Card,
            {
              title: t('context.title'),
              note: t('context.approx'),
            },
            hasContext
              ? h(
                  React.Fragment,
                  null,
                  (contextPercent !== null || typeof projectedTokens === 'number')
                    ? h(
                        'div',
                        { className: 'dso-lead' },
                        h(
                          'span',
                          { className: 'dso-leadValue' },
                          contextPercent !== null ? contextPercent + '%' : formatInteger(projectedTokens),
                        ),
                        contextPercent !== null && typeof contextWindow === 'number'
                          ? h('span', { className: 'dso-leadUnit' }, formatInteger(contextWindow) + ' ' + t('context.window'))
                          : (contextPercent === null && typeof projectedTokens === 'number'
                              ? h('span', {
                                  className: 'dso-leadUnit',
                                }, projectedIsNext ? t('context.projected') : t('context.last'))
                              : null),
                      )
                    : null,
                  contextRatio === null
                    ? null
                    : h(
                        'div',
                        {
                          className: 'dso-bar',
                          role: 'img',
                          'aria-label': t('context.title') + ' ' + contextPercent + '%',
                        },
                        h('div', {
                          className: 'dso-barSegment',
                          'data-part': 'input',
                          'data-state': contextBarState,
                          style: { width: (contextRatio * 100) + '%' },
                        }),
                      ),
                  h(
                    'dl',
                    { className: 'dso-rows' },
                    typeof projectedTokens === 'number' && projectedIsNext && contextPercent !== null
                      ? h(MetaRow, { label: t('context.projected'), value: formatInteger(projectedTokens) })
                      : null,
                    typeof lastPressureTokens === 'number'
                      && (lastPressureTokens !== projectedTokens || (contextPercent !== null && !projectedIsNext))
                      ? h(MetaRow, { label: t('context.last'), value: formatInteger(lastPressureTokens) })
                      : null,
                    typeof contextWindow === 'number' && contextPercent === null
                      ? h(MetaRow, { label: t('context.window'), value: formatInteger(contextWindow) })
                      : null,
                  ),
                  typeof projectedTokens !== 'number'
                    ? h(EmptyNote, null, t('context.unreported'))
                    : null,
                )
              : h(EmptyNote, null, t('context.empty')),
          ),
          h(
            Card,
            { title: t('performance.title') },
            ttft === null && tokensPerSecond === null
              ? h(EmptyNote, null, t('performance.empty'))
              : h(
                  'dl',
                  { className: 'dso-rows' },
                  ttft === null ? null : h(MetaRow, { label: t('performance.ttft'), value: formatDuration(ttft, t) }),
                  tokensPerSecond === null
                    ? null
                    : h(MetaRow, {
                        label: t('performance.speed'),
                        value: (Math.round(tokensPerSecond * 10) / 10).toFixed(1) + ' ' + t('performance.unit'),
                      }),
                ),
          ),
        ),
        h(
          Card,
          { title: t('details.title') },
          h(
            'dl',
            { className: 'dso-rows' },
            h(MetaRow, {
              label: t('details.id'),
              value: h('span', { className: 'dso-mono' }, sessionId),
            }),
            h(MetaRow, {
              label: t('details.cwd'),
              value: cwd === null ? none : h('span', { className: 'dso-mono' }, cwd),
              title: cwd === null ? undefined : cwd,
            }),
            h(MetaRow, {
              label: t('details.updated'),
              value: typeof updatedAt === 'number' ? formatDateTime(updatedAt) : none,
            }),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'en', en), 'session-overview: en dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'session-overview: zh dictionary')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: 'session-overview',
          order: 20,
          locale: NS,
          label: () => t('view.label'),
        }, SessionOverview))
      },
    }
  },
})
