/**
 * 离线 IP 归属地推导。
 *
 * 生产环境应由服务端通过反向 IP 地理库返回归属地；这里只覆盖演示数据与
 * 常见内网/保留网段，保证 mock 模式与接口缺字段时仍有可读的地点。
 * 命中不了时返回「未知地区」，不要假设精度。
 */
const RULES: Array<{ test: (ip: string) => boolean; location: string }> = [
  { test: (ip) => ip === '127.0.0.1' || ip === '::1', location: '本机' },
  {
    test: (ip) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip),
    location: '内网',
  },
  { test: (ip) => /^203\.0\.113\./.test(ip), location: '日本 · 东京' },
  { test: (ip) => /^198\.51\.100\./.test(ip), location: '中国 · 上海' },
  { test: (ip) => /^192\.0\.2\./.test(ip), location: '中国 · 北京' },
  { test: (ip) => /^100\.64\./.test(ip), location: '中国 · 深圳' },
];

export function regionOfIp(ip: string | null | undefined): string {
  if (!ip) return '—';
  const normalized = ip.trim();
  return RULES.find((rule) => rule.test(normalized))?.location ?? '未知地区';
}
