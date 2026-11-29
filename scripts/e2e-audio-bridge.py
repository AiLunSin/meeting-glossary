#!/usr/bin/env python3
"""本地端到端验证：播放一段音频 -> 会议副驾回环采集 -> 插件桥转写 -> 往前翻页。

前提：会议副驾已在运行（`%APPDATA%\\com.meetingcopilot.desktop\\plugin-bridge.json` 存在）。
用法：
    python scripts/e2e-audio-bridge.py <wav 路径> [循环秒数]

为什么单独留这个脚本：转写这条链路横跨 WASAPI 回环、vosk 子进程、插件桥三层，
单元测试覆盖不到。它只证明链路通，不评价识别质量——识别质量取决于音频本身和模型大小。
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

try:
    import winsound
except ImportError:  # 非 Windows
    print('这个验证依赖 winsound 播放音频，只能在 Windows 上跑')
    sys.exit(2)

DESCRIPTOR = os.path.join(os.environ.get('APPDATA', ''), 'com.meetingcopilot.desktop', 'plugin-bridge.json')


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    wav = argv[1]
    seconds = float(argv[2]) if len(argv) > 2 else 25.0

    if not os.path.exists(DESCRIPTOR):
        print('FAIL: 没有描述符，应用没在运行，或插件桥没起来')
        return 1
    info = json.load(open(DESCRIPTOR, encoding='utf-8'))
    base = 'http://127.0.0.1:%d' % info['port']
    token = info['token']

    def call(method, path):
        request = urllib.request.Request(base + path, method=method,
                                         headers={'Authorization': 'Bearer ' + token})
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read().decode('utf-8') or '{}')
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode('utf-8', 'ignore')
        except Exception as exc:  # 端口没起来、进程已退
            return 'ERR', str(exc)

    print('descriptor:', info.get('appVersion'), 'port', info['port'])
    print('asr/start ->', call('POST', '/v1/asr/start'))

    winsound.PlaySound(wav, winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_LOOP)
    print('playing', wav, 'for', seconds, 's (loop)')
    deadline = time.time() + seconds
    last = -1
    while time.time() < deadline:
        time.sleep(5)
        _, body = call('GET', '/v1/transcript?limit=1')
        total = body.get('total') if isinstance(body, dict) else '?'
        if total != last:
            print('  total=%s' % total)
            last = total
    winsound.PlaySound(None, winsound.SND_PURGE)
    print('asr/stop ->', call('POST', '/v1/asr/stop'))

    status, body = call('GET', '/v1/transcript?limit=50')
    print('\n--- 转写 ---')
    print('http %s total=%s from=%s to=%s hasMore=%s'
          % (status, body.get('total'), body.get('from'), body.get('to'), body.get('hasMore')))
    for line in body.get('lines', []):
        print('  [%s] %s' % (line['index'], line['text']))

    if 'hasMore' not in body:
        print('\n分页跳过：这个桌面版本还没有 before 参数（需要 v0.1.5 及以上）')
        return 0

    print('\n--- 分页（每次 1 句翻到底）---')
    seen = []
    before = None
    for _ in range(30):
        path = '/v1/transcript?limit=1' + ('&before=%d' % before if before else '')
        _, page = call('GET', path)
        seen.extend(line['index'] for line in page.get('lines', []))
        print('  %-32s from=%s to=%s hasMore=%s'
              % (path, page.get('from'), page.get('to'), page.get('hasMore')))
        if not page.get('hasMore'):
            break
        before = page.get('from')
    ok = seen == sorted(set(seen), reverse=True)
    print('  翻到:', seen)
    print('  覆盖无重无漏:', ok)
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv))
