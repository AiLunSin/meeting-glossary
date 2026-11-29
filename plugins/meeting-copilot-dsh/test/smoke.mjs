import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meeting-copilot-dsh-'))
const descriptorFile = path.join(root, 'plugin-bridge.json')
process.env.MEETING_COPILOT_BRIDGE_FILE = descriptorFile
process.env.DSH_HOME = path.join(root, 'dsh-home')

const seen = []
const server = http.createServer((request, response) => {
  const chunks = []
  request.on('data', chunk => chunks.push(chunk))
  request.on('end', () => {
    const body = chunks.length === 0 ? null : JSON.parse(Buffer.concat(chunks).toString('utf8'))
    seen.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization,
      body,
    })
    response.setHeader('content-type', 'application/json; charset=utf-8')
    const send = value => response.end(JSON.stringify(value))
    if (request.url.startsWith('/v1/explain')) {
      return send({ text: body.text, explanation: '本机解释', source: 'local' })
    }
    if (request.url.startsWith('/v1/cards/detail')) {
      return send({
        cardId: body.cardId,
        title: '标题',
        conclusion: { available: { text: '结论' } },
        referenceIds: ['web-0:example.com'],
        citationAlignment: 'passed',
      })
    }
    if (request.url.startsWith('/v1/cards/save')) {
      return send({ added: 0 })
    }
    if (request.url.startsWith('/v1/cards')) {
      return send({
        count: 1,
        cards: [{
          cardId: 'card-1',
          trigger: 'on_demand',
          bodyVisible: true,
          body: {
            title: '标题',
            conclusion: { available: { text: '结论' } },
            confidence: 0.9,
            referenceIds: [],
          },
          clickState: 'enabled',
          badgeCount: 1,
        }],
      })
    }
    if (request.url.startsWith('/v1/transcript')) {
      if (request.url.includes('before=')) {
        return send({ total: 3, from: 0, to: 0, hasMore: false, lines: [{ index: 0, text: '第零句', atMs: 0 }] })
      }
      return send({
        total: 3,
        from: 1,
        to: 2,
        hasMore: true,
        lines: [{ index: 1, text: '第一句', atMs: 1 }, { index: 2, text: '第二句', atMs: 2 }],
      })
    }
    if (request.url.startsWith('/v1/asr/status')) {
      return send({ running: false, displayText: '', lastError: '', autoCards: false })
    }
    if (request.url.startsWith('/v1/asr/')) {
      return send({ running: request.url.endsWith('start') })
    }
    if (request.url.startsWith('/v1/settings/llm/clear')) {
      return send({ cleared: true, hasKey: false, notice: null })
    }
    if (request.url.startsWith('/v1/settings/llm')) {
      return send({ persisted: true, fallback: null, hasKey: true, notice: null })
    }
    if (request.url.startsWith('/v1/settings/search/clear')) {
      return send({
        provider: 'bocha',
        hasKey: false,
        hasKeyBocha: false,
        hasKeyTavily: false,
        auto: false,
        ready: false,
        hourlyLimit: 0,
        usedThisHour: 0,
      })
    }
    if (request.url.startsWith('/v1/settings/search')) {
      return send({
        provider: body.provider,
        hasKey: true,
        hasKeyBocha: true,
        hasKeyTavily: false,
        auto: body.auto,
        ready: true,
        hourlyLimit: body.hourlyLimit,
        usedThisHour: 0,
      })
    }
    if (request.url.startsWith('/v1/settings')) {
      return send({
        llm: {
          snapshot: { hasKey: true, keyDisplay: 'sk-***' },
          modelIndex: 0,
          endpointIndex: 0,
          timeoutMs: 6000,
          models: ['deepseek-flash'],
          endpoints: ['默认服务'],
        },
        search: {
          provider: 'bocha',
          hasKey: true,
          hasKeyBocha: true,
          hasKeyTavily: false,
          auto: true,
          ready: true,
          hourlyLimit: 10,
          usedThisHour: 2,
        },
      })
    }
    if (request.url.startsWith('/v1/search')) {
      return send({
        provider: 'fake',
        hits: [{ title: '结果', site: 'example.com', snippet: '摘要', url: 'https://example.com' }],
      })
    }
    if (request.url.startsWith('/v1/assist')) {
      return send({ source: 'local', points: ['提醒'], replies: ['回应'], note: '' })
    }
    response.statusCode = 404
    send({ code: 'not_found', message: '没有这个接口。', retryable: false })
  })
})

