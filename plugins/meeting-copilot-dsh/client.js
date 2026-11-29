/**
 * 会议副驾 DSH 插件的浏览器半侧：左侧栏底部的开关与设置弹窗。
 *
 * 开关和设置都不经过模型：只调用宿主插件的 `/meeting-copilot/*` 路由，
 * 宿主再按本机令牌转给会议副驾。Key 只在设置弹窗里输入，保存后不回显。
 */

window.__ModuleLoader__.load({
  id: 'meeting-copilot-dsh',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const TOGGLE_URL = '/meeting-copilot/tools'
    const SETTINGS_URL = '/meeting-copilot/settings'
    const TOGGLE_HEADER = 'x-meeting-copilot'

    /** 主进程只接受带自定义头的同源请求；跨源请求会在预检处失败。 */
    async function request(url, method, body) {
      const response = await fetch(url, {
        method,
        cache: 'no-store',
        headers: {
          [TOGGLE_HEADER]: '1',
          ...body === undefined ? {} : { 'content-type': 'application/json' },
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      let parsed = {}
      if (text.length > 0) {
        try {
          parsed = JSON.parse(text)
        } catch {
          throw new Error(`会议副驾返回了无法解析的响应（HTTP ${response.status}）。`)
        }
      }
      if (!response.ok) {
        const message = typeof parsed.error === 'string' && parsed.error.length > 0
          ? parsed.error
          : typeof parsed.message === 'string' && parsed.message.length > 0
            ? parsed.message
            : response.status === 404
              // 宿主那半侧的路由比界面晚加载时就是这个现象：界面有齿轮，保存却 404。
              ? '会议副驾的设置接口没有挂上（HTTP 404）。插件更新后需要完全退出 DSH 再打开，只关窗口不算。'
              : `会议副驾拒绝了这次请求（HTTP ${response.status}）。`
        throw new Error(message)
      }
      return parsed
    }

    const styles = `
.mc-dsh-row{display:flex;align-items:center;gap:4px;box-sizing:border-box;width:100%}
.mc-dsh-row[data-wide="false"]{justify-content:center;width:56px;gap:0}
.mc-dsh-row .mc-dsh-toggle{flex:1;width:auto;min-width:0}
.mc-dsh-row[data-wide="false"] .mc-dsh-toggle{flex:none;width:36px}
.mc-dsh-toggle{display:flex;align-items:center;gap:8px;box-sizing:border-box;height:32px;margin:0;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:13px;line-height:1;cursor:pointer;text-align:left}
.mc-dsh-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#101828)}
.mc-dsh-toggle:focus-visible{outline:2px solid var(--dsw-focus-ring-color,#4d6bfe);outline-offset:1px}
.mc-dsh-toggle[data-wide="false"]{justify-content:center;width:36px;height:36px;padding:0}
.mc-dsh-toggle[data-state="error"]{color:var(--dsw-alias-state-error-primary,#d92d20)}
.mc-dsh-track{position:relative;flex:none;width:28px;height:16px;border-radius:999px;background:var(--dsw-alias-border-l3,#c9ccd4);transition:background .15s ease}
.mc-dsh-toggle[aria-checked="true"] .mc-dsh-track{background:var(--dsw-alias-brand-primary,#4d6bfe)}
.mc-dsh-toggle[data-state="loading"] .mc-dsh-track{opacity:.55}
.mc-dsh-knob{position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s ease}
.mc-dsh-toggle[aria-checked="true"] .mc-dsh-knob{transform:translateX(12px)}
.mc-dsh-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mc-dsh-gear{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);cursor:pointer}
.mc-dsh-gear:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#101828)}
.mc-dsh-gear:focus-visible{outline:2px solid var(--dsw-focus-ring-color,#4d6bfe);outline-offset:1px}
.mc-dsh-row[data-wide="false"] .mc-dsh-gear{width:20px;height:20px}
.mc-dsh-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;background:rgba(16,24,40,.45)}
.mc-dsh-panel{box-sizing:border-box;width:min(460px,100%);max-height:min(82vh,720px);overflow:auto;padding:18px 20px;border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#101828);box-shadow:0 18px 48px rgba(16,24,40,.24);font-size:13px;line-height:1.45}
.mc-dsh-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
.mc-dsh-title{margin:0;font-size:15px;font-weight:600}
.mc-dsh-close{width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:18px;line-height:1;cursor:pointer}
.mc-dsh-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.mc-dsh-section{border-top:1px solid var(--dsw-alias-border-l2,#e4e7ec);margin-top:14px;padding-top:14px}
.mc-dsh-section:first-of-type{border-top:0;margin-top:0;padding-top:0}
.mc-dsh-section-title{margin:0 0 8px;font-size:13px;font-weight:600}
.mc-dsh-field{display:flex;flex-direction:column;gap:4px;margin:9px 0}
.mc-dsh-field>span{font-size:12px;color:var(--dsw-alias-label-secondary,#667085)}
.mc-dsh-input,.mc-dsh-select{box-sizing:border-box;width:100%;height:32px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2,#d0d5dd);border-radius:8px;background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;font:inherit;font-size:13px}
.mc-dsh-input:focus,.mc-dsh-select:focus{outline:2px solid var(--dsw-focus-ring-color,#4d6bfe);outline-offset:1px}
.mc-dsh-check{display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13px}
.mc-dsh-hint{margin:2px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary,#667085)}
.mc-dsh-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}
.mc-dsh-button{height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2,#d0d5dd);border-radius:8px;background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;font:inherit;font-size:13px;cursor:pointer}
.mc-dsh-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.mc-dsh-button:disabled{opacity:.55;cursor:default}
.mc-dsh-button-primary{border-color:var(--dsw-alias-brand-primary,#4d6bfe);background:var(--dsw-alias-brand-primary,#4d6bfe);color:#fff}
.mc-dsh-button-primary:hover{filter:brightness(.95)}
.mc-dsh-button-danger{color:var(--dsw-alias-state-error-primary,#d92d20)}
.mc-dsh-error{margin:10px 0 0;color:var(--dsw-alias-state-error-primary,#d92d20);font-size:12px}
.mc-dsh-notice{margin:10px 0 0;color:var(--dsw-alias-state-success-primary,#067647);font-size:12px}
`

    function GearIcon() {
      return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
      },
        h('circle', { cx: 8, cy: 8, r: 2.2 }),
        h('path', { d: 'M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1' }),
      )
    }

    /** 设置弹窗：LLM 与检索共用桌面应用已保存的配置；Key 只写不读。 */
    function SettingsDialog(props) {
      const [loading, setLoading] = React.useState(true)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [llm, setLlm] = React.useState(null)
      const [search, setSearch] = React.useState(null)
      const [key, setKey] = React.useState('')
      const [modelIndex, setModelIndex] = React.useState(0)
      const [endpointIndex, setEndpointIndex] = React.useState(0)
      const [provider, setProvider] = React.useState('bocha')
      const [bochaKey, setBochaKey] = React.useState('')
      const [tavilyKey, setTavilyKey] = React.useState('')
      const [auto, setAuto] = React.useState(false)
      const [hourlyLimit, setHourlyLimit] = React.useState(0)

      const load = React.useCallback(async () => {
        setLoading(true)
        setError('')
        try {
          const value = await request(SETTINGS_URL, 'GET')
          setLlm(value.llm ?? null)
          setSearch(value.search ?? null)
          setModelIndex(Number(value.llm?.modelIndex) || 0)
          setEndpointIndex(Number(value.llm?.endpointIndex) || 0)
          setProvider(value.search?.provider === 'tavily' ? 'tavily' : 'bocha')
          setAuto(Boolean(value.search?.auto))
          setHourlyLimit(Number(value.search?.hourlyLimit) || 0)
        } catch (loadError) {
          setError(loadError.message)
        } finally {
          setLoading(false)
        }
      }, [])

      React.useEffect(() => {
        load()
      }, [load])

      const saveLlm = async () => {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const receipt = await request(SETTINGS_URL, 'POST', {
            target: 'llm',
            input: {
              key,
              modelIndex,
              endpointIndex,
              timeoutMs: llm?.timeoutMs ?? null,
            },
          })
          setKey('')
          setNotice(receipt.fallback
            ? '已保存，但 Key 只放在内存中（凭据库不可用）。'
            : '已保存模型设置。')
          await load()
        } catch (saveError) {
          setError(saveError.message)
        } finally {
          setBusy(false)
        }
      }

      const clearLlm = async () => {
        if (!window.confirm('确定清除已存的模型 Key？')) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
          await request(SETTINGS_URL, 'POST', { target: 'llm-clear' })
          setKey('')
          setNotice('已清除模型 Key。')
          await load()
        } catch (clearError) {
          setError(clearError.message)
        } finally {
          setBusy(false)
        }
      }

      const saveSearch = async () => {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const config = await request(SETTINGS_URL, 'POST', {
            target: 'search',
            input: {
              provider,
              key: '',
              auto,
              hourlyLimit: Number.isFinite(Number(hourlyLimit)) ? Math.max(0, Math.trunc(Number(hourlyLimit))) : 0,
              keyBocha: bochaKey,
              keyTavily: tavilyKey,
            },
          })
          setSearch(config)
          setBochaKey('')
          setTavilyKey('')
          setNotice('已保存检索设置。')
        } catch (saveError) {
          setError(saveError.message)
        } finally {
          setBusy(false)
        }
      }

      const clearSearch = async () => {
        if (!window.confirm('确定清除当前检索服务的 Key？')) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const config = await request(SETTINGS_URL, 'POST', { target: 'search-clear' })
          setSearch(config)
          setNotice('已清除当前检索服务 Key。')
        } catch (clearError) {
          setError(clearError.message)
        } finally {
          setBusy(false)
        }
      }

      const models = Array.isArray(llm?.models) && llm.models.length > 0
        ? llm.models
        : [llm?.snapshot?.modelChoice?.preset?.displayName || llm?.snapshot?.modelChoice?.custom?.name || '当前模型']
      const endpoints = Array.isArray(llm?.endpoints) && llm.endpoints.length > 0
        ? llm.endpoints
        : [llm?.snapshot?.endpointChoice?.option?.displayName || '默认服务']
      const hasLlmKey = Boolean(llm?.snapshot?.hasKey)
      const hasBochaKey = Boolean(search?.hasKeyBocha)
      const hasTavilyKey = Boolean(search?.hasKeyTavily)

      return h('div', {
        className: 'mc-dsh-overlay',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '会议副驾设置',
        onClick: event => {
          if (event.target === event.currentTarget) props.onClose()
        },
      },
        h('div', { className: 'mc-dsh-panel', onClick: event => event.stopPropagation() },
          h('div', { className: 'mc-dsh-head' },
            h('h3', { className: 'mc-dsh-title' }, '会议副驾设置'),
            h('button', {
              type: 'button',
              className: 'mc-dsh-close',
              title: '关闭',
              'aria-label': '关闭',
              onClick: props.onClose,
            }, '×'),
          ),
          loading ? h('p', { className: 'mc-dsh-hint' }, '读取设置中…') : null,
          !loading ? h('div', null,
            h('div', { className: 'mc-dsh-section' },
              h('h4', { className: 'mc-dsh-section-title' }, '模型'),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, '模型'),
                h('select', {
                  className: 'mc-dsh-select',
                  value: String(modelIndex),
                  disabled: busy,
                  onChange: event => setModelIndex(Number(event.target.value)),
                }, models.map((name, index) => h('option', { key: index, value: String(index) }, name))),
              ),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, '服务地址'),
                h('select', {
                  className: 'mc-dsh-select',
                  value: String(endpointIndex),
                  disabled: busy,
                  onChange: event => setEndpointIndex(Number(event.target.value)),
                }, endpoints.map((name, index) => h('option', { key: index, value: String(index) }, name))),
              ),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, 'API Key'),
                h('input', {
                  className: 'mc-dsh-input',
                  type: 'password',
                  autoComplete: 'off',
                  value: key,
                  disabled: busy,
                  placeholder: hasLlmKey ? '已存 Key；留空不修改' : '输入模型 API Key',
                  onChange: event => setKey(event.target.value),
                }),
                hasLlmKey
                  ? h('p', { className: 'mc-dsh-hint' }, '已存 Key；输入新 Key 可替换，留空不修改。')
                  : null,
              ),
              h('div', { className: 'mc-dsh-actions' },
                h('button', {
                  type: 'button',
                  className: 'mc-dsh-button mc-dsh-button-danger',
                  disabled: busy || !hasLlmKey,
                  onClick: clearLlm,
                }, '清除 Key'),
                h('button', {
                  type: 'button',
                  className: 'mc-dsh-button mc-dsh-button-primary',
                  disabled: busy,
                  onClick: saveLlm,
                }, '保存模型'),
              ),
            ),
            h('div', { className: 'mc-dsh-section' },
              h('h4', { className: 'mc-dsh-section-title' }, '联网检索'),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, '检索服务'),
                h('select', {
                  className: 'mc-dsh-select',
                  value: provider,
                  disabled: busy,
                  onChange: event => setProvider(event.target.value),
                },
                  h('option', { value: 'bocha' }, '博查（Bocha）'),
                  h('option', { value: 'tavily' }, 'Tavily'),
                ),
              ),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, '博查 Key'),
                h('input', {
                  className: 'mc-dsh-input',
                  type: 'password',
                  autoComplete: 'off',
                  value: bochaKey,
                  disabled: busy,
                  placeholder: hasBochaKey ? '已存；留空不修改' : '未配置',
                  onChange: event => setBochaKey(event.target.value),
                }),
              ),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, 'Tavily Key'),
                h('input', {
                  className: 'mc-dsh-input',
                  type: 'password',
                  autoComplete: 'off',
                  value: tavilyKey,
                  disabled: busy,
                  placeholder: hasTavilyKey ? '已存；留空不修改' : '未配置',
                  onChange: event => setTavilyKey(event.target.value),
                }),
              ),
              h('label', { className: 'mc-dsh-check' },
                h('input', {
                  type: 'checkbox',
                  checked: auto,
                  disabled: busy,
                  onChange: event => setAuto(event.target.checked),
                }),
                '本机出卡时自动补来源',
              ),
              h('label', { className: 'mc-dsh-field' },
                h('span', null, '每小时检索上限（0 表示不限额）'),
                h('input', {
                  className: 'mc-dsh-input',
                  type: 'number',
                  min: 0,
                  max: 200,
                  value: hourlyLimit,
                  disabled: busy,
                  onChange: event => setHourlyLimit(Number(event.target.value)),
                }),
              ),
              h('div', { className: 'mc-dsh-actions' },
                h('button', {
                  type: 'button',
                  className: 'mc-dsh-button mc-dsh-button-danger',
                  disabled: busy || !(provider === 'bocha' ? hasBochaKey : hasTavilyKey),
                  onClick: clearSearch,
                }, '清除当前服务 Key'),
                h('button', {
                  type: 'button',
                  className: 'mc-dsh-button mc-dsh-button-primary',
                  disabled: busy,
                  onClick: saveSearch,
                }, '保存检索'),
              ),
            ),
          ) : null,
          error ? h('p', { className: 'mc-dsh-error' }, error) : null,
          notice ? h('p', { className: 'mc-dsh-notice' }, notice) : null,
        ),
      )
    }

    /** 左侧栏底部、Settings 上方的开关行与设置入口。 */
    function MeetingCopilotToggle(props) {
      const wide = props.wide !== false
      const [enabled, setEnabled] = React.useState(true)
      const [state, setState] = React.useState('loading')
      const [busy, setBusy] = React.useState(false)
      const [settingsOpen, setSettingsOpen] = React.useState(false)
      const alive = React.useRef(true)

      const load = React.useCallback(() => {
        request(TOGGLE_URL, 'GET').then(value => {
          if (!alive.current) return
          setEnabled(value.enabled !== false)
          setState('ready')
        }).catch(() => {
          if (alive.current) setState('error')
        })
      }, [])

      React.useEffect(() => {
        alive.current = true
        load()
        const onFocus = () => { load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])

      const toggle = React.useCallback(async () => {
        if (busy) return
        if (state === 'error') {
          setState('loading')
          load()
          return
        }
        setBusy(true)
        try {
          const value = await request(TOGGLE_URL, 'POST', { enabled: !enabled })
          if (!alive.current) return
          setEnabled(value.enabled !== false)
          setState('ready')
        } catch {
          if (alive.current) setState('error')
        } finally {
          if (alive.current) setBusy(false)
        }
      }, [busy, enabled, load, state])

      const title = state === 'error'
        ? '会议副驾工具：连不上 DSH 宿主，点击重试'
        : state === 'loading'
          ? '会议副驾工具：读取中'
          : enabled
            ? '会议副驾工具：已开启，点击关闭'
            : '会议副驾工具：已关闭，点击开启'

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, styles),
        h('div', { key: 'row', className: 'mc-dsh-row', 'data-wide': wide ? 'true' : 'false' },
          h('button', {
            key: 'switch',
            type: 'button',
            role: 'switch',
            'aria-checked': enabled ? 'true' : 'false',
            'aria-label': '会议副驾工具',
            'data-wide': wide ? 'true' : 'false',
            'data-state': state,
            title,
            disabled: busy,
            className: 'mc-dsh-toggle',
            onClick: toggle,
          },
            h('span', { key: 'track', className: 'mc-dsh-track' },
              h('span', { key: 'knob', className: 'mc-dsh-knob' })),
            wide ? h('span', { key: 'label', className: 'mc-dsh-label' }, '会议副驾') : null,
          ),
          h('button', {
            key: 'settings',
            type: 'button',
            className: 'mc-dsh-gear',
            title: '会议副驾设置',
            'aria-label': '会议副驾设置',
            onClick: () => setSettingsOpen(true),
          }, h(GearIcon)),
        ),
        settingsOpen ? h(SettingsDialog, {
          key: 'dialog',
          onClose: () => setSettingsOpen(false),
        }) : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'meeting-copilot-toggle',
          order: 10,
        }, MeetingCopilotToggle))
      },
    }
  },
})