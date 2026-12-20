# 夹心饼干盒小红书版

小工具共用网站的场景编辑、图层历史和 GIF 编码。构建时叠加移动端布局、触控交互和小红书相册接口，设备具备 WebGL 2 和所需纹理能力时，复用网站的 Three.js 渲染器。其他情况使用 Canvas 2D 兼容路径。

在项目根目录运行以下命令。构建需要 Node.js、npm 和 `zip`。

```sh
npm install --prefix minitool
npm run --prefix minitool build
redapp dev --dir ./minitool/dist --agent
```

产物位于 `minitool/dist/`，离线包为 `minitool/cookie-box-minitool.zip`。编辑共享源码或移动端样式后重新构建。

单指点选并拖动素材，拖动选框角点缩放，双指缩放画布。拖动画布空白处转动视角。按住图层左侧的六点手柄上下拖动排序，双击图层名称改名。点「导出」可保存透明 PNG、GIF 或当前画布截图。