server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
fs.writeFileSync(descriptorFile, JSON.stringify({
  protocol: 1,
  port,
  token: 'smoke-token',
  pid: process.pid,
  appVersion: '0.0.0',
  startedAtMs: Date.now(),
}))

const tools = new Map()
const routes = new Map()
const ctx = {
  tools: {
    register(spec) {
      tools.set(spec.name, spec)
      return () => tools.delete(spec.name)
    },
  },
  effect(factory) {
    const cleanup = factory()
    return typeof cleanup === 'function' ? cleanup : () => {}
  },
  inject(services, callback) {
    if (services.includes('webServer')) {
      callback({
        webServer: {
          register(route) {
            routes.set(route.path, route.handler)
            return () => routes.delete(route.path)
          },
        },
        effect(factory) {
          const cleanup = factory()
          return typeof cleanup === 'function' ? cleanup : () => {}
        },
      })
    }
  },
}

const mod = await import('../index.js')
mod.apply(ctx)

let passed = 0
function check(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`PASS ${name}`)
  } catch (error) {
    process.exitCode = 1
    console.error(`FAIL ${name}: ${error.message}`)
  }
}

function last() {
  return seen.at(-1)
}

function callRoute(handler, { method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof handler !== 'function') {
      reject(new Error('route missing'))
      return
    }
    const request = new EventEmitter()
    request.method = method
    request.headers = { 'x-meeting-copilot': '1', ...headers }
    request.destroy = () => {}
    const response = {
      statusCode: 200,
      headers: {},
      setHeader(name, value) {
        this.headers[name.toLowerCase()] = value
      },
      end(text) {
        resolve({
          status: this.statusCode,
          headers: this.headers,
          body: text === undefined || text === '' ? null : JSON.parse(text),
        })
      },
    }
    handler(request, response)
    if (body !== undefined) {
      const payload = Buffer.from(JSON.stringify(body))
      setImmediate(() => {
        request.emit('data', payload)
        request.emit('end')
      })
    } else if (method === 'POST') {
      setImmediate(() => request.emit('end'))
    }
  })
}

