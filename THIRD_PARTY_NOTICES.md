# 第三方图标与字体说明

本仓库运行时打包的第三方图标 / 代码 / 字体均为允许商用的许可证；未引入 GPL / AGPL 等传染性许可证，也没有打包任何商业图标字体文件。

## 图标

| 来源 | 许可证 | 使用位置 | 义务 |
|-|-|-|-|
| [Ant Design Icons](https://github.com/ant-design/ant-design-icons) / antd | MIT | 部分图标（表格操作、菜单、编辑器格式栏、抽屉等） | 保留版权与许可声明 |
| [Phosphor Icons](https://github.com/phosphor-icons/react) | MIT | 侧栏导航、顶栏、笔记列表、设置与回收站图标 | 保留版权与许可声明 |
| [IconPark](https://github.com/bytedance/IconPark) `earth` | Apache-2.0（Copyright ByteDance） | `src/components/icons.tsx` 的 `PublicIcon`（公开状态地球线稿） | 保留版权 / 许可声明，附许可证副本 |
| 自有品牌图形（favicon、品牌「云」字） | 本项目所有 | `public/favicon.svg`、侧栏品牌区 | 无 |

- Lark / 飞书客户端的 `larkui-icon` sprite 为字节内部资源，**未**复制进本仓库；公开状态图标使用字节官方开源 IconPark 的同源线稿重绘。
- 图标以 inline SVG / React 组件形式打包，不依赖任何 icon font 字体文件。

## 代码依赖（与图标链路相关）

| 依赖 | 许可证 | 用途 |
|-|-|-|
| [highlight.js](https://github.com/highlightjs/highlight.js) | BSD-3-Clause（Copyright (c) 2006, Ivan Sagalaev） | 预览区代码高亮，需保留版权与许可声明 |
| [DOMPurify](https://github.com/cure53/DOMPurify) | MPL-2.0 OR Apache-2.0（本项目按 Apache-2.0 使用） | Markdown / SVG 清洗 |
| CodeMirror 6 / Lezer（`@codemirror/*`、`@lezer/*`、`@uiw/react-codemirror`） | MIT | 源码编辑器与代码块高亮 |
| [amazon-cognito-identity-js](https://github.com/amazon-archives/amazon-cognito-identity-js) / AWS SDK 相关包 | Apache-2.0 | SRP 登录 |
| [marked](https://github.com/markedjs/marked) / React / antd / Phosphor Icons | MIT | Markdown 渲染与界面 |
| [simple-mind-map](https://github.com/wanglin2/mind-map) / [svg.js](https://github.com/svgdotjs/svg.js) | MIT | 思维导图编辑与预览渲染 |

## 字体

- 界面字体使用系统字体栈（`-apple-system`、`PingFang SC`、`Microsoft YaHei`、`Noto Sans` 等），不随包分发字体文件。
- 等宽字体优先使用本机已安装的 `JetBrains Mono`，未安装时回退 `SFMono-Regular` / `Consolas`，同样不分发字体文件。

## 开发期依赖

- `caniuse-lite`（浏览器数据，CC-BY-4.0）仅用于构建工具链，不进入运行时产物。

## 许可证全文

各依赖的完整许可证随包保存在 `node_modules/<package>/LICENSE*`；Apache-2.0 全文见 <https://www.apache.org/licenses/LICENSE-2.0>。
