# 狙击手

深圳黑客松 Rokid AIUI 项目。首页轻拍镜腿进入「雨后站台」，左右转头或滑动镜腿可以观察站台。

`pages/street/index.ink` 是街景入口。`assets/` 包含打包所需的全景图层和人物动作素材，可以直接构建。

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
