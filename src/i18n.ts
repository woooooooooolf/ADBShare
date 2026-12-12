import { helpContent } from './help-content';

export type Language = 'zh' | 'en';
export type Theme = 'light' | 'dark';
const zh = {
  historyScope: '查看范围',
  historyDevice: '设备',
  allGroups: '全局状态',
  allDevices: '全部设备',
  copyHistory: '复制记录',
  exportHistory: '保存到文件',
  resetHistory: '重置记录',
  resetHistoryText: '清除当前查看范围内的历史记录？此操作无法撤销。',
  historyCopied: '记录已复制',
  historyExported: '记录已保存',
  historyReset: '记录已重置',
  historyCount: '{n} 条记录',
  historyDropped: '已淘汰 {n} 条旧记录',
  historyLimits:
    '仅保留本次运行的历史：每组 / 每设备最多 {n} 条，全局最多 8192 条；每个数据块预览前 {bytes} 字节。超出部分会标明，完整内容需在远端自行保存。',
  historyPreview: '预览截断',
  historyRecent: '窗口显示最新 512 条，复制或导出包含当前范围内全部保留记录。',
  enabled: '已启用',
  disabled: '已禁用',
  enableDevice: '启用设备',
  disableDevice: '禁用设备',
  groupTotal: '{n} 个共享组',
  connectionTotal: '{n} 个连接',
  groupEmpty: '暂无共享组',
  deviceEmpty: '组内暂无设备',
  historyDetails: '查看记录',
  historyGroupStopped: '组已停止',
  send: '远端 → 设备',
  receive: '设备 → 远端',
  tagline: '局域网设备共享',
  groups: '共享组',
  groupConfig: '共享组配置',
  newGroup: '新建共享组',
  newName: '新的共享组',
  localDevices: '本机设备列表',
  settings: '本机 ADB 设置',
  adbOffline: 'ADB 未连接',
  adbStartupHint: '本机 ADB Server 未连接，请先启用本地 ADB 服务。',
  refresh: '刷新',
  welcomeTitle: '局域网 ADB 设备共享',
  welcomeDescription: '将本机设备分组，供局域网中的电脑使用 ADB 工具访问。',
  selectDevices: '选择设备',
  endpoint: '共享入口',
  remoteUse: '远端访问',
  deleteGroup: '删除组',
  save: '保存',
  start: '开始共享',
  saveStart: '保存并共享',
  stop: '停止共享',
  stopped: '已停止',
  running: '共享中',
  failed: '监听异常',
  selectedCount: '{n} 已选',
  runningCount: '{n} 组共享中',
  deviceCount: '{n} 台设备',
  deviceHint: '勾选组内设备。',
  endpointHint: '选择网卡和允许接入的主机。',
  name: '组名',
  namePlaceholder: '例如：Android 调试组',
  adapter: '网卡',
  networkMode: '共享协议',
  ipv4Only: '仅 IPv4',
  ipv6Only: '仅 IPv6',
  dualStack: 'IPv4 + IPv6',
  networkReady: '地址可用',
  noUsableAddress: '无可用地址或协议未启用',
  adapterDown: '网卡未连接',
  addressNotPreferred: '地址尚未就绪或已弃用',
  missingScope: '缺少接口标识',
  protocolUnavailable: '协议或地址无法绑定',
  linkLocalHint:
    '链路本地 IPv6 仅限同一链路。请将命令中的 INTERFACE 替换为远端电脑自己的出站接口编号；不要使用共享主机的编号。',
  port: '端口',
  sources: '来源 IP / 网段',
  sourcesPlaceholder: '192.168.1.0/24 或 fd12:3456::/64',
  sourceHint:
    '支持 IPv4（/0–32）、IPv6（/0–128）或单 IP；每个监听协议至少填写一个来源，多个地址用逗号或换行分隔。',
  nonLocalSourceWarning:
    '警告：来源范围包含非局域网地址。当前没有账户认证或加密，请仅允许可信主机，并保护中转链路。建议为中转服务器填写单 IP（IPv4 /32、IPv6 /128）；0.0.0.0/0 会允许所有 IPv4 来源，::/0 会允许所有 IPv6 来源。',
  firewall: '防火墙 · 专用 / 域网络',
  firewallAdd: '应用规则',
  firewallRemove: '移除规则',
  externalFirewallHint: '请在系统防火墙中自行放行此 TCP 端口；来源 IP / 网段限制仍由本程序执行。',
  linuxAdbHint:
    '请自行安装 ADB 并配置 USB 的 udev 权限。设备未授权时，请在设备上确认 USB 调试授权；不要使用 sudo 启动本程序。',
  noPermissions: 'USB 权限不足',
  editStopped: '停止共享后可编辑',
  remoteHint: '在远端电脑执行以下命令。',
  portMappingUnsupported:
    '不支持 adb forward / reverse 端口映射，包括创建、列表和删除；依赖端口映射的调试或投屏功能无法通过本工具使用。',
  connections: '当前连接',
  negotiating: '协商中',
  logs: '运行日志',
  noLogs: '暂无日志',
  configPath: '配置文件',
  serial: '序列号',
  model: '型号',
  state: '状态',
  transport: '连接方式',
  usb: 'USB',
  localTransport: '网络 / 模拟器',
  online: '已连接',
  offline: '离线',
  unauthorized: '待授权',
  absent: '暂未连接',
  assigned: '已分配设备',
  noDevices: '未发现设备',
  connectDevice: '连接设备，并允许 USB 调试。',
  openSettings: 'ADB 设置',
  localOnly: '仅本机',
  unavailableAddress: '当前不可用',
  listening: '监听已就绪',
  notListening: '尚未启动',
  commandPreview: '未保存配置的命令预览',
  listCommand: '查看设备',
  shellCommand: '打开 shell',
  copy: '复制',
  noConnections: '等待连接',
  startForConnections: '暂无连接',
  adbPath: 'ADB 路径',
  adbPathPlaceholder: 'adb 或完整路径',
  upstreamPort: '本机服务端口',
  startAdb: '启动 ADB',
  deleteGroupRequired: '请使用删除共享组操作',
  upstreamInUse: '请先停止全部共享，再修改上游端口',
  groupInUse: '请先停止该组，再修改或删除',
  adbTimeout: '启动 ADB 超时',
  adbStartFailed: '启动 ADB 失败',
  settingsHint: '连接本机已有的 ADB 服务。',
  settingsPortHint: '修改端口前请停止全部共享。',
  cancel: '取消',
  close: '关闭',
  confirm: '确认',
  discardTitle: '放弃修改？',
  discardText: '当前组的修改尚未保存。',
  deleteTitle: '删除共享组？',
  deleteText: '将停止该组共享并清理防火墙规则。',
  deleteTextManual: '将停止该组共享并删除组配置。',
  copied: '命令已复制',
  groupSaved: '配置已保存',
  sharingStopped: '共享已停止',
  sharingStarted: '共享已启动',
  ruleRemoved: '规则已移除',
  ruleAdded: '规则已配置',
  settingsSaved: '设置已保存',
  adbStarted: 'ADB 已启动',
  initializingFailed: '初始化失败',
  configFailed: '配置读取失败',
  exiting: '正在退出',
  exitPending: '正在停止共享并清理规则…',
  exitPendingManual: '正在停止共享…',
  exitFailed: '退出未完成',
  exitError: '规则清理未完成。',
  back: '返回程序',
  retryExit: '重试退出',
  switchLanguage: '切换到英文',
  darkMode: '深色主题',
  lightMode: '浅色主题',
  about: '关于',
  help: '使用帮助',
  helpGuide: '使用指南',
  helpCommands: 'ADB 命令',
  helpDifferences: '行为与差异',
  overview: '概览',
  projectLicense: '许可证',
  thirdParty: '第三方声明',
  component: '组件名',
  componentLicense: '许可证',
  version: '版本',
  buildTime: '构建时间',
  author: '作者',
  source: '源码',
  sourceRepository: 'https://github.com/woooooooooolf/ADBShare',
  legal: 'Copyright © 2026 {author}。按 GPLv3 提供，可依许可证修改与再分发，不附带担保。',
  compliance: '第三方组件保留各自的许可证，可在第三方声明中查看组件清单。',
  operationFailed: '操作失败，请检查设置后重试。',
  noUpstream: '无法连接本机 ADB，请检查设置或启动 ADB。',
  chineseFontMissing:
    '系统缺少中文界面所需字形，已切换并保存为英文。请安装中文字体（例如 fonts-noto-cjk），重启后再选择中文。用户输入或粘贴的中文仍需系统字体支持。',
  chineseFontCheckFailed: '无法确认中文字体支持，已切换并保存为英文。请检查字体配置，重启后重试。',
};
type Key = keyof typeof zh;
const en: Record<Key, string> = {
  historyScope: 'Scope',
  historyDevice: 'Device',
  allGroups: 'Global status',
  allDevices: 'All devices',
  copyHistory: 'Copy records',
  exportHistory: 'Save to file',
  resetHistory: 'Reset records',
  resetHistoryText: 'Clear the history in the current scope? This cannot be undone.',
  historyCopied: 'Records copied',
  historyExported: 'Records saved',
  historyReset: 'Records reset',
  historyCount: '{n} records',
  historyDropped: '{n} older records evicted',
  historyLimits:
    'In-memory history for this run: up to {n} records per group / device, 8192 total. Each data chunk previews its first {bytes} bytes. Truncation is marked; save complete output on the remote client.',
  historyPreview: 'Preview truncated',
  historyRecent:
    'Showing the latest 512 records. Copy and export include all retained records in this scope.',
  enabled: 'Enabled',
  disabled: 'Disabled',
  enableDevice: 'Enable device',
  disableDevice: 'Disable device',
  groupTotal: '{n} groups',
  connectionTotal: '{n} connections',
  groupEmpty: 'No groups yet',
  deviceEmpty: 'No devices in this group',
  historyDetails: 'View records',
  historyGroupStopped: 'Group stopped',
  send: 'Remote → device',
  receive: 'Device → remote',
  tagline: 'LAN device sharing',
  groups: 'Groups',
  groupConfig: 'Group settings',
  newGroup: 'New group',
  newName: 'New group',
  localDevices: 'Local devices',
  settings: 'Local ADB settings',
  adbOffline: 'ADB unavailable',
  adbStartupHint: 'Local ADB Server is unavailable. Start it before sharing devices.',
  refresh: 'Refresh',
  welcomeTitle: 'Share ADB devices on your LAN',
  welcomeDescription: 'Group local devices and access them from other computers with ADB.',
  selectDevices: 'Select devices',
  endpoint: 'Sharing endpoint',
  remoteUse: 'Remote access',
  deleteGroup: 'Delete group',
  save: 'Save',
  start: 'Start sharing',
  saveStart: 'Save and share',
  stop: 'Stop sharing',
  stopped: 'Stopped',
  running: 'Sharing',
  failed: 'Listener failed',
  selectedCount: '{n} selected',
  runningCount: '{n} groups sharing',
  deviceCount: '{n} devices',
  deviceHint: 'Choose devices for this group.',
  endpointHint: 'Choose an adapter and allowed clients.',
  name: 'Group name',
  namePlaceholder: 'e.g. Android debugging',
  adapter: 'Adapter',
  networkMode: 'Sharing protocol',
  ipv4Only: 'IPv4 only',
  ipv6Only: 'IPv6 only',
  dualStack: 'IPv4 + IPv6',
  networkReady: 'Address available',
  noUsableAddress: 'No usable address or protocol disabled',
  adapterDown: 'Adapter disconnected',
  addressNotPreferred: 'Address not ready or deprecated',
  missingScope: 'Missing interface index',
  protocolUnavailable: 'Protocol or address cannot bind',
  linkLocalHint:
    "Link-local IPv6 requires the same link. Replace INTERFACE in the command with the remote computer's own outgoing interface index, not the sharing host's index.",
  port: 'Port',
  sources: 'Source IP / subnet',
  sourcesPlaceholder: '192.168.1.0/24 or 192.168.1.20',
  sourceHint:
    'IPv4 (/0–32), IPv6 (/0–128), or a single IP. Add at least one source per listening protocol. Separate entries with commas or newlines.',
  nonLocalSourceWarning:
    'Warning: this source range includes non-local addresses. There is no account authentication or encryption. Allow only trusted hosts and protect the relay connection. Prefer a single relay IP (IPv4 /32, IPv6 /128); 0.0.0.0/0 allows all IPv4 sources; ::/0 allows all IPv6 sources.',
  firewall: 'Firewall · Private / Domain',
  firewallAdd: 'Apply rules',
  firewallRemove: 'Remove rules',
  externalFirewallHint:
    'Allow this TCP port in your system firewall. Source IP / subnet restrictions are still enforced by this app.',
  linuxAdbHint:
    'Install ADB and configure USB udev permissions yourself. Confirm USB debugging authorization on the device when requested. Run this app without sudo.',
  noPermissions: 'USB permission denied',
  editStopped: 'Stop sharing to edit',
  remoteHint: 'Run these commands on the remote computer.',
  portMappingUnsupported:
    'ADB forward / reverse port mapping is not supported, including creating, listing, and removing mappings. Debugging or screen-mirroring features that require port mapping cannot be used through this app.',
  connections: 'Connections',
  negotiating: 'Negotiating',
  logs: 'Activity log',
  noLogs: 'No activity yet',
  configPath: 'Config file',
  serial: 'Serial',
  model: 'Model',
  state: 'Status',
  transport: 'Transport',
  usb: 'USB',
  localTransport: 'Network / emulator',
  online: 'Connected',
  offline: 'Offline',
  unauthorized: 'Unauthorized',
  absent: 'Not connected',
  assigned: 'Assigned device',
  noDevices: 'No devices found',
  connectDevice: 'Connect a device and allow USB debugging.',
  openSettings: 'ADB settings',
  localOnly: 'Local only',
  unavailableAddress: 'Currently unavailable',
  listening: 'Listener ready',
  notListening: 'Not started',
  commandPreview: 'Command preview for unsaved settings',
  listCommand: 'List devices',
  shellCommand: 'Open shell',
  copy: 'Copy',
  noConnections: 'Waiting for connections',
  startForConnections: 'No connections',
  adbPath: 'ADB path',
  adbPathPlaceholder: 'adb or a full path',
  upstreamPort: 'Local server port',
  startAdb: 'Start ADB',
  deleteGroupRequired: 'Use Delete group to remove a group.',
  upstreamInUse: 'Stop all groups before changing the upstream port.',
  groupInUse: 'Stop this group before editing.',
  adbTimeout: 'Starting ADB timed out.',
  adbStartFailed: 'Could not start ADB.',
  settingsHint: 'Connect to the existing local ADB server.',
  settingsPortHint: 'Stop all groups before changing the port.',
  cancel: 'Cancel',
  close: 'Close',
  confirm: 'Confirm',
  discardTitle: 'Discard changes?',
  discardText: 'Changes to this group have not been saved.',
  deleteTitle: 'Delete this group?',
  deleteText: 'Sharing will stop and its firewall rule will be removed.',
  deleteTextManual: 'Sharing will stop and the group configuration will be deleted.',
  copied: 'Command copied',
  groupSaved: 'Settings saved',
  sharingStopped: 'Sharing stopped',
  sharingStarted: 'Sharing started',
  ruleRemoved: 'Rule removed',
  ruleAdded: 'Rule configured',
  settingsSaved: 'Settings saved',
  adbStarted: 'ADB started',
  initializingFailed: 'Initialization failed',
  configFailed: 'Could not read configuration',
  exiting: 'Exiting',
  exitPending: 'Stopping sharing and removing firewall rules…',
  exitPendingManual: 'Stopping sharing…',
  exitFailed: 'Could not exit',
  exitError: 'Firewall cleanup did not finish.',
  back: 'Return to app',
  retryExit: 'Retry exit',
  switchLanguage: 'Switch to Chinese',
  darkMode: 'Dark theme',
  lightMode: 'Light theme',
  about: 'About',
  help: 'Help',
  helpGuide: 'Getting started',
  helpCommands: 'ADB commands',
  helpDifferences: 'Behavior and differences',
  overview: 'Overview',
  projectLicense: 'License',
  thirdParty: 'Third-party notices',
  component: 'Component',
  componentLicense: 'License',
  version: 'Version',
  buildTime: 'Built',
  author: 'Author',
  source: 'Source',
  sourceRepository: 'https://github.com/woooooooooolf/ADBShare',
  legal:
    'Copyright © 2026 {author}. Licensed under GPLv3. You may modify and redistribute it under the license, without warranty.',
  compliance:
    'Third-party components retain their own licenses. See the component list in Third-party notices.',
  operationFailed: 'Operation failed. Check the settings and try again.',
  noUpstream: 'Cannot reach local ADB. Check the settings or start ADB.',
  chineseFontMissing:
    'Chinese interface fonts are missing. English has been selected and saved. Install a Chinese font (e.g. fonts-noto-cjk), restart, then select Chinese again. Chinese input and pasted text still require system fonts.',
  chineseFontCheckFailed:
    'Could not verify Chinese font support. English has been selected and saved. Check your font configuration, restart, then try again.',
};
const stored = (() => {
  try {
    const value = JSON.parse(localStorage.getItem('adbshare.preferences') || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
})();
export let language: Language = stored.language === 'en' ? 'en' : 'zh';
export let theme: Theme = stored.theme === 'dark' ? 'dark' : 'light';
export function chineseInterfaceText(): string {
  return [
    ...new Set(
      Object.values(zh).join('') +
        JSON.stringify(helpContent.zh) +
        Object.values(eventNames)
          .map(([zh]) => zh)
          .join(''),
    ),
  ]
    .filter((character) => !/\s/.test(character))
    .join('');
}
export function t(key: Key, args: Record<string, string | number> = {}): string {
  return Object.entries(args).reduce(
    (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)),
    (language === 'zh' ? zh : en)[key],
  );
}
export function preferences(next: { language?: Language; theme?: Theme } = {}) {
  language = next.language || language;
  theme = next.theme || theme;
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.theme = theme;
  if (Object.keys(next).length)
    localStorage.setItem('adbshare.preferences', JSON.stringify({ language, theme }));
}
export function translate(root: ParentNode = document) {
  root
    .querySelectorAll<HTMLElement>('[data-i18n]')
    .forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  root
    .querySelectorAll<HTMLInputElement>('[data-placeholder]')
    .forEach((el) => (el.placeholder = t(el.dataset.placeholder as Key)));
}
export function errorText(value: unknown): string {
  if (value && typeof value === 'object' && 'code' in value) {
    switch (value.code) {
      case 'deleteGroupRequired':
      case 'upstreamInUse':
      case 'groupInUse':
      case 'adbTimeout':
        return t(value.code);
      case 'adbStartFailed':
        return [t(value.code), 'detail' in value && value.detail].filter(Boolean).join(' ');
    }
  }
  const text = String(value);
  if (language === 'zh') return text;
  const known: [string, string][] = [
    [
      '共享组已保留',
      'Sharing stopped. Firewall cleanup failed; the group was kept. Retry deletion.',
    ],
    ['防火墙清理记录无法读取', 'The firewall cleanup record could not be read.'],
    ['无效 IP', 'Enter a valid IPv4 or IPv6 source address.'],
    [
      'IPv4 映射地址',
      'IPv4-mapped IPv6 addresses are not supported. Use a native IPv4 or IPv6 address.',
    ],
    ['每个监听协议', 'Add at least one allowed source for each listening protocol.'],
    ['无法枚举网卡', 'Cannot enumerate adapters. Refresh and check network settings.'],
    [
      '网卡地址不可用',
      'The selected adapter or address is unavailable. Refresh and check adapter connectivity, protocol and address settings.',
    ],
    [
      '监听地址无法绑定',
      'Cannot bind the selected endpoint. Check protocol, address and port availability.',
    ],
    ['无效 CIDR', 'Enter a valid CIDR prefix (IPv4: 0–32; IPv6: 0–128).'],
    ['无法连接本机 ADB', en.noUpstream],
    ['至少一台设备', 'Select at least one device.'],
    ['共享组监听地址和端口重复', 'Another group uses this address and port.'],
    ['请填写组名', 'Enter a name, valid adapter address and port.'],
    ['来源', 'Enter at least one valid source address or subnet.'],
    ['防火墙仍存在', 'Firewall rules remain. Retry cleanup.'],
    ['防火墙操作失败', 'Firewall operation failed or elevation was canceled.'],
    ['配置读取错误', 'Fix the configuration file before continuing.'],
    ['配置版本', 'Unsupported configuration version or port.'],
    ['无效', 'Invalid configuration value.'],
    ['找不到', 'Not found.'],
    ['未找到', 'Not found.'],
    ['正在退出', 'The app is shutting down.'],
    ['该组已运行', 'This group is already running.'],
    ['设置已更改', 'Local ADB settings changed. Refresh and retry.'],
  ];
  return (
    known.find(([part]) => text.includes(part))?.[1] ||
    (/[\u3400-\u9fff]/.test(text) ? en.operationFailed : text)
  );
}
export function logText(text: string) {
  if (language === 'zh') return text;
  return text
    .replaceAll('开始共享', 'Sharing started')
    .replaceAll('已停止，连接已关闭', 'Stopped; connections closed')
    .replaceAll('拒绝连接', 'Connection denied')
    .replaceAll('监听失败', 'Listener failed')
    .replaceAll('退出清理失败', 'Exit cleanup failed')
    .replaceAll('配置加载失败，请检查', 'Configuration load failed; check');
}

const eventNames: Record<string, [string, string]> = {
  system: ['系统', 'System'],
  'group-enabled': ['启用组共享', 'Group sharing enabled'],
  'group-disabled': ['禁用组共享', 'Group sharing disabled'],
  'sharing-enabled': ['设备共享已启用', 'Device sharing enabled'],
  'sharing-disabled': ['设备共享已禁用', 'Device sharing disabled'],
  'device-enabled': ['启用设备', 'Device enabled'],
  'device-disabled': ['禁用设备', 'Device disabled'],
  'device-added': ['设备加入组', 'Device added'],
  'device-state': ['设备连接状态', 'Device connection state'],
  connect: ['远端连接', 'Remote connected'],
  disconnect: ['远端断开', 'Remote disconnected'],
  request: ['ADB 请求', 'ADB request'],
  service: ['设备服务', 'Device service'],
  error: ['错误', 'Error'],
  denied: ['拒绝连接', 'Connection denied'],
  'rules-applied': ['已应用最新规则', 'Latest rules applied'],
  'rules-removed': ['规则已移除', 'Rules removed'],
};
export function eventText(kind: string) {
  return kind === 'send' || kind === 'receive'
    ? t(kind)
    : eventNames[kind]?.[language === 'zh' ? 0 : 1] || kind;
}

export function stateLabel(state: string) {
  return (
    (
      {
        device: t('online'),
        offline: t('offline'),
        unauthorized: t('unauthorized'),
        'no-permissions': t('noPermissions'),
        absent: t('absent'),
      } as Record<string, string>
    )[state] || state
  );
}
