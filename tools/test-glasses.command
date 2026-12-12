#!/bin/zsh
set -eu
cd "${0:A:h}/../voice"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v adb >/dev/null; then
  adb_candidates=(/Applications/Unity/Hub/Editor/*/PlaybackEngines/AndroidPlayer/SDK/platform-tools/adb(N) "$HOME/Library/Android/sdk/platform-tools/adb")
  for candidate in "${adb_candidates[@]}"; do
    if [[ -x "$candidate" ]]; then
      export PATH="${candidate:h}:$PATH"
      break
    fi
  done
fi
if ! command -v adb >/dev/null; then
  print "请先安装 Android platform-tools 或将 adb 加入 PATH。"
  exit 1
fi

serial=${ANDROID_SERIAL:-}
if [[ -z "$serial" ]]; then
  devices=("${(@f)$(adb devices | awk '$2=="device" {print $1}')}")
  if [[ ${#devices} != 1 || -z "${devices[1]:-}" ]]; then
    print "请用 USB 连接一副 Rokid 眼镜，开启调试并在眼镜上允许连接。"
    print "连接多台设备时，可通过 ANDROID_SERIAL 指定眼镜。"
    exit 1
  fi
  serial=$devices[1]
fi
cli=node_modules/@yodaos-pkg/aix-cli/dist/cli.js
node "$cli" device --serial "$serial"
settings=examples/server
if [[ ! -f "$settings/.env.shengwang" && -f ../../agora-voice-demo/examples/server/.env.shengwang ]]; then
  settings=../../agora-voice-demo/examples/server
fi
ready() {
  node -e "fetch('http://127.0.0.1:8800/healthz', {signal:AbortSignal.timeout(1200)}).then(r=>r.json()).then(h=>process.exit(h.ready && h.modelProvider==='next-router' ? 0 : 1)).catch(()=>process.exit(1))"
}
if ! ready; then
  node --env-file="$settings/.env.shengwang" --env-file-if-exists="$settings/.env.next-router" scripts/start-night-line.js --sniper &
  server_pid=$!
  trap 'kill -TERM "$server_pid" 2>/dev/null || true' EXIT
  for attempt in {1..30}; do
    if ready; then break; fi
    kill -0 "$server_pid" 2>/dev/null || exit 1
    sleep 0.3
  done
  ready || { print "任务服务未就绪。"; exit 1; }
fi
package=../dist/sniper-missions-local.aix
GLASSES_BACKEND_URL=http://127.0.0.1:8800 node --env-file="$settings/.env.shengwang" scripts/pack.js "$package"
adb -s "$serial" reverse tcp:8800 tcp:8800
node "$cli" install "$package" --serial "$serial"
node "$cli" launch-page "$package" pages/mission/index --serial "$serial"
print "两盏灯已打开。保持 USB 连接，轻拍镜腿接听。"
if [[ -n "${server_pid:-}" ]]; then
  print "本窗口正在运行任务服务，结束测试时按 Ctrl+C。"
  wait "$server_pid"
fi
