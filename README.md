# 狙击手

深圳黑客松 Rokid AIUI 项目。首页轻拍镜腿进入「雨后站台」，左右转头或滑动镜腿可以观察站台。

`pages/street/index.ink` 是街景入口。`assets/` 包含打包所需的全景图层和人物动作素材，可以直接构建。

## 站台里有什么

在钟楼附近停下约两秒，看站务员手里的纸鹤。等它飞入月光后向右转头，在检票口附近再次停留，送信员也会回应。四名旅客会在空闲时抬头追看。触发只使用视角和停留时间，遇到广播和检票会等待，不会打断交接。

站台上有两处小彩蛋。先观察小猫，它会在水洼前伏低、扑向萤火虫。站台两端的纸鹤都飞过后，再抬头看看月亮。两个地点可以按任意顺序探索。

列车和排队人群共用 66 秒的循环。车开走后，拱门间能看到桥和渡轮。画面按 480 × 320 单绿显示，黑色区域留空。轻拍重新标定正前方。

## 离线体验

在仓库根目录运行 `node tools/preview.cjs ../雨后站台.html`，用浏览器打开生成的文件。左右拖动、按方向键或点下方两个站点都可以转动视角。预览直接载入眼镜端代码和素材，模拟镜腿滑动，不访问网络。性能仍以眼镜实测为准。

## 本地回归检查

用 Node.js 24 和 `@napi-rs/canvas` 0.1.100 运行 `node tools/check-scene.cjs`。脚本只读本地素材，按 480 × 320 绘制完整的 66 秒循环，检查单绿画面、人物脚步、列车进出、两次停留、剪纸动画和资源释放。末尾可以传入已解压的 AIX 目录，复查打包后的脚本与素材。检查工具和预览生成器都不会进入眼镜安装包。

## 构建与真机调试

使用 Rokid AIX CLI 0.13.0 和 Ink 0.21.0 或更高版本。在仓库根目录执行以下命令。

```sh
npx --yes --package @yodaos-pkg/aix-cli@0.13.0 aix check .
npx --yes --package @yodaos-pkg/aix-cli@0.13.0 aix pack . -o ../sniper-aiui.aix --engine '>=0.21.0'
```

用数据线连接眼镜并启用开发调试。将 `SERIAL` 换成 `adb devices -l` 显示的设备序列号。

```sh
npx --yes --package @yodaos-pkg/aix-cli@0.13.0 aix install ../sniper-aiui.aix --serial SERIAL
npx --yes --package @yodaos-pkg/aix-cli@0.13.0 aix launch-page ../sniper-aiui.aix pages/index/index --serial SERIAL
```

将最后一条命令中的页面换成 `pages/street/index`，可直接进入街景。