try {
  check('注册六个工具', () => {
    assert.deepEqual([...tools.keys()].sort(), [
      'meeting_assist',
      'meeting_cards',
      'meeting_lookup',
      'meeting_save_card',
      'meeting_transcript',
      'meeting_web_search',
    ])
  })

  const lookup = await tools.get('meeting_lookup').execute({ text: '灰度', context: '上下文' })
  check('查义请求路径与方法', () => {
    const request = last()
    assert.equal(request.method, 'POST')
    assert.equal(request.url, '/v1/explain')
    assert.equal(request.authorization, 'Bearer smoke-token')
    assert.deepEqual(request.body, { text: '灰度', context: '上下文' })
  })
  check('查义输出映射', () => {
    assert.deepEqual(lookup, { text: '灰度', explanation: '本机解释', source: 'local' })
  })

  const list = await tools.get('meeting_cards').execute({ action: 'list', limit: 7 })
  check('卡片列表请求带 limit', () => {
    assert.equal(last().method, 'GET')
    assert.equal(last().url, '/v1/cards?limit=7')
  })
  check('卡片列表映射', () => {
    assert.equal(list.total, 1)
    assert.deepEqual(list.cards[0], {
      id: 'card-1',
      title: '标题',
      conclusion: '结论',
      confidence: 0.9,
      clickable: true,
      badgeCount: 1,
    })
  })

  const detail = await tools.get('meeting_cards').execute({ action: 'detail', cardId: 'card-1' })
  check('卡片详情请求带 cardId', () => {
    assert.equal(last().method, 'POST')
    assert.equal(last().url, '/v1/cards/detail')
    assert.deepEqual(last().body, { cardId: 'card-1' })
  })
  check('卡片详情映射引用', () => {
    assert.deepEqual(detail.card.references, ['web-0:example.com'])
    assert.equal(detail.card.citationAlignment, 'passed')
  })

  await tools.get('meeting_save_card').execute({ word: '灰度', explanation: '解释', sources: ['example.com'] })
  check('存卡请求体', () => {
    assert.equal(last().method, 'POST')
    assert.equal(last().url, '/v1/cards/save')
    assert.deepEqual(last().body, { word: '灰度', explanation: '解释', sources: ['example.com'] })
  })
  check('存卡 0 不误报为已存在', () => {
    const rendered = tools.get('meeting_save_card').output.render({}, { added: 0 })
    assert.equal(rendered[0].text.includes('已经存在'), false)
    assert.ok(rendered[0].text.includes('未通过隐私/引用条件'))
  })

  const read = await tools.get('meeting_transcript').execute({ action: 'read', limit: 3 })
  check('转写读取路径与 atMs', () => {
    assert.equal(last().url, '/v1/transcript?limit=3')
    assert.equal(read.lines[0].atMs, 1)
  })

  check('转写读取透出分页信息', () => {
    assert.equal(read.from, 1)
    assert.equal(read.to, 2)
    assert.equal(read.hasMore, true)
  })

  const older = await tools.get('meeting_transcript').execute({ action: 'read', limit: 200, before: 1 })
  check('往前翻页把 before 带给桥', () => {
    assert.equal(last().url, '/v1/transcript?limit=200&before=1')
    assert.equal(older.from, 0)
    assert.equal(older.hasMore, false)
  })

  check('还有更早的行时渲染提示下一轮 before', () => {
    const rendered = tools.get('meeting_transcript').output.render({}, read)
    assert.ok(rendered[0].text.includes('before=1'))
  })

  const status = await tools.get('meeting_transcript').execute({ action: 'status' })
  check('转写状态映射', () => {
    assert.equal(last().url, '/v1/asr/status')
    assert.equal(status.running, false)
    assert.equal(status.lastError, '')
  })

  await tools.get('meeting_transcript').execute({ action: 'start' })
  check('开始转写走 POST', () => {
    assert.equal(last().method, 'POST')
    assert.equal(last().url, '/v1/asr/start')
  })

  const search = await tools.get('meeting_web_search').execute({ query: '灰度发布' })
  check('检索请求与结果映射', () => {
    assert.deepEqual(last().body, { query: '灰度发布' })
    assert.equal(search.provider, 'fake')
    assert.equal(search.hits[0].site, 'example.com')
  })

  const assist = await tools.get('meeting_assist').execute({ focus: '价格' })
  check('提醒请求与结果映射', () => {
    assert.deepEqual(last().body, { focus: '价格' })
    assert.deepEqual(assist, { source: 'local', points: ['提醒'], replies: ['回应'], note: '' })
  })

  const settingsRoute = routes.get('/meeting-copilot/settings')
  const loaded = await callRoute(settingsRoute, { method: 'GET' })
  check('设置读取返回脱敏配置', () => {
    assert.equal(loaded.status, 200)
    assert.equal(loaded.body.llm.snapshot.hasKey, true)
    assert.equal(loaded.body.search.provider, 'bocha')
  })

  const saved = await callRoute(settingsRoute, {
    method: 'POST',
    body: { target: 'llm', input: { key: 'sk-smoke', modelIndex: 0, endpointIndex: 0 } },
  })
  check('设置保存转发到桥', () => {
    assert.equal(saved.status, 200)
    assert.equal(last().url, '/v1/settings/llm')
    assert.equal(last().body.key, 'sk-smoke')
  })

  const searchSaved = await callRoute(settingsRoute, {
    method: 'POST',
    body: {
      target: 'search',
      input: { provider: 'tavily', key: '', auto: false, hourlyLimit: 5, keyBocha: '', keyTavily: 'tvly-smoke' },
    },
  })
  check('检索设置转发到桥', () => {
    assert.equal(searchSaved.status, 200)
    assert.equal(last().url, '/v1/settings/search')
    assert.equal(last().body.keyTavily, 'tvly-smoke')
  })

  const forbidden = await callRoute(settingsRoute, { method: 'GET', headers: { 'x-meeting-copilot': '0' } })
  check('设置路由无自定义头 403', () => {
    assert.equal(forbidden.status, 403)
  })

  const invalid = await callRoute(settingsRoute, { method: 'POST', body: { target: 'nope' } })
  check('设置路由未知目标 400', () => {
    assert.equal(invalid.status, 400)
    assert.equal(invalid.body.error, 'invalid_target')
  })

  check('开关路由已注册', () => {
    assert.equal(typeof routes.get('/meeting-copilot/tools'), 'function')
  })
} finally {
  server.closeAllConnections()
  server.close()
  fs.rmSync(root, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${process.exitCode === 1 ? 'failed' : '0 failed'}`)