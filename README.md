# 狙击手

深圳黑客松 Rokid AIUI 项目。首页轻拍进入「两盏灯 · 任务来电」，滑动可以选择独立的「雨后站台」。接听后默认静音，轻拍开麦可问「完成后找什么？」。听清后可以说「收到」，也可以滑到「开始游戏」并轻拍。按简报核对记号，完成后查看情报并接下一通电话。两关沿用同一局记录。

`pages/street/index.ink` 是街景入口。`assets/` 包含打包所需的全景图层和人物动作素材，可以直接构建。

## 站台里有什么

在钟楼附近停下约两秒，看站务员手里的纸鹤。等它飞入月光后向右转头，在检票口附近再次停留，送信员也会回应。四名旅客会在空闲时抬头追看。触发只使用视角和停留时间，遇到广播和检票会等待，不会打断交接。

站台上有两处小彩蛋。先观察小猫，它会在水洼前伏低、扑向萤火虫。站台两端的纸鹤都飞过后，再抬头看看月亮。两个地点可以按任意顺序探索。

列车和排队人群共用 66 秒的循环。车开走后，拱门间能看到桥和渡轮。画面按 480 × 320 单绿显示，黑色区域留空。轻拍重新标定正前方。

## 离线体验

在仓库根目录运行 `node tools/preview.cjs ../雨后站台.html`，用浏览器打开生成的文件。左右拖动、按方向键或点下方两个站点都可以转动视角。预览直接载入眼镜端代码和素材，模拟镜腿滑动，不访问网络。性能仍以眼镜实测为准。

## 本地回归检查

用 Node.js 24 和 `@napi-rs/canvas` 0.1.100 运行 `node tools/check-scene.cjs`。脚本只读本地素材，按 480 × 320 绘制完整的 66 秒循环，检查单绿画面、人物脚步、列车进出、两次停留、剪纸动画和资源释放。末尾可以传入已解压的 AIX 目录，复查打包后的脚本与素材。检查工具和预览生成器都不会进入眼镜安装包。

## 运行《两盏灯》

使用 Node.js 24。进入 `voice` 目录运行 `npm ci` 和 `npm test`。在 `voice/examples/server/.env.shengwang` 配置 `AGORA_APP_ID`、`AGORA_APP_CERTIFICATE`、`AGORA_AREA=CN`、`AGORA_AGENTS_API_BASE_URL=https://api.sd-rtn.com`、`AGORA_WHIP_BASE_URL` 和独立的随机 `BACKEND_API_TOKEN`（至少 24 个无空格字符）。在同目录的 `.env.next-router` 配置 `NEXT_ROUTER_API_KEY`。声网对话式 AI 通过参赛网关使用 MiniMax-M3 和 Qwen TTS。

### USB 真机测试

在 Mac 上连接开启开发调试的 Rokid 眼镜，允许 USB 调试，双击 `tools/test-glasses.command`。它负责检查服务、打包、转发本机 8800 端口、安装并打开来电页。首次接听需允许麦克风权限。测试期间保持服务运行并连接 USB。

### 网页测试

从 `voice` 目录运行 `npm run start:sniper`，另开终端运行 `npm run web:sniper-phone`，访问 `http://127.0.0.1:8801/`。网页使用声网 Web RTC，眼镜使用原生 WHIP，双方共用任务接口和语音简报。网页里的「本地试听」只播放演示简报。

### CI 和 Portainer

GitHub Actions 会执行测试、用临时参数打包检查 AIX、构建 linux/amd64 服务镜像，并验证容器鉴权、来电和语音预约清理。推送到 `develop`、`main` 或 `publish` 时，使用组织的 `TENCENT_REGISTRY_USERNAME` 和 `TENCENT_REGISTRY_PASSWORD` 发布到 `hkccr.ccs.tencentyun.com/plugins/sniper-aiui` 的同名标签。`publish` 同时更新 `latest`。工作流摘要包含可供部署的镜像摘要。

在 Portainer 中使用 `deploy/portainer.yml` 创建独立 Stack。需要外部 Docker 网络 `proxy`、Traefik 的 `websecure` 入口和可用的 HTTPS 域名。用 `SNIPER_HOST` 设置裸域名，用 `SNIPER_IMAGE` 指定 CI 验证的镜像全名和摘要，在运行时注入声网 App ID、证书、参赛网关密钥和设备服务令牌。服务通过 8800 端口提供 API。游戏与通话状态在内存中，试玩阶段使用一个实例。容器按需拉取声网对话历史作为字幕，可能比语音稍晚。

检查 `https://你的域名/healthz` 返回 `ready: true` 和 `modelProvider: next-router`。从 `voice` 目录运行以下命令，使用与云端相同的 `BACKEND_API_TOKEN` 生成眼镜包。

```sh
GLASSES_BACKEND_URL=https://voice.example.com npm run pack:sniper
```

把示例地址替换成实际 HTTPS 地址。输出文件为 `dist/sniper-missions-cloud.aix`，安装后眼镜联网即可使用。安装包含派生的测试访问令牌，仅用于授权的测试设备。仓库和镜像均不包含实际运行凭据。
