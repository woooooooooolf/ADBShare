# 工程结构与维护约定

本工程保持原生 TypeScript + Tauri / Rust，配置格式版本仍为 1。V0.9.0 在 V0.8.0 的 Windows 基线上增加 Linux 适配；历史标签及发布附件不做追溯修改。

## 目录职责

```text
src/
  main.ts                 快照、刷新调度、表单与事件协调
  group-editor.ts         共享组草稿、来源合并、成员状态和命令预览
  source-warning.ts       仅用于提示的 IPv4 / IPv6 来源范围解析
  help-content.ts         中英文使用指南和命令支持说明
  types.ts                IPC 数据结构与视图回调类型
  network.ts              协议模式、地址可用性与远端命令格式
  i18n.ts / icons.ts       本地化与图标
  style.css               布局、组件样式与响应式规则
  ui/
    template.ts           静态页面骨架
    devices.ts            设备列表与复选框节点复用
    about.ts              关于页与许可证表格
    help.ts               F1 帮助弹窗、页签与键盘交互
    activity.ts           全局 / 组 / 设备活动窗口
    dialogs.ts / dom.ts   确认、外部关闭和 DOM 工具
src-tauri/src/
  app.rs                  应用状态、配置 / 运行生命周期与 IPC 命令
  about.rs                程序元数据与离线许可证目录
  model.rs / protocol.rs  配置约束、原子保存及 ADB 帧与设备解析
  network.rs              网卡枚举、地址就绪与绑定探测、分协议监听预留
  gateway.rs              组监听、来源校验、设备授权、连接撤销和清单轮询
  gateway/session.rs      单连接生命周期、请求分派、握手和错误回复阶段
  gateway/host.rs         请求解析、设备选择、等待及文本 / protobuf 跟踪
  gateway/relay.rs        双向字节流透传和载荷预览
  protocol/tracker.rs     AOSP 设备跟踪消息结构、组内过滤与文本输出
  history.rs              有界内存记录与设备状态变化
  firewall.rs             防火墙规则及失败恢复台账的公共逻辑
  firewall/windows.rs     Windows 规则查询、提权辅助进程及 COM 操作
  fonts.rs                Linux GTK/Pango 中文字形检测与跨平台 IPC
  platform.rs             Windows 隐藏进程与 Linux 普通用户检查
src-tauri/tests/          网关、生命周期和 Linux glib 回归
scripts/
  build-app.mjs           锁定依赖的应用构建
  version.mjs             跨清单版本检查与发布说明
  notices.mjs             从锁定依赖生成 / 核对第三方声明
  package.mjs             每平台只输出程序与完整同名 .sha256
  demo.ps1 / clean.ps1    隔离演示与生成物清理
  tests/                  虚拟上游、集成 / 窗口回归及专用原生辅助脚本
  tools/                  手工图标与许可证维护工具
licenses/supplements/      上游未随包附带的许可证原文及来源记录
third_party/              保留许可证的第三方源码、最小补丁及来源校验记录
docs/                     当前架构、验证与发布说明
  archive/                历次设计讨论和验证历史
  images/                 保留的实际窗口截图
```

## 实现边界

