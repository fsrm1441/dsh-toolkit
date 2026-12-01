/**
 * Browser half of the Hermes skill bundle: a read-only Settings inventory.
 *
 * The page shows which Hermes roots were resolved, which skills won name
 * resolution, which were hidden by platform/disabled/untrusted gates, and the
 * diagnostics the provider produced. It never writes Hermes files.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-hermes-skill',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'hermesSkill'
    const STATUS_PATH = '/api/hermes-skill.status'

    const DICTIONARIES = {
      en: {
        nav: 'Hermes skills',
        title: 'Hermes skill import',
        subtitle: 'Read-only inventory of skills authored for Hermes Agent. This plugin exposes them to the DSH skill catalog and never edits them.',
        readOnlyNotice: 'Hermes skills stay owned by Hermes. Edit them in their source folders; this page only discovers and reports them.',
        workspace: 'Workspace',
        workspacePlaceholder: 'D:\\project\\my-project',
        workspaceHint: 'Project roots are resolved upward from this path to the nearest .git directory. Leave blank to use the configured or host working directory.',
        refresh: 'Refresh',
        loading: 'Loading...',
        loadFailed: 'Could not load the Hermes inventory',
        overview: 'Overview',
        statDiscovered: 'Discovered',
        statVisible: 'Visible',
        statHidden: 'Hidden',
        statInvalid: 'Invalid',
        roots: 'Roots',
        rootPresent: 'present',
        rootMissing: 'not created',
        rootCount: '{total} skill(s), {count} visible',
        skills: 'Skills',
        search: 'Search',
        searchPlaceholder: 'Filter by name, description, category, or tag',
        filter: 'Filter',
        filterAll: 'All',
        filterVisible: 'Visible',
        filterHidden: 'Hidden',
        filterInvalid: 'Invalid',
        noSkills: 'No Hermes skills were found in the resolved roots.',
        noMatches: 'No skills match the current filter.',
        diagnostics: 'Diagnostics',
        noDiagnostics: 'No discovery warnings.',
        statusVisible: 'Visible',
        statusShadowed: 'Shadowed',
        statusAmbiguous: 'Ambiguous',
        statusPlatform: 'Other platform',
        statusEnvironment: 'Environment gate',
        statusDisabled: 'Disabled',
        statusInvalid: 'Invalid',
        statusTruncated: 'Truncated',
        bundle: 'Bundle',
        flat: 'Flat file',
        hermesHome: 'Hermes home',
        projectRoot: 'Project root',
        configPath: 'Config',
        incomplete: 'Some roots could not be read completely; the last good catalog is preserved.',
        truncatedNotice: 'The inventory reached maxSkills and omitted some visible skills.',
        untrusted: 'Project roots were skipped because the project is not trusted.',
        error: 'Error',
        updated: 'Updated {value}',
        tags: 'Tags',
      },
    }

    const PAGE = { display: 'grid', gap: 16, padding: '4px 0 24px' }
    const CARD = {
      padding: 16,
      borderRadius: 10,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-base)',
    }
    const TITLE = { margin: 0, fontSize: 18, lineHeight: '26px', color: 'var(--dsw-alias-label-primary)' }
    const SUBTITLE = { margin: '6px 0 0', fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' }
    const LABEL = { fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)' }
    const HINT = { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' }
    const PATH = { display: 'block', marginTop: 4, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-all' }
    const INPUT = {
      boxSizing: 'border-box',
      minWidth: 0,
      padding: '7px 10px',
      borderRadius: 7,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-base)',
      color: 'var(--dsw-alias-label-primary)',
      font: 'inherit',
      fontSize: 13,
    }
    const BUTTON = {
      padding: '7px 14px',
      borderRadius: 7,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-brand-primary)',
      color: '#fff',
      font: 'inherit',
      fontSize: 13,
      fontWeight: 600,
      cursor: 'pointer',
    }
    const ROW = {
      display: 'flex',
      gap: 12,
      alignItems: 'flex-start',
      padding: '10px 0',
      borderTop: '1px solid var(--dsw-alias-border-l1)',
    }
    const DESC = { marginTop: 4, fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)' }

    let translate = key => key

    function interpolate(template, values) {
      if (!values) return template
      return String(template).replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match)
    }

    function useInventory() {
      const [status, setStatus] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [workspace, setWorkspace] = React.useState('')
      const [search, setSearch] = React.useState('')
      const [filter, setFilter] = React.useState('all')

      async function load(nextWorkspace) {
        setLoading(true)
        setError(null)
        try {
          const path = (nextWorkspace ?? workspace).trim()
          const response = await fetch(`${STATUS_PATH}${path === '' ? '' : `?cwd=${encodeURIComponent(path)}`}`)
          const body = await response.json()
          if (!response.ok) throw new Error(body && body.error ? body.error : `HTTP ${response.status}`)
          setStatus(body)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setLoading(false)
        }
      }

      React.useEffect(() => { void load('') }, [])
      return { status, loading, error, workspace, setWorkspace, search, setSearch, filter, setFilter, load }
    }

    function HermesSkillsSection() {
      const inventory = useInventory()
      const t = (key, values) => interpolate(translate(key), values)
      const status = inventory.status
      const skills = status ? filterSkills(status.skills, inventory.search, inventory.filter) : []

      function refresh() {
        void inventory.load(inventory.workspace)
      }

      return h('div', { style: PAGE },
        h('div', { style: { ...CARD, display: 'grid', gap: 12 } },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' } },
            h('div', { style: { flex: '1 1 360px', minWidth: 0 } },
              h('h2', { style: TITLE }, t('title')),
              h('p', { style: SUBTITLE }, t('subtitle')),
            ),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
              h('input', {
                type: 'text',
                value: inventory.workspace,
                placeholder: t('workspacePlaceholder'),
                'aria-label': t('workspace'),
                style: { ...INPUT, width: 280 },
                onChange: event => inventory.setWorkspace(event.target.value),
                onKeyDown: event => { if (event.key === 'Enter') refresh() },
              }),
              h('button', {
                type: 'button',
                style: { ...BUTTON, opacity: inventory.loading ? 0.6 : 1 },
                disabled: inventory.loading,
                onClick: refresh,
              }, inventory.loading ? t('loading') : t('refresh')),
            ),
          ),
          h('p', { style: { ...HINT, margin: 0 } }, t('workspaceHint')),
          h('div', {
            role: 'status',
            style: { padding: '10px 12px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-layer-1)', ...HINT },
          }, t('readOnlyNotice')),
        ),

        inventory.error === null ? null : h('div', {
          role: 'alert',
          style: { ...CARD, borderColor: 'var(--dsw-alias-state-error-primary)' },
        }, h('strong', { style: { color: 'var(--dsw-alias-state-error-primary)' } }, t('loadFailed')), h('p', { style: { ...DESC, marginBottom: 0 } }, inventory.error)),

        status === null ? null : h('div', { style: { display: 'grid', gap: 16 } },
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 } },
            statCard(t('statDiscovered'), status.counts.discovered, t('overview')),
            statCard(t('statVisible'), status.counts.visible, t('overview')),
            statCard(t('statHidden'), status.counts.hidden, t('overview')),
            statCard(t('statInvalid'), status.counts.invalid, t('overview')),
          ),

          h('div', { style: CARD },
            h('h3', { style: { ...TITLE, fontSize: 15, lineHeight: '22px' } }, t('roots')),
            h('div', { style: { display: 'grid', gap: 2, marginTop: 6 } },
              h('div', { style: HINT }, `${t('hermesHome')}: ${status.hermesHome}`),
              h('div', { style: HINT }, `${t('projectRoot')}: ${status.projectRoot}`),
              h('div', { style: HINT }, `${t('configPath')}: ${status.configPath}${status.configExists ? '' : ' (missing)'}`),
            ),
            status.complete ? null : h('p', { role: 'status', style: { ...HINT, color: 'var(--dsw-alias-state-warn-primary)' } }, t('incomplete')),
            status.truncated ? h('p', { role: 'status', style: { ...HINT, color: 'var(--dsw-alias-state-warn-primary)' } }, t('truncatedNotice')) : null,
            h('div', { style: { marginTop: 8 } }, status.roots.map((root, index) => h('div', {
              key: root.id,
              style: { ...ROW, ...(index === 0 ? { borderTop: 'none' } : {}) },
            },
              h('div', { style: { flex: 1, minWidth: 0 } },
                h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                  h('strong', { style: LABEL }, root.label),
                  badge(root.exists ? t('rootPresent') : t('rootMissing'), root.exists ? 'success' : 'muted'),
                  badge(root.scope, 'muted'),
                ),
                h('code', { style: PATH }, root.path),
              ),
              h('span', { style: HINT }, t('rootCount', { total: root.skillCount, count: root.visibleCount })),
            ))),
          ),

          h('div', { style: CARD },
            h('h3', { style: { ...TITLE, fontSize: 15, lineHeight: '22px' } }, t('diagnostics')),
            status.diagnostics.length === 0
              ? h('p', { style: { ...HINT, marginBottom: 0 } }, t('noDiagnostics'))
              : h('div', { style: { marginTop: 6 } }, status.diagnostics.map((diagnostic, index) => h('div', {
                key: `${diagnostic.code}-${index}`,
                style: { ...ROW, ...(index === 0 ? { borderTop: 'none' } : {}) },
              },
                badge(diagnostic.code, diagnostic.severity === 'error' ? 'danger' : diagnostic.severity === 'warning' ? 'warn' : 'muted'),
                h('div', { style: { flex: 1, minWidth: 0 } },
                  h('div', { style: LABEL }, diagnostic.message),
                  diagnostic.path === undefined ? null : h('code', { style: PATH }, diagnostic.path),
                ),
              ))),
          ),

          h('div', { style: CARD },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' } },
              h('h3', { style: { ...TITLE, fontSize: 15, lineHeight: '22px' } }, `${t('skills')} (${skills.length})`),
              h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                h('input', {
                  type: 'search',
                  value: inventory.search,
                  placeholder: t('searchPlaceholder'),
                  'aria-label': t('search'),
                  style: { ...INPUT, width: 260 },
                  onChange: event => inventory.setSearch(event.target.value),
                }),
                h('select', {
                  value: inventory.filter,
                  'aria-label': t('filter'),
                  style: INPUT,
                  onChange: event => inventory.setFilter(event.target.value),
                },
                  filterOption('all', t('filterAll')),
                  filterOption('visible', t('filterVisible')),
                  filterOption('hidden', t('filterHidden')),
                  filterOption('invalid', t('filterInvalid')),
                ),
              ),
            ),
            skills.length === 0
              ? h('p', { style: { ...HINT, marginTop: 12, marginBottom: 0 } }, status.skills.length === 0 ? t('noSkills') : t('noMatches'))
              : h('div', { style: { marginTop: 8 } }, skills.map((skill, index) => skillRow(skill, index, t))),
          ),
        ),
      )
    }

    function statCard(label, value, note) {
      return h('div', { style: { ...CARD, display: 'grid', gap: 2 } },
        h('span', { style: HINT }, label),
        h('strong', { style: { fontSize: 24, lineHeight: '32px', color: 'var(--dsw-alias-label-primary)' } }, String(value)),
        h('span', { style: HINT }, note),
      )
    }

    function skillRow(skill, index, t) {
      const name = skill.name === undefined ? skill.relativePath : skill.name
      const reason = skill.hiddenReason
      return h('div', {
        key: `${skill.rootId}-${skill.relativePath}`,
        style: { ...ROW, ...(index === 0 ? { borderTop: 'none' } : {}) },
      },
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('strong', { style: LABEL }, name),
            skill.category === '' ? null : badge(skill.category, 'muted'),
            badge(statusLabel(reason, t), statusTone(reason)),
            badge(skill.format === 'bundle' ? t('bundle') : t('flat'), 'muted'),
          ),
          h('div', { style: DESC }, skill.description === '' ? (skill.error ? skill.error.message : '') : skill.description),
          h('div', { style: { ...HINT, marginTop: 2 } }, `${skill.rootLabel} - ${skill.relativePath}`),
          skill.tags.length === 0 ? null : h('div', { style: { ...HINT, marginTop: 2 } }, `${t('tags')}: ${skill.tags.join(', ')}`),
          skill.error === undefined || skill.description !== '' ? null : h('code', { style: PATH }, skill.error.message),
        ),
        h('span', { style: HINT }, formatBytes(skill.bytes)),
      )
    }

    function filterSkills(skills, search, filter) {
      const needle = search.trim().toLowerCase()
      return skills.filter(skill => {
        if (filter === 'visible' && !skill.visible) return false
        if (filter === 'hidden' && (!skill.valid || skill.visible)) return false
        if (filter === 'invalid' && skill.valid) return false
        if (needle === '') return true
        return [skill.name, skill.description, skill.category, skill.relativePath, ...(skill.tags ?? [])]
          .filter(value => typeof value === 'string')
          .some(value => value.toLowerCase().includes(needle))
      })
    }

    function statusLabel(reason, t) {
      switch (reason) {
        case null:
        case undefined: return t('statusVisible')
        case 'shadowed': return t('statusShadowed')
        case 'ambiguous': return t('statusAmbiguous')
        case 'platform': return t('statusPlatform')
        case 'environment': return t('statusEnvironment')
        case 'disabled': return t('statusDisabled')
        case 'truncated': return t('statusTruncated')
        default: return t('statusInvalid')
      }
    }

    function statusTone(reason) {
      if (reason === null || reason === undefined) return 'success'
      if (reason === 'shadowed' || reason === 'truncated') return 'muted'
      if (reason === 'ambiguous') return 'warn'
      return 'danger'
    }

    function badge(text, tone) {
      const colors = {
        success: 'var(--dsw-alias-state-success-primary)',
        warn: 'var(--dsw-alias-state-warn-primary)',
        danger: 'var(--dsw-alias-state-error-primary)',
        muted: 'var(--dsw-alias-label-secondary)',
      }
      return h('span', {
        style: {
          display: 'inline-block',
          padding: '1px 7px',
          borderRadius: 999,
          border: `1px solid ${colors[tone] ?? colors.muted}`,
          color: colors[tone] ?? colors.muted,
          fontSize: 11,
          lineHeight: '16px',
          whiteSpace: 'nowrap',
        },
      }, text)
    }

    function filterOption(value, label) {
      return h('option', { key: value, value }, label)
    }

    function formatBytes(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return ''
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      return `${(value / (1024 * 1024)).toFixed(1)} MB`
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        translate = ctx.locale.bind(NS)
        ctx.effect(() => {
          const disposers = [
            ctx.locale.register(NS, 'en', DICTIONARIES.en),
            ctx.locale.register(NS, 'zh', DICTIONARIES.en),
          ]
          return () => { for (const dispose of disposers) dispose() }
        }, 'hermes-skill: dictionaries')
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'hermes-skill',
          order: 46,
          label: () => translate('nav'),
          locale: NS,
        }, HermesSkillsSection))
      },
    }
  },
})
