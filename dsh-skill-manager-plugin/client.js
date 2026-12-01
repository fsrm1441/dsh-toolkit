/**
 * Browser half of the skill manager bundle: a Settings -> Skills section that
 * lists managed local skills and exposes the same create/update/delete
 * operations as the `skill_manage` agent tool.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-skill-manager',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'skillManager'

    const DICTIONARIES = {
      en: {
        overviewTitle: 'Overview',
        overviewNote: 'Counted from the current listing',
        statTotal: 'Skills',
        statValid: 'Valid',
        statInvalid: 'Invalid',
        statModel: 'Model-invocable',
        statUser: 'User-invocable',
        statBytes: 'Total size',
        statTotalNote: '{project} project · {user} user',
        statValidNote: '{invalid} invalid',
        statModelNote: 'Loadable by the model',
        statUserNote: 'Callable with /name',
        distributionTitle: 'By root',
        distributionNote: '{count} root(s)',
        invocationTitle: 'Invocation',
        formatTitle: 'Format',
        chartEmpty: 'Nothing to chart yet.',
        rootProjectDsh: 'Project .dsh',
        rootProjectAgents: 'Project .agents',
        rootUserDsh: 'User .dsh',
        rootUserAgents: 'User .agents',
        bundleShort: 'Bundle',
        flatShort: 'Flat file',
        viewLabel: 'View',
        viewCards: 'Cards',
        viewList: 'List',
        sortLabel: 'Sort',
        sortName: 'Name',
        sortUpdated: 'Recently updated',
        sortSize: 'Largest first',
        rootCount: '{count}',
        noBytes: '—',
        updatedOn: 'Updated {value}',
        duplicate: 'Duplicate name',
        nav: 'Skills',
        title: 'Skill manager',
        subtitle: 'Browse and edit local skills in project and user roots. Changes appear in the next model step after the skill provider refreshes.',
        workspace: 'Workspace',
        workspacePlaceholder: 'D:\\project\\my-project',
        workspaceHint: 'Project roots are resolved upward from this path to the nearest .git directory. Leave blank to use the configured or host working directory.',
        refresh: 'Refresh',
        loading: 'Loading skills...',
        newSkill: 'New skill',
        search: 'Search',
        searchPlaceholder: 'Filter by name or description',
        scopeFilter: 'Scope',
        allScopes: 'All scopes',
        project: 'Project',
        user: 'User',
        root: 'Root',
        format: 'Format',
        bundle: 'Directory bundle (name/SKILL.md)',
        flat: 'Flat file (name.md)',
        name: 'Name',
        nameHint: 'Use kebab-case, for example release-checklist.',
        description: 'Description',
        descriptionHint: 'A short routing sentence shown in the model skill catalog.',
        whenToUse: 'When to use',
        whenToUseHint: 'Optional extra routing guidance. Leave empty to omit it.',
        body: 'Instructions',
        bodyHint: 'Markdown instructions the agent loads before acting on the skill.',
        invocation: 'Invocation',
        modelInvocable: 'Model can load this skill',
        userInvocable: 'Users can invoke it with /name',
        save: 'Save',
        saving: 'Saving...',
        create: 'Create',
        cancel: 'Cancel',
        edit: 'Edit',
        delete: 'Delete',
        deleteConfirm: 'Confirm delete',
        deleting: 'Deleting...',
        deleteWarning: 'Deleting a directory bundle also removes its references, scripts, and assets. This cannot be undone.',
        created: 'Skill created.',
        updated: 'Skill updated.',
        deleted: 'Skill deleted.',
        noSkills: 'No managed skills yet. Create one or point the workspace at a project that has skills.',
        noMatches: 'No skills match the current filter.',
        emptyList: 'No skills were found in the managed roots.',
        loadFailed: 'Could not load skills',
        readFailed: 'Could not read the skill',
        saveFailed: 'Could not save the skill',
        deleteFailed: 'Could not delete the skill',
        invalid: 'Invalid',
        invalidDetail: 'Validation failed: {error}',
        modelAndUser: 'Model + user',
        modelOnly: 'Model only',
        userOnly: 'User only',
        hidden: 'Not invocable',
        valid: 'Valid',
        roots: 'Roots',
        exists: 'present',
        missing: 'not created',
        incomplete: 'Some roots could not be read completely.',
        truncated: 'The skill list reached its configured limit.',
        path: 'Path',
        descriptionEmpty: 'No description',
        createdLabel: 'Created',
        updatedLabel: 'Updated',
        scopeLabel: 'Scope',
        confirmHint: 'Click Confirm delete to permanently remove this skill.',
        itemCount: '{count} skill(s)',
        selectedRoot: 'Selected root',
        scopeConflict: 'Choose a root inside the selected scope.',
        required: 'Name, description, and instructions are required.',
      },
      zh: {
        overviewTitle: '概览',
        overviewNote: '按当前列表实时统计',
        statTotal: '技能总数',
        statValid: '有效',
        statInvalid: '无效',
        statModel: '模型可调用',
        statUser: '用户可调用',
        statBytes: '总大小',
        statTotalNote: '{project} 个项目 · {user} 个用户',
        statValidNote: '{invalid} 个无效',
        statModelNote: '模型可加载',
        statUserNote: '可用 /名称 调用',
        distributionTitle: '根目录分布',
        distributionNote: '{count} 个根目录',
        invocationTitle: '调用方式',
        formatTitle: '格式',
        chartEmpty: '暂无可统计的技能。',
        rootProjectDsh: '项目 .dsh',
        rootProjectAgents: '项目 .agents',
        rootUserDsh: '用户 .dsh',
        rootUserAgents: '用户 .agents',
        bundleShort: '目录包',
        flatShort: '单文件',
        viewLabel: '视图',
        viewCards: '卡片',
        viewList: '列表',
        sortLabel: '排序',
        sortName: '名称',
        sortUpdated: '最近更新',
        sortSize: '体积从大到小',
        rootCount: '{count} 个',
        noBytes: '—',
        updatedOn: '更新于 {value}',
        duplicate: '重名',
        nav: '技能',
        title: '技能管理',
        subtitle: '浏览和编辑项目与用户目录中的本地技能。技能提供方刷新后，变更会在下一个模型步骤生效。',
        workspace: '工作区',
        workspacePlaceholder: 'D:\\project\\my-project',
        workspaceHint: '项目根目录会从此路径向上查找最近的 .git 目录。留空时使用插件配置或宿主工作目录。',
        refresh: '刷新',
        loading: '正在加载技能...',
        newSkill: '新建技能',
        search: '搜索',
        searchPlaceholder: '按名称或描述筛选',
        scopeFilter: '范围',
        allScopes: '全部范围',
        project: '项目',
        user: '用户',
        root: '根目录',
        format: '格式',
        bundle: '目录包（name/SKILL.md）',
        flat: '单文件（name.md）',
        name: '名称',
        nameHint: '使用 kebab-case，例如 release-checklist。',
        description: '描述',
        descriptionHint: '模型技能目录中展示的简短路由说明。',
        whenToUse: '使用时机',
        whenToUseHint: '可选的补充路由说明，留空则不写入。',
        body: '指令正文',
        bodyHint: 'Agent 执行该技能前加载的 Markdown 指令。',
        invocation: '调用控制',
        modelInvocable: '允许模型加载此技能',
        userInvocable: '允许用户通过 /名称 调用',
        save: '保存',
        saving: '正在保存...',
        create: '创建',
        cancel: '取消',
        edit: '编辑',
        delete: '删除',
        deleteConfirm: '确认删除',
        deleting: '正在删除...',
        deleteWarning: '删除目录包会同时移除其中的 references、scripts 和 assets，且无法撤销。',
        created: '技能已创建。',
        updated: '技能已更新。',
        deleted: '技能已删除。',
        noSkills: '还没有受管理的技能。可以新建一个，或把工作区指向包含技能的项目。',
        noMatches: '没有技能匹配当前筛选条件。',
        emptyList: '受管理的根目录中没有找到技能。',
        loadFailed: '加载技能失败',
        readFailed: '读取技能失败',
        saveFailed: '保存技能失败',
        deleteFailed: '删除技能失败',
        invalid: '无效',
        invalidDetail: '校验失败：{error}',
        modelAndUser: '模型 + 用户',
        modelOnly: '仅模型',
        userOnly: '仅用户',
        hidden: '不可调用',
        valid: '有效',
        roots: '根目录',
        exists: '已存在',
        missing: '未创建',
        incomplete: '部分根目录未能完整读取。',
        truncated: '技能列表已达到配置上限。',
        path: '路径',
        descriptionEmpty: '无描述',
        createdLabel: '创建',
        updatedLabel: '更新',
        scopeLabel: '范围',
        confirmHint: '再次点击“确认删除”将永久移除此技能。',
        itemCount: '{count} 个技能',
        selectedRoot: '当前根目录',
        scopeConflict: '请选择与当前范围匹配的根目录。',
        required: '名称、描述和指令正文都不能为空。',
      },
    }

    let translate = key => key

    const CARD = {
      boxSizing: 'border-box',
      padding: 16,
      border: '1px solid var(--dsw-alias-border-l1)',
      borderRadius: 12,
      background: 'var(--dsw-alias-bg-layer-1)',
      minWidth: 0,
    }
    const LABEL = {
      display: 'block',
      marginBottom: 6,
      fontSize: 13,
      fontWeight: 500,
      color: 'var(--dsw-alias-label-primary)',
    }
    const HINT = {
      margin: '4px 0 0',
      fontSize: 12,
      lineHeight: 1.55,
      color: 'var(--dsw-alias-label-secondary)',
    }
    const FIELD = {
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
    const TEXTAREA = { ...FIELD, minHeight: 150, resize: 'vertical', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }
    const ACTION = {
      appearance: 'none',
      border: '1px solid transparent',
      borderRadius: 8,
      padding: '7px 14px',
      fontSize: 13,
      fontWeight: 500,
      cursor: 'pointer',
      background: 'var(--dsw-alias-brand-primary)',
      color: 'var(--dsw-alias-bg-base)',
    }
    const SECONDARY = {
      appearance: 'none',
      borderRadius: 8,
      padding: '7px 14px',
      fontSize: 13,
      cursor: 'pointer',
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'transparent',
      color: 'var(--dsw-alias-label-primary)',
    }
    const DANGER = {
      ...SECONDARY,
      borderColor: 'var(--dsw-alias-state-error-primary)',
      color: 'var(--dsw-alias-state-error-primary)',
    }
    const ROW = {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
      padding: '12px 0',
      borderTop: '1px solid var(--dsw-alias-border-l1)',
      minWidth: 0,
    }
    const BADGE = {
      display: 'inline-flex',
      alignItems: 'center',
      padding: '2px 7px',
      borderRadius: 999,
      border: '1px solid var(--dsw-alias-border-l1)',
      fontSize: 11,
      lineHeight: '16px',
      color: 'var(--dsw-alias-label-secondary)',
      background: 'var(--dsw-alias-bg-base)',
      whiteSpace: 'nowrap',
    }
    const NOTICE = error => ({
      marginTop: 12,
      padding: '9px 11px',
      borderRadius: 8,
      border: '1px solid var(--dsw-alias-border-l1)',
      borderLeft: `3px solid var(--dsw-alias-${error ? 'state-error' : 'state-success'}-primary)`,
      background: 'var(--dsw-alias-bg-layer-1)',
      color: error ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-primary)',
      fontSize: 12,
      lineHeight: '18px',
      overflowWrap: 'anywhere',
    })


    const CSS = `
.dsm-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 10px; margin-top: 14px; }
.dsm-tile { box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); min-width: 0; }
.dsm-tileLabel { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-tileValue { font-size: 20px; line-height: 28px; font-weight: 600; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-tileNote { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-tile[data-tone='success'] .dsm-tileValue { color: var(--dsw-alias-state-success-primary); }
.dsm-tile[data-tone='error'] .dsm-tileValue { color: var(--dsw-alias-state-error-primary); }
.dsm-charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-top: 12px; }
.dsm-chart { box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); min-width: 0; }
.dsm-chartHead { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.dsm-chartTitle { font-size: 12px; line-height: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dsm-chartNote { margin-left: auto; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsm-chartEmpty { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsm-bar { display: flex; width: 100%; height: 8px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); }
.dsm-seg { height: 100%; min-width: 3px; transition: width 200ms ease; }
.dsm-seg[data-root='project-dsh'], .dsm-swatch[data-root='project-dsh'], .dsm-cardDot[data-root='project-dsh'] { background: var(--dsw-alias-brand-primary); }
.dsm-seg[data-root='project-agents'], .dsm-swatch[data-root='project-agents'], .dsm-cardDot[data-root='project-agents'] { background: var(--dsw-alias-state-success-primary); }
.dsm-seg[data-root='user-dsh'], .dsm-swatch[data-root='user-dsh'], .dsm-cardDot[data-root='user-dsh'] { background: var(--dsw-alias-state-warn-primary); }
.dsm-seg[data-root='user-agents'], .dsm-swatch[data-root='user-agents'], .dsm-cardDot[data-root='user-agents'] { background: var(--dsw-alias-label-secondary); }
.dsm-seg[data-tone='brand'], .dsm-swatch[data-tone='brand'] { background: var(--dsw-alias-brand-primary); }
.dsm-seg[data-tone='success'], .dsm-swatch[data-tone='success'] { background: var(--dsw-alias-state-success-primary); }
.dsm-seg[data-tone='warn'], .dsm-swatch[data-tone='warn'] { background: var(--dsw-alias-state-warn-primary); }
.dsm-seg[data-tone='muted'], .dsm-swatch[data-tone='muted'] { background: var(--dsw-alias-label-secondary); }
.dsm-legend { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 3px 12px; margin: 0; }
.dsm-legendItem { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsm-swatch { flex: none; width: 8px; height: 8px; border-radius: 2px; }
.dsm-legendLabel { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-legendValue { margin-left: auto; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsm-groups { display: grid; gap: 18px; margin-top: 14px; }
.dsm-groupHead { display: flex; align-items: center; gap: 8px; min-width: 0; margin-bottom: 8px; }
.dsm-groupName { font-size: 13px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); white-space: nowrap; }
.dsm-groupPath { margin-left: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(232px, 1fr)); gap: 10px; }
.dsm-card { box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); min-width: 0; cursor: pointer; transition: border-color 150ms ease, box-shadow 150ms ease; }
.dsm-card:hover { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06); }
.dsm-card:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsm-card[data-invalid='true'] { border-left: 3px solid var(--dsw-alias-state-error-primary); }
.dsm-cardTop { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsm-cardName { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; line-height: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-cardDot { flex: none; width: 8px; height: 8px; border-radius: 50%; margin-left: auto; }
.dsm-cardBadges { display: flex; gap: 4px; flex-wrap: wrap; }
.dsm-cardDesc { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.dsm-cardDesc[data-invalid='true'] { color: var(--dsw-alias-state-error-primary); }
.dsm-cardFoot { display: flex; align-items: center; gap: 8px; margin-top: auto; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.dsm-cardAction { margin-left: auto; color: var(--dsw-alias-brand-primary); font-weight: 500; white-space: nowrap; }
.dsm-toggle { display: inline-flex; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; }
.dsm-toggleBtn { appearance: none; border: 0; background: transparent; padding: 7px 12px; font: inherit; font-size: 13px; line-height: 18px; cursor: pointer; color: var(--dsw-alias-label-secondary); }
.dsm-toggleBtn + .dsm-toggleBtn { border-left: 1px solid var(--dsw-alias-border-l1); }
.dsm-toggleBtn[data-active='true'] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600; }
.dsm-toggleBtn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  .dsm-seg, .dsm-card { transition: none; }
}
`

    function interpolate(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
      ))
    }

    // The Settings page can be served from an app scheme (dsh-app://), a
    // file:// document, or an http origin. A relative 'api/...' resolves
    // against the document path and misses the Host's exact /api routes (the
    // shared RPC channel then answers 400 "body is not JSON"), so every route
    // is addressed at the origin root instead.
    const API_BASE = '/api/skill-manager.'

    async function requestJson(path, options) {
      const response = await fetch(path, {
        ...options,
        headers: { accept: 'application/json', ...(options?.headers ?? {}) },
      })
      // Read the body once as text: an error response may be plain text from
      // the transport instead of the route's JSON, and that text is the only
      // clue to what actually failed.
      const text = await response.text().catch(() => '')
      let payload = null
      try { payload = text === '' ? null : JSON.parse(text) } catch {}
      if (!response.ok) {
        const detail = payload?.error
          ?? (text.trim() === '' ? '' : text.trim().slice(0, 300))
        throw new Error(detail === ''
          ? `HTTP ${response.status}`
          : `HTTP ${response.status}: ${detail}`)
      }
      if (payload === null) throw new Error('the server returned an empty or non-JSON response')
      return payload
    }

    function invocationLabel(skill, t) {
      if (skill.invocation.modelInvocable && skill.invocation.userInvocable) return t('modelAndUser')
      if (skill.invocation.modelInvocable) return t('modelOnly')
      if (skill.invocation.userInvocable) return t('userOnly')
      return t('hidden')
    }


    const ROOT_ORDER = ['project-dsh', 'project-agents', 'user-dsh', 'user-agents']
    const ROOT_NAME_KEYS = {
      'project-dsh': 'rootProjectDsh',
      'project-agents': 'rootProjectAgents',
      'user-dsh': 'rootUserDsh',
      'user-agents': 'rootUserAgents',
    }

    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
      if (bytes < 1024) return `${Math.round(bytes)} B`
      const units = ['KB', 'MB', 'GB']
      let value = bytes / 1024
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit += 1
      }
      return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`
    }

    function formatDate(value) {
      if (typeof value !== 'string' || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      } catch {
        return date.toISOString().slice(0, 10)
      }
    }

    function summarizeSkills(skills) {
      const summary = {
        total: skills.length,
        valid: 0,
        invalid: 0,
        project: 0,
        user: 0,
        modelInvocable: 0,
        userInvocable: 0,
        both: 0,
        modelOnly: 0,
        userOnly: 0,
        hidden: 0,
        bundle: 0,
        flat: 0,
        bytes: 0,
        roots: [],
      }
      const order = []
      const byRoot = new Map()
      for (const skill of skills) {
        const invalid = skill.invalid === true
        if (invalid) summary.invalid += 1
        else summary.valid += 1
        if (skill.scope === 'user') summary.user += 1
        else summary.project += 1
        if (!invalid) {
          const model = skill.invocation?.modelInvocable === true
          const user = skill.invocation?.userInvocable === true
          if (model && user) summary.both += 1
          else if (model) summary.modelOnly += 1
          else if (user) summary.userOnly += 1
          else summary.hidden += 1
          if (model) summary.modelInvocable += 1
          if (user) summary.userInvocable += 1
        }
        if (skill.format === 'flat') summary.flat += 1
        else summary.bundle += 1
        if (typeof skill.bytes === 'number' && Number.isFinite(skill.bytes)) summary.bytes += skill.bytes
        let entry = byRoot.get(skill.root)
        if (entry === undefined) {
          entry = { root: skill.root, count: 0, invalid: 0, bytes: 0 }
          byRoot.set(skill.root, entry)
          order.push(skill.root)
        }
        entry.count += 1
        if (invalid) entry.invalid += 1
        if (typeof skill.bytes === 'number' && Number.isFinite(skill.bytes)) entry.bytes += skill.bytes
      }
      for (const root of order) summary.roots.push(byRoot.get(root))
      return summary
    }

    function percentOf(value, total) {
      if (!(total > 0)) return 0
      return Math.round((value / total) * 1000) / 10
    }

    function skillSort(sort) {
      if (sort === 'updated') {
        return (left, right) => String(right.updatedAt ?? '').localeCompare(String(left.updatedAt ?? ''))
          || String(left.name).localeCompare(String(right.name))
      }
      if (sort === 'size') {
        return (left, right) => (Number(right.bytes) || 0) - (Number(left.bytes) || 0)
          || String(left.name).localeCompare(String(right.name))
      }
      return (left, right) => String(left.name).localeCompare(String(right.name))
        || String(left.root).localeCompare(String(right.root))
    }

    function SkillManagerSection(props) {
      const t = typeof props.t === 'function' ? props.t : translate
      const [status, setStatus] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [busy, setBusy] = React.useState('')
      const [notice, setNotice] = React.useState(null)
      const [cwd, setCwd] = React.useState(() => {
        try { return window.localStorage.getItem('dsh.skillManager.cwd') ?? '' } catch { return '' }
      })
      const [query, setQuery] = React.useState('')
      const [scopeFilter, setScopeFilter] = React.useState('all')
      const [draft, setDraft] = React.useState(null)
      const [deleteArmed, setDeleteArmed] = React.useState(false)
      const [rowDelete, setRowDelete] = React.useState('')
      const [view, setView] = React.useState(() => {
        try {
          return window.localStorage.getItem('dsh.skillManager.view') === 'list' ? 'list' : 'cards'
        } catch {
          return 'cards'
        }
      })
      const [sort, setSort] = React.useState(() => {
        try {
          const saved = window.localStorage.getItem('dsh.skillManager.sort')
          return saved === 'updated' || saved === 'size' ? saved : 'name'
        } catch {
          return 'name'
        }
      })

      React.useEffect(() => {
        try {
          window.localStorage.setItem('dsh.skillManager.cwd', cwd)
          window.localStorage.setItem('dsh.skillManager.view', view)
          window.localStorage.setItem('dsh.skillManager.sort', sort)
        } catch {}
      }, [cwd, view, sort])

      async function load(nextCwd = cwd) {
        setLoading(true)
        try {
          const params = new URLSearchParams()
          if (nextCwd.trim() !== '') params.set('cwd', nextCwd.trim())
          const payload = await requestJson(`${API_BASE}status?${params.toString()}`)
          setStatus(payload)
        } catch (error) {
          setNotice({ kind: 'error', text: `${t('loadFailed')}: ${error instanceof Error ? error.message : String(error)}` })
        } finally {
          setLoading(false)
        }
      }

      React.useEffect(() => { void load() }, [])

      function updateDraft(key, value) {
        setDeleteArmed(false)
        setDraft(current => current === null ? current : { ...current, [key]: value })
      }

      function changeScope(value) {
        setDeleteArmed(false)
        setDraft(current => current === null ? current : {
          ...current,
          scope: value,
          root: value === 'user' ? 'user-dsh' : 'project-dsh',
        })
      }

      function beginCreate() {
        setDeleteArmed(false)
        setRowDelete('')
        setNotice(null)
        setDraft({
          mode: 'create',
          name: '',
          description: '',
          whenToUse: '',
          body: '',
          scope: 'project',
          root: 'project-dsh',
          format: 'bundle',
          modelInvocable: true,
          userInvocable: true,
          path: '',
        })
      }

      async function beginEdit(skill) {
        setBusy('read')
        setDeleteArmed(false)
        setRowDelete('')
        setNotice(null)
        try {
          const params = new URLSearchParams({ name: skill.name, root: skill.root })
          if (cwd.trim() !== '') params.set('cwd', cwd.trim())
          const payload = await requestJson(`${API_BASE}get?${params.toString()}`)
          const full = payload.skill
          setDraft({
            mode: 'update',
            name: full.name,
            description: full.description,
            whenToUse: full.whenToUse ?? '',
            body: full.body ?? '',
            scope: full.scope,
            root: full.root,
            format: full.format,
            modelInvocable: full.invocation.modelInvocable,
            userInvocable: full.invocation.userInvocable,
            path: full.path,
          })
        } catch (error) {
          setNotice({ kind: 'error', text: `${t('readFailed')}: ${error instanceof Error ? error.message : String(error)}` })
        } finally {
          setBusy('')
        }
      }

      async function saveDraft() {
        if (draft === null || busy !== '') return
        if (draft.name.trim() === '' || draft.description.trim() === '' || draft.body.trim() === '') {
          setNotice({ kind: 'error', text: t('required') })
          return
        }
        setBusy('save')
        setNotice(null)
        try {
          const payload = await requestJson(`${API_BASE}save`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: draft.mode,
              cwd: cwd.trim() === '' ? undefined : cwd.trim(),
              name: draft.name.trim(),
              description: draft.description,
              whenToUse: draft.whenToUse,
              body: draft.body,
              scope: draft.scope,
              root: draft.root,
              format: draft.format,
              modelInvocable: draft.modelInvocable,
              userInvocable: draft.userInvocable,
            }),
          })
          setNotice({ kind: 'success', text: draft.mode === 'create' ? t('created') : t('updated') })
          setDraft(null)
          await load()
          if (payload?.skill?.name !== undefined) setScopeFilter('all')
        } catch (error) {
          setNotice({ kind: 'error', text: `${t('saveFailed')}: ${error instanceof Error ? error.message : String(error)}` })
        } finally {
          setBusy('')
        }
      }

      async function removeDraft() {
        if (draft === null || draft.mode !== 'update' || busy !== '') return
        if (!deleteArmed) {
          setDeleteArmed(true)
          return
        }
        setBusy('delete')
        setNotice(null)
        try {
          await requestJson(`${API_BASE}delete`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: 'delete',
              cwd: cwd.trim() === '' ? undefined : cwd.trim(),
              name: draft.name,
              root: draft.root,
              scope: draft.scope,
              confirm: true,
            }),
          })
          setNotice({ kind: 'success', text: t('deleted') })
          setDraft(null)
          setDeleteArmed(false)
          await load()
        } catch (error) {
          setNotice({ kind: 'error', text: `${t('deleteFailed')}: ${error instanceof Error ? error.message : String(error)}` })
        } finally {
          setBusy('')
        }
      }

      async function deleteRow(skill) {
        if (busy !== '') return
        const key = `${skill.root}:${skill.path}`
        if (rowDelete !== key) {
          setRowDelete(key)
          setNotice({ kind: 'error', text: t('confirmHint') })
          return
        }
        setBusy('delete-row')
        setNotice(null)
        try {
          await requestJson(`${API_BASE}delete`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: 'delete',
              cwd: cwd.trim() === '' ? undefined : cwd.trim(),
              name: skill.name,
              root: skill.root,
              scope: skill.scope,
              confirm: true,
            }),
          })
          setNotice({ kind: 'success', text: t('deleted') })
          setRowDelete('')
          await load()
        } catch (error) {
          setNotice({ kind: 'error', text: `${t('deleteFailed')}: ${error instanceof Error ? error.message : String(error)}` })
        } finally {
          setBusy('')
        }
      }

      const skills = Array.isArray(status?.skills) ? status.skills : []
      const availableRoots = Array.isArray(status?.roots) ? status.roots : []
      const scopeRoots = draft === null ? [] : availableRoots.filter(root => root.scope === draft.scope)

      // One loaded snapshot feeds the listing, the overview charts, and the
      // duplicate-name markers, so every figure agrees with the rows below.
      const filteredSkills = skills.filter(skill => {
        if (scopeFilter !== 'all' && skill.scope !== scopeFilter) return false
        if (query.trim() === '') return true
        const needle = query.trim().toLowerCase()
        return String(skill.name).toLowerCase().includes(needle)
          || String(skill.description ?? '').toLowerCase().includes(needle)
      })
      const visibleSkills = filteredSkills.slice().sort(skillSort(sort))
      const summary = summarizeSkills(skills)
      const rootMeta = new Map(availableRoots.map(root => [root.id, root]))
      const chartRoots = ROOT_ORDER.map(id => {
        const meta = rootMeta.get(id)
        const stat = summary.roots.find(item => item.root === id)
        return {
          id,
          label: ROOT_NAME_KEYS[id] === undefined ? (meta?.label ?? id) : t(ROOT_NAME_KEYS[id]),
          path: meta?.path ?? '',
          exists: meta?.exists === true,
          count: stat?.count ?? 0,
          invalid: stat?.invalid ?? 0,
        }
      })
      const nameCounts = new Map()
      for (const skill of skills) nameCounts.set(skill.name, (nameCounts.get(skill.name) ?? 0) + 1)
      const duplicateNames = new Set()
      for (const [skillName, count] of nameCounts) if (count > 1) duplicateNames.add(skillName)

      function fieldBlock(labelText, control, hint) {
        return h('label', { style: { display: 'block', minWidth: 0 } },
          h('span', { style: LABEL }, labelText),
          control,
          hint ? h('span', { style: HINT }, hint) : null,
        )
      }

      const isCreate = draft?.mode === 'create'
      const isBusy = busy !== ''

      function statTile(props) {
        return h('div', { className: 'dsm-tile', 'data-tone': props.tone },
          h('span', { className: 'dsm-tileLabel' }, props.label),
          h('span', { className: 'dsm-tileValue', title: props.valueTitle }, props.value),
          props.note ? h('span', { className: 'dsm-tileNote', title: props.noteTitle ?? props.note }, props.note) : null,
        )
      }

      function stackedBar(segments, labelText) {
        const total = segments.reduce((sum, segment) => sum + (Number(segment.value) || 0), 0)
        if (total <= 0) return null
        return h('div', { className: 'dsm-bar', role: 'img', 'aria-label': labelText },
          segments.filter(segment => segment.value > 0).map(segment => h('div', {
            key: segment.key,
            className: 'dsm-seg',
            'data-root': segment.root,
            'data-tone': segment.tone,
            title: `${segment.label}: ${segment.value} (${percentOf(segment.value, total)}%)`,
            style: { width: `${(segment.value / total) * 100}%` },
          })),
        )
      }

      function legendList(items) {
        return h('div', { className: 'dsm-legend' },
          items.map(item => h('div', { key: item.key, className: 'dsm-legendItem', title: item.title },
            h('span', { className: 'dsm-swatch', 'data-root': item.root, 'data-tone': item.tone, 'aria-hidden': true }),
            h('span', { className: 'dsm-legendLabel' }, item.label),
            h('span', { className: 'dsm-legendValue' }, item.value),
          )),
        )
      }

      function chartBlock(title, note, segments, items) {
        const total = segments.reduce((sum, segment) => sum + (Number(segment.value) || 0), 0)
        return h('div', { className: 'dsm-chart' },
          h('div', { className: 'dsm-chartHead' },
            h('span', { className: 'dsm-chartTitle' }, title),
            note ? h('span', { className: 'dsm-chartNote' }, note) : null,
          ),
          total > 0
            ? stackedBar(segments, title)
            : h('p', { className: 'dsm-chartEmpty' }, t('chartEmpty')),
          legendList(items),
        )
      }

      function overviewCard() {
        const rootSegments = chartRoots.map(group => ({
          key: group.id,
          root: group.id,
          label: group.label,
          value: group.count,
        }))
        const invocationSegments = [
          { key: 'both', tone: 'brand', label: t('modelAndUser'), value: summary.both },
          { key: 'model', tone: 'success', label: t('modelOnly'), value: summary.modelOnly },
          { key: 'user', tone: 'warn', label: t('userOnly'), value: summary.userOnly },
          { key: 'none', tone: 'muted', label: t('hidden'), value: summary.hidden },
        ]
        const formatSegments = [
          { key: 'bundle', tone: 'brand', label: t('bundleShort'), value: summary.bundle },
          { key: 'flat', tone: 'success', label: t('flatShort'), value: summary.flat },
        ]
        return h('section', { style: CARD, 'aria-label': t('overviewTitle') },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
            h('h3', { style: { margin: 0, fontSize: 15, lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' } }, t('overviewTitle')),
            h('span', { style: { ...HINT, margin: 0, marginLeft: 'auto' } }, t('overviewNote')),
          ),
          h('div', { className: 'dsm-tiles' },
            statTile({
              label: t('statTotal'),
              value: String(summary.total),
              note: interpolate(t('statTotalNote'), { project: summary.project, user: summary.user }),
            }),
            statTile({
              label: t('statValid'),
              value: String(summary.valid),
              tone: 'success',
              note: summary.invalid > 0 ? interpolate(t('statValidNote'), { invalid: summary.invalid }) : undefined,
            }),
            statTile({
              label: t('statInvalid'),
              value: String(summary.invalid),
              tone: summary.invalid > 0 ? 'error' : undefined,
            }),
            statTile({ label: t('statModel'), value: String(summary.modelInvocable), note: t('statModelNote') }),
            statTile({ label: t('statUser'), value: String(summary.userInvocable), note: t('statUserNote') }),
            statTile({ label: t('statBytes'), value: formatBytes(summary.bytes), valueTitle: `${summary.bytes} B` }),
          ),
          h('div', { className: 'dsm-charts' },
            chartBlock(
              t('distributionTitle'),
              interpolate(t('distributionNote'), { count: chartRoots.length }),
              rootSegments,
              chartRoots.map(group => ({
                key: group.id,
                root: group.id,
                label: group.label,
                title: group.path === '' ? group.label : `${group.path} (${group.exists ? t('exists') : t('missing')})`,
                value: String(group.count),
              })),
            ),
            chartBlock(
              t('invocationTitle'),
              null,
              invocationSegments,
              invocationSegments.map(segment => ({
                key: segment.key,
                tone: segment.tone,
                label: segment.label,
                value: String(segment.value),
              })),
            ),
            chartBlock(
              t('formatTitle'),
              null,
              formatSegments,
              formatSegments.map(segment => ({
                key: segment.key,
                tone: segment.tone,
                label: segment.label,
                value: String(segment.value),
              })),
            ),
          ),
        )
      }

      function skillRow(skill) {
        const key = `${skill.root}:${skill.path}`
        return h('div', { key, style: ROW },
          h('div', { style: { minWidth: 0, display: 'grid', gap: 5, flex: '1 1 auto' } },
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
              h('strong', { style: { fontSize: 14, color: 'var(--dsw-alias-label-primary)' } }, skill.name),
              h('span', { style: { ...BADGE, color: skill.invalid ? 'var(--dsw-alias-state-error-primary)' : undefined } },
                skill.invalid ? t('invalid') : `${skill.scope} · ${skill.root}`),
              h('span', { style: BADGE }, invocationLabel(skill, t)),
              h('span', { style: BADGE }, skill.format),
              duplicateNames.has(skill.name)
                ? h('span', { style: { ...BADGE, color: 'var(--dsw-alias-state-warn-primary)' } }, t('duplicate'))
                : null,
            ),
            h('p', { style: { margin: 0, fontSize: 13, lineHeight: '19px', color: skill.invalid ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere' } },
              skill.invalid
                ? interpolate(t('invalidDetail'), { error: skill.error })
                : skill.description || t('descriptionEmpty')),
            h('div', { title: skill.path, style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', overflowWrap: 'anywhere' } },
              skill.path),
          ),
          h('button', {
            type: 'button',
            style: { ...(skill.invalid ? DANGER : SECONDARY), flex: '0 0 auto' },
            disabled: isBusy,
            onClick: () => void (skill.invalid ? deleteRow(skill) : beginEdit(skill)),
          }, skill.invalid
            ? (rowDelete === key ? t('deleteConfirm') : t('delete'))
            : (busy === 'read' ? t('loading') : t('edit'))),
        )
      }

      function skillCard(skill) {
        const key = `${skill.root}:${skill.path}`
        const invalid = skill.invalid === true
        const action = invalid
          ? (rowDelete === key ? t('deleteConfirm') : t('delete'))
          : (busy === 'read' ? t('loading') : t('edit'))
        function activate() {
          if (isBusy) return
          if (invalid) void deleteRow(skill)
          else void beginEdit(skill)
        }
        return h('div', {
          key,
          className: 'dsm-card',
          'data-invalid': invalid ? 'true' : undefined,
          role: 'button',
          tabIndex: isBusy ? -1 : 0,
          'aria-label': `${skill.name} · ${action}`,
          title: skill.path,
          onClick: activate,
          onKeyDown: event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            activate()
          },
        },
          h('div', { className: 'dsm-cardTop' },
            h('span', { className: 'dsm-cardName' }, skill.name),
            h('span', { className: 'dsm-cardDot', 'data-root': skill.root, 'aria-hidden': true }),
          ),
          h('div', { className: 'dsm-cardBadges' },
            h('span', { style: BADGE }, skill.scope === 'user' ? t('user') : t('project')),
            h('span', { style: BADGE }, skill.format === 'flat' ? t('flatShort') : t('bundleShort')),
            h('span', { style: BADGE }, invocationLabel(skill, t)),
            duplicateNames.has(skill.name)
              ? h('span', { style: { ...BADGE, color: 'var(--dsw-alias-state-warn-primary)' } }, t('duplicate'))
              : null,
          ),
          h('p', { className: 'dsm-cardDesc', 'data-invalid': invalid ? 'true' : undefined },
            invalid
              ? interpolate(t('invalidDetail'), { error: skill.error ?? '' })
              : (skill.description || t('descriptionEmpty')),
          ),
          h('div', { className: 'dsm-cardFoot' },
            h('span', null, typeof skill.bytes === 'number' ? formatBytes(skill.bytes) : t('noBytes')),
            typeof skill.updatedAt === 'string' && skill.updatedAt !== ''
              ? h('span', { title: skill.updatedAt }, interpolate(t('updatedOn'), { value: formatDate(skill.updatedAt) }))
              : null,
            h('span', { className: 'dsm-cardAction' }, action),
          ),
        )
      }

      function cardsView() {
        const groups = chartRoots
          .map(group => ({ group, items: visibleSkills.filter(skill => skill.root === group.id) }))
          .filter(entry => entry.items.length > 0)
        return h('div', { className: 'dsm-groups' },
          groups.map(entry => h('section', { key: entry.group.id, className: 'dsm-group' },
            h('div', { className: 'dsm-groupHead' },
              h('span', { className: 'dsm-groupName' }, entry.group.label),
              h('span', { style: BADGE }, interpolate(t('rootCount'), { count: entry.items.length })),
              entry.group.path
                ? h('span', { className: 'dsm-groupPath', title: entry.group.path }, entry.group.path)
                : null,
            ),
            h('div', { className: 'dsm-grid' }, entry.items.map(skillCard)),
          )),
        )
      }

      return h('section', { style: { display: 'grid', gap: 16, minWidth: 0 } },
        h('style', null, CSS),
        h('div', { style: { minWidth: 0 } },
          h('h2', { style: { margin: 0, fontSize: 18, lineHeight: '26px', color: 'var(--dsw-alias-label-primary)' } }, t('title')),
          h('p', { style: { ...HINT, marginTop: 4, fontSize: 13 } }, t('subtitle')),
        ),

        h('div', { style: CARD },
          h('label', { style: { display: 'block' } },
            h('span', { style: LABEL }, t('workspace')),
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'stretch' } },
              h('input', {
                type: 'text',
                value: cwd,
                placeholder: t('workspacePlaceholder'),
                spellCheck: false,
                style: { ...FIELD, flex: '1 1 auto' },
                onChange: event => setCwd(event.target.value),
                onKeyDown: event => { if (event.key === 'Enter') void load() },
              }),
              h('button', {
                type: 'button',
                style: { ...SECONDARY, flex: '0 0 auto' },
                disabled: loading,
                onClick: () => void load(),
              }, loading ? t('loading') : t('refresh')),
            ),
            h('span', { style: HINT }, t('workspaceHint')),
          ),
          status === null ? null : h('div', { style: { marginTop: 12, display: 'grid', gap: 6 } },
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
              h('span', { style: { ...BADGE, color: 'var(--dsw-alias-label-primary)' } }, `${t('roots')}: ${status.workspace?.projectRoot ?? ''}`),
              availableRoots.map(root => h('span', {
                key: root.id,
                style: BADGE,
                title: `${root.path} (${root.exists ? t('exists') : t('missing')})`,
              }, `${root.id} · ${root.exists ? t('exists') : t('missing')}`)),
            ),
          ),
        ),

        status === null || skills.length === 0 ? null : overviewCard(),

        h('div', { style: { ...CARD, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' } },
          h('label', { style: { display: 'block', flex: '1 1 200px', minWidth: 170 } },
            h('span', { style: LABEL }, t('search')),
            h('input', {
              type: 'search',
              value: query,
              placeholder: t('searchPlaceholder'),
              style: FIELD,
              onChange: event => setQuery(event.target.value),
            }),
          ),
          h('label', { style: { display: 'block', flex: '0 0 140px' } },
            h('span', { style: LABEL }, t('scopeFilter')),
            h('select', {
              value: scopeFilter,
              style: FIELD,
              onChange: event => setScopeFilter(event.target.value),
            },
              h('option', { value: 'all' }, `${t('allScopes')} (${skills.length})`),
              h('option', { value: 'project' }, `${t('project')} (${summary.project})`),
              h('option', { value: 'user' }, `${t('user')} (${summary.user})`),
            ),
          ),
          h('label', { style: { display: 'block', flex: '0 0 150px' } },
            h('span', { style: LABEL }, t('sortLabel')),
            h('select', {
              value: sort,
              style: FIELD,
              onChange: event => setSort(event.target.value),
            },
              h('option', { value: 'name' }, t('sortName')),
              h('option', { value: 'updated' }, t('sortUpdated')),
              h('option', { value: 'size' }, t('sortSize')),
            ),
          ),
          h('div', { style: { display: 'grid', gap: 6, flex: '0 0 auto' } },
            h('span', { style: { ...LABEL, marginBottom: 0 } }, t('viewLabel')),
            h('div', { className: 'dsm-toggle' },
              h('button', {
                type: 'button',
                className: 'dsm-toggleBtn',
                'data-active': view === 'cards' ? 'true' : 'false',
                'aria-pressed': view === 'cards',
                onClick: () => setView('cards'),
              }, t('viewCards')),
              h('button', {
                type: 'button',
                className: 'dsm-toggleBtn',
                'data-active': view === 'list' ? 'true' : 'false',
                'aria-pressed': view === 'list',
                onClick: () => setView('list'),
              }, t('viewList')),
            ),
          ),
          h('button', {
            type: 'button',
            style: { ...ACTION, flex: '0 0 auto' },
            disabled: isBusy,
            onClick: beginCreate,
          }, t('newSkill')),
        ),

        notice === null ? null : h('div', { role: 'status', style: NOTICE(notice.kind === 'error') }, notice.text),

        status !== null && status.complete === false ? h('div', { role: 'status', style: NOTICE(true) },
          t('incomplete'),
          Array.isArray(status.diagnostics) && status.diagnostics.length > 0
            ? ` ${status.diagnostics.join('; ')}`
            : '',
        ) : null,

        draft === null ? null : h('div', { style: CARD },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' } },
            h('h3', { style: { margin: 0, fontSize: 15, lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' } },
              isCreate ? t('newSkill') : `${t('edit')} · ${draft.name}`),
            h('button', {
              type: 'button',
              style: SECONDARY,
              disabled: isBusy,
              onClick: () => { setDraft(null); setDeleteArmed(false) },
            }, t('cancel')),
          ),
          h('div', { style: { marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 } },
            fieldBlock(t('name'), h('input', {
              type: 'text',
              value: draft.name,
              disabled: !isCreate || isBusy,
              spellCheck: false,
              style: { ...FIELD, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
              onChange: event => updateDraft('name', event.target.value),
            }), t('nameHint')),
            fieldBlock(t('scopeLabel'), h('select', {
              value: draft.scope,
              disabled: !isCreate || isBusy,
              style: FIELD,
              onChange: event => changeScope(event.target.value),
            },
              h('option', { value: 'project' }, t('project')),
              h('option', { value: 'user' }, t('user')),
            ), null),
            fieldBlock(t('root'), h('select', {
              value: draft.root,
              disabled: !isCreate || isBusy,
              style: FIELD,
              onChange: event => updateDraft('root', event.target.value),
            }, scopeRoots.map(root => h('option', { key: root.id, value: root.id }, `${root.label} — ${root.path}`))), draft.path || null),
            fieldBlock(t('format'), h('select', {
              value: draft.format,
              disabled: !isCreate || isBusy,
              style: FIELD,
              onChange: event => updateDraft('format', event.target.value),
            },
              h('option', { value: 'bundle' }, t('bundle')),
              h('option', { value: 'flat' }, t('flat')),
            ), null),
          ),
          h('div', { style: { marginTop: 12, display: 'grid', gap: 12 } },
            fieldBlock(t('description'), h('input', {
              type: 'text',
              value: draft.description,
              disabled: isBusy,
              style: FIELD,
              onChange: event => updateDraft('description', event.target.value),
            }), t('descriptionHint')),
            fieldBlock(t('whenToUse'), h('input', {
              type: 'text',
              value: draft.whenToUse,
              disabled: isBusy,
              style: FIELD,
              onChange: event => updateDraft('whenToUse', event.target.value),
            }), t('whenToUseHint')),
            fieldBlock(t('body'), h('textarea', {
              value: draft.body,
              disabled: isBusy,
              spellCheck: false,
              style: TEXTAREA,
              onChange: event => updateDraft('body', event.target.value),
            }), t('bodyHint')),
          ),
          h('div', { style: { marginTop: 14, padding: 12, borderRadius: 8, border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-base)' } },
            h('div', { style: { ...LABEL, marginBottom: 8 } }, t('invocation')),
            h('div', { style: { display: 'grid', gap: 8 } },
              h('label', { style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--dsw-alias-label-primary)' } },
                h('input', {
                  type: 'checkbox',
                  checked: draft.modelInvocable,
                  disabled: isBusy,
                  onChange: event => updateDraft('modelInvocable', event.target.checked),
                }),
                t('modelInvocable'),
              ),
              h('label', { style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--dsw-alias-label-primary)' } },
                h('input', {
                  type: 'checkbox',
                  checked: draft.userInvocable,
                  disabled: isBusy,
                  onChange: event => updateDraft('userInvocable', event.target.checked),
                }),
                t('userInvocable'),
              ),
            ),
          ),
          deleteArmed ? h('div', { role: 'status', style: NOTICE(true) }, `${t('deleteWarning')} ${t('confirmHint')}`) : null,
          h('div', { style: { marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' } },
            !isCreate ? h('button', {
              type: 'button',
              style: { ...DANGER, marginRight: 'auto' },
              disabled: isBusy,
              onClick: () => void removeDraft(),
            }, busy === 'delete' ? t('deleting') : deleteArmed ? t('deleteConfirm') : t('delete')) : null,
            h('button', {
              type: 'button',
              style: ACTION,
              disabled: isBusy,
              onClick: () => void saveDraft(),
            }, busy === 'save' ? t('saving') : isCreate ? t('create') : t('save')),
          ),
        ),

        h('div', { style: CARD },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            h('h3', { style: { margin: 0, fontSize: 15, lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' } },
              interpolate(t('itemCount'), { count: visibleSkills.length })),
            loading ? h('span', { style: HINT }, t('loading')) : null,
          ),
          status === null ? null : visibleSkills.length === 0
            ? h('p', { style: { ...HINT, marginTop: 12 } }, skills.length === 0 ? t('noSkills') : t('noMatches'))
            : view === 'cards'
              ? cardsView()
              : h('div', { style: { marginTop: 10 } }, visibleSkills.map(skillRow)),
        ),
      )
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
        }, 'skill-manager: dictionaries')
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'skill-manager',
          order: 45,
          label: () => translate('nav'),
          locale: NS,
        }, SkillManagerSection))
      },
    }
  },
})