- `main.ts` 协调快照和独立的共享组草稿。`group-editor.ts` 维护当前协议模式、未改动的自动来源和成员选择。保存与命令预览都以草稿成员和最新已保存的禁用成员求交集，运行日志里的启停即时生效。
- 设置操作的状态冲突和 ADB 启动错误使用稳定的 IPC 错误码。旧版文本诊断仍由前端兼容处理。确认框统一在关闭时完成等待，只有明确确认才返回同意。设备列表按序列号复用节点，避免刷新时丢失焦点。
- `types.ts` 镜像 Rust 的 IPC 响应。修改 IPC 字段时同步检查两端，界面始终转义插入 HTML 的外部文本。
- `App.inner` 串行化配置和运行状态变更；停止组先撤销并等待连接结束，删除 / 清理规则继续沿用已有的失败重试边界。
- 设备禁用仅撤销对应设备会话。会话未选定设备时 `serial` 为 `null`。仅在客户端仍等待协议状态时可回复 `FAIL`，选择设备后仍有一次服务握手。透传收到上游的第一个回复字节后，后续错误只记日志并结束连接。
- 交互预览在日志锁外格式化，插入时复核成员归属。历史按单调递增 ID 保存，每个范围单独索引保留的 ID 和淘汰数。先执行每个范围的 512 条限制，再执行总计 8192 条限制。移除设备或删除组后清除相应范围的历史。
- 刷新设备前后核对上游端口，界面按请求顺序接收快照。查询失败不向历史写入设备消失事件。已建立的文本跟踪保留上次成功的列表，仍按最新启用状态过滤。新请求的授权不依赖旧列表。
- Windows 防火墙实现通过条件编译隔离；Linux 的 `App.firewall` 为 `None`，不读取台账或调用系统规则。前端根据后端 `automaticFirewall` 能力显示按钮及说明。
- 配置通过 Tauri Path API 定位；日志保存使用官方 Dialog 的 Rust API，文本复制使用官方 Clipboard Manager，普通启动使用 Single Instance。Linux 有效 UID 为 0 时在应用入口退出。
- Linux 中文界面就绪检查复用 GTK/Pango；所有 GTK 对象留在主线程。前端在首次显示前确定并保存实际语言，缺字或检测失败时使用英文，不保留原先的中文选择。检测文案来自中文翻译与事件名称，语言按钮始终为 SVG 路径。
- 完整许可证仍在仓库和程序中；关于页仅展示组件名、版本及许可证表达式。维护工具不会在普通构建中自动更新外部许可证。
- GTK3 使用仓库内 glib 0.18.5 的最小上游安全补丁，通过 Cargo patch 统一依赖图；第三方源码不参与项目格式化，来源及专项检查见 [第三方源码补丁](../third_party/README.md)。

## IPv6 配置兼容

配置格式版本保持为 1：`address` 可保存 IPv4 或 IPv6，新增可选的 `ipv6Address` 表示 IPv4 主地址之外的第二个 IPv6 入口；可选 `interfaceName` 保存 Windows 稳定网卡标识或 Linux 接口名。旧配置缺少这些字段时仍按原 IPv4 单入口运行，首次编辑后可明确绑定网卡。链路本地 scope id 每次根据当前网卡解析，不保存跨机器无效的接口编号。旧版程序不能读取新 IPv6 配置，降级前应保留原配置备份。

双协议先预留两个具体地址的 TCP 端口，任一失败就释放全部预留；防火墙成功后才开始监听。IPv6 套接字显式设置 IPv6-only。Windows 每组按地址族生成 `-v4` / `-v6` 规则，清理同时识别旧无后缀规则；每个 /0 只对相应地址族生效。

## 生成物与用户数据

| 位置                                        | 用途                            | 清理规则                                                       |
| ------------------------------------------- | ------------------------------- | -------------------------------------------------------------- |
| `node_modules/`、`.npm-cache/`              | 项目本地依赖及下载缓存          | 与源码分开，不自动删除                                         |
| `dist/`                                     | Vite 构建输出                   | 可重建，`npm run clean` 清理                                   |
| `src-tauri/target/`                         | Rust 构建输出与缓存             | `-BuildCache` 清编译缓存及符号 / 中间文件，保留 EXE 和运行数据 |
| `work/tests/`                               | 本次合成设备回归                | 带所有权标记，每次测试替换自己的目录                           |
| `work/demo/`                                | 虚拟设备演示                    | 不接触实际 ADB 或用户配置                                      |
| `work/tools/`、`work/review/`               | 本地工具及审核清理记录          | 不进入 Git 或发布附件                                          |
| `artifacts/<版本>/`                         | `npm run package` 默认输出      | 指定 `--output-directory` 可改用独立目录                       |
| `artifacts/unreleased/<平台-架构>/`         | 当前本地试用程序与校验文件      | 各平台独立目录，不改用户配置                                   |
| `artifacts/releases/`、`artifacts/archive/` | 已发布和历史交付文件            | 与当前试用产物分开保存                                         |
| Tauri 用户配置目录或 `ADB_SHARE_DATA_DIR`   | 程序运行配置及 Windows 规则台账 | 不属于生成缓存，清理命令不处理                                 |

用户目录与平台边界见[平台支持](platforms.md)。历史整理记录见[验证与审核](validation.md)。

## 常用维护命令

```powershell
npm run format
npm run format:check
npm run check
npm test
npm run build:app
npm run test:ui
npm run clean -- -WhatIf
npm run clean -- -BuildCache -WhatIf
```

清理命令采用固定目录白名单、完整路径校验和测试目录所有权标记，不调用 Git 清理，也不会删除真实运行配置。实际执行时移除 `-WhatIf`。
