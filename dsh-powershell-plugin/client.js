/**
 * Browser half of the PowerShell console bundle: one Settings page that posts
 * commands to the Host half's authenticated `api/pwsh.run` route.
 *
 * The page is plain React from the browser module table and styles itself with
 * the host theme tokens, so it follows light/dark and the host's typography.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-powershell',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Browser-relative form of the Host route (routes resolve against the page directory). */
    const RUN_ROUTE = 'api/pwsh.run'

    /** Dictionary namespace owned by this page. */
    const NS = 'powershellConsole'

    const DICTIONARIES = {
      en: {
        nav: 'PowerShell',
        title: 'PowerShell',
        hint: 'Commands run on this DSH host, outside the session sandbox. Output beyond 96 KiB keeps only its tail.',
        command: 'Command',
        commandPlaceholder: 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 5',
        workdir: 'Working directory',
        workdirPlaceholder: 'Host process directory',
        timeout: 'Timeout (ms)',
        run: 'Run',
        running: 'Running…',
        clear: 'Clear',
        status: 'Status',
        idle: 'No command has run yet.',
        failed: 'The request failed',
        empty: 'Enter a command to run.',
        timeoutNote: 'Stopped at the timeout',
        exitNote: 'Exit code',
        shellNote: 'Shell',
        durationNote: 'Duration',
        truncatedNote: 'Output truncated to its tail.',
        stdoutNote: 'Output',
        stderrNote: 'Errors',
        emptyOutput: 'No output.',
      },
      zh: {
        nav: 'PowerShell',
        title: 'PowerShell',
        hint: '命令在本机 DSH 宿主进程中执行，不经过会话沙箱。超过 96 KiB 的输出只保留末尾部分。',
        command: '命令',
        commandPlaceholder: 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 5',
        workdir: '工作目录',
        workdirPlaceholder: '宿主进程当前目录',
        timeout: '超时（毫秒）',
        run: '运行',
        running: '运行中…',
        clear: '清空',
        status: '状态',
        idle: '尚未运行任何命令。',
        failed: '请求失败',
        empty: '请输入要运行的命令。',
        timeoutNote: '已按超时终止',
        exitNote: '退出码',
        shellNote: 'Shell',
        durationNote: '耗时',
        truncatedNote: '输出过长，仅显示末尾部分。',
        stdoutNote: '输出',
        stderrNote: '错误',
        emptyOutput: '没有输出。',
      },
    }

    /** Identity fallback used before apply() binds the locale namespace. */
    let translate = key => key

    const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'
    const fieldStyle = {
      boxSizing: 'border-box',
      width: '100%',
      padding: '8px 10px',
      borderRadius: 8,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-base)',
      color: 'var(--dsw-alias-label-primary)',
      font: 'inherit',
      fontSize: 13,
      lineHeight: 1.5,
    }
    const labelStyle = {
      display: 'block',
      marginBottom: 6,
      fontSize: 13,
      fontWeight: 500,
      color: 'var(--dsw-alias-label-primary)',
    }
    const hintStyle = {
      margin: '0 0 16px',
      fontSize: 12,
      lineHeight: 1.6,
      color: 'var(--dsw-alias-label-secondary)',
    }
    const buttonStyle = running => ({
      appearance: 'none',
      border: '1px solid transparent',
      borderRadius: 8,
      padding: '6px 14px',
      fontSize: 13,
      fontWeight: 500,
      cursor: running ? 'default' : 'pointer',
      opacity: running ? 0.6 : 1,
      background: 'var(--dsw-alias-brand-primary)',
      color: 'var(--dsw-alias-bg-base)',
    })
    const secondaryButtonStyle = {
      appearance: 'none',
      borderRadius: 8,
      padding: '6px 14px',
      fontSize: 13,
      cursor: 'pointer',
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'transparent',
      color: 'var(--dsw-alias-label-primary)',
    }
    const blockStyle = {
      margin: 0,
      padding: '10px 12px',
      borderRadius: 8,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-primary)',
      fontFamily: MONO,
      fontSize: 12,
      lineHeight: 1.6,
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      overflow: 'auto',
      maxHeight: 280,
    }

    /**
     * Human-readable status line for one settled run.
     * @param result - the Host's run result.
     * @param t - the page translator.
     * @returns the status text and its color token.
     */
    function statusOf(result, t) {
      const parts = [`${t('shellNote')}: ${result.shell}`, `${t('durationNote')}: ${result.durationMs} ms`]
      if (result.timedOut) {
        parts.push(t('timeoutNote'))
        return { text: parts.join(' · '), color: 'var(--dsw-alias-state-warn-primary)' }
      }
      parts.push(`${t('exitNote')}: ${result.exitCode === null ? '-' : result.exitCode}`)
      const failed = result.exitCode !== null && result.exitCode !== 0
      return {
        text: parts.join(' · '),
        color: failed ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-success-primary)',
      }
    }

    /** The PowerShell settings page. */
    function ConsoleSection(props) {
      const t = typeof props.t === 'function' ? props.t : translate
      const [command, setCommand] = React.useState('')
      const [workdir, setWorkdir] = React.useState('')
      const [timeoutText, setTimeoutText] = React.useState('30000')
      const [state, setState] = React.useState({ status: 'idle' })
      const running = state.status === 'running'

      async function run() {
        const text = command.trim()
        if (text === '' || running) return
        setState({ status: 'running' })
        const timeoutMs = Number(timeoutText)
        try {
          const response = await fetch(RUN_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              command: text,
              ...(workdir.trim() === '' ? {} : { workdir: workdir.trim() }),
              ...(Number.isFinite(timeoutMs) && timeoutMs > 0 ? { timeoutMs } : {}),
            }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload === null) {
            setState({ status: 'failed', message: `${t('failed')} (HTTP ${response.status})` })
            return
          }
          setState({ status: 'done', result: payload })
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          setState({ status: 'failed', message: `${t('failed')}: ${reason}` })
        }
      }

      function clear() {
        if (running) return
        setCommand('')
        setState({ status: 'idle' })
      }

      const statusLine = state.status === 'done'
        ? statusOf(state.result, t)
        : state.status === 'failed'
          ? { text: state.message, color: 'var(--dsw-alias-state-error-primary)' }
          : state.status === 'running'
            ? { text: t('running'), color: 'var(--dsw-alias-label-secondary)' }
            : { text: t('idle'), color: 'var(--dsw-alias-label-secondary)' }

      const outputs = []
      if (state.status === 'done') {
        const { result } = state
        if (result.stdout !== '' || result.stderr === '') {
          outputs.push(h('div', { key: 'stdout' },
            h('div', { style: { ...labelStyle, marginTop: 16 } }, t('stdoutNote')),
            h('pre', { style: blockStyle }, result.stdout === '' ? t('emptyOutput') : result.stdout)))
        }
        if (result.stderr !== '') {
          outputs.push(h('div', { key: 'stderr' },
            h('div', { style: { ...labelStyle, marginTop: 16, color: 'var(--dsw-alias-state-error-primary)' } }, t('stderrNote')),
            h('pre', { style: blockStyle }, result.stderr)))
        }
        if (result.truncated) {
          outputs.push(h('p', {
            key: 'truncated',
            style: { ...hintStyle, margin: '8px 0 0' },
          }, t('truncatedNote')))
        }
      }

      return h('section', { style: { maxWidth: 720, paddingBottom: 24 } },
        h('h2', {
          style: { margin: '0 0 6px', fontSize: 18, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
        }, t('title')),
        h('p', { style: hintStyle }, t('hint')),
        h('div', { style: { marginBottom: 14 } },
          h('label', { htmlFor: 'dsh-pwsh-command', style: labelStyle }, t('command')),
          h('textarea', {
            id: 'dsh-pwsh-command',
            value: command,
            rows: 6,
            spellCheck: false,
            placeholder: t('commandPlaceholder'),
            disabled: running,
            onChange: event => setCommand(event.target.value),
            onKeyDown: event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                void run()
              }
            },
            style: { ...fieldStyle, fontFamily: MONO, resize: 'vertical' },
          })),
        h('div', { style: { display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 14, flexWrap: 'wrap' } },
          h('div', { style: { flex: '1 1 260px', minWidth: 200 } },
            h('label', { htmlFor: 'dsh-pwsh-workdir', style: labelStyle }, t('workdir')),
            h('input', {
              id: 'dsh-pwsh-workdir',
              type: 'text',
              value: workdir,
              spellCheck: false,
              placeholder: t('workdirPlaceholder'),
              disabled: running,
              onChange: event => setWorkdir(event.target.value),
              style: { ...fieldStyle, fontFamily: MONO },
            })),
          h('div', { style: { flex: '0 0 130px' } },
            h('label', { htmlFor: 'dsh-pwsh-timeout', style: labelStyle }, t('timeout')),
            h('input', {
              id: 'dsh-pwsh-timeout',
              type: 'number',
              min: 1000,
              step: 1000,
              value: timeoutText,
              disabled: running,
              onChange: event => setTimeoutText(event.target.value),
              style: { ...fieldStyle, fontFamily: MONO },
            }))),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
          h('button', {
            type: 'button',
            onClick: () => { void run() },
            disabled: running || command.trim() === '',
            style: buttonStyle(running || command.trim() === ''),
          }, running ? t('running') : t('run')),
          h('button', {
            type: 'button',
            onClick: clear,
            disabled: running,
            style: secondaryButtonStyle,
          }, t('clear'))),
        h('div', {
          style: { ...hintStyle, margin: '12px 0 0', color: statusLine.color },
          role: 'status',
          'aria-live': 'polite',
        }, statusLine.text),
        outputs)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        translate = ctx.locale.bind(NS)
        ctx.effect(() => {
          const disposers = [
            ctx.locale.register(NS, 'en', DICTIONARIES.en),
            ctx.locale.register(NS, 'zh', DICTIONARIES.zh),
          ]
          return () => {
            for (const dispose of disposers) dispose()
          }
        }, 'powershell-console: dictionaries')
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'powershell-console',
          order: 30,
          label: () => translate('nav'),
          locale: NS,
        }, ConsoleSection))
      },
    }
  },
})
