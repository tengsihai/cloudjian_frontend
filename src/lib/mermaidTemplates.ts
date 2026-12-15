export interface MermaidTemplate {
  key: string;
  label: string;
  source: string;
}

/** 工具栏「插入图表」可选的 Mermaid 模板；思维导图由独立按钮走 simple-mind-map。 */
export const MERMAID_TEMPLATES: MermaidTemplate[] = [
  {
    key: 'flowchart',
    label: '流程图',
    source: [
      'flowchart TD',
      '  A[开始] --> B{是否通过}',
      '  B -->|是| C[结束]',
      '  B -->|否| A',
    ].join('\n'),
  },
  {
    key: 'sequence',
    label: '时序图',
    source: [
      'sequenceDiagram',
      '  participant A as 用户',
      '  participant B as 系统',
      '  A->>B: 发起请求',
      '  B-->>A: 返回结果',
    ].join('\n'),
  },
  {
    key: 'class',
    label: '类图',
    source: [
      'classDiagram',
      '  class Animal {',
      '    +String name',
      '    +eat()',
      '  }',
      '  class Dog',
      '  Animal <|-- Dog',
    ].join('\n'),
  },
  {
    key: 'state',
    label: '状态图',
    source: [
      'stateDiagram-v2',
      '  [*] --> 待处理',
      '  待处理 --> 处理中: 开始',
      '  处理中 --> [*]: 完成',
    ].join('\n'),
  },
  {
    key: 'er',
    label: 'ER 图',
    source: [
      'erDiagram',
      '  USER ||--o{ ORDER : places',
      '  USER {',
      '    string id',
      '    string name',
      '  }',
      '  ORDER {',
      '    string id',
      '    string user_id',
      '  }',
    ].join('\n'),
  },
  {
    key: 'gantt',
    label: '甘特图',
    source: [
      'gantt',
      '  title 项目计划',
      '  dateFormat YYYY-MM-DD',
      '  section 阶段一',
      '  需求分析 :a1, 2026-01-01, 7d',
      '  方案设计 :after a1, 5d',
    ].join('\n'),
  },
  {
    key: 'pie',
    label: '饼图',
    source: [
      'pie title 市场份额',
      '  "产品 A" : 45',
      '  "产品 B" : 30',
      '  "其他" : 25',
    ].join('\n'),
  },
  {
    key: 'git',
    label: 'Git 图',
    source: [
      'gitGraph',
      '  commit',
      '  branch develop',
      '  checkout develop',
      '  commit',
      '  checkout main',
      '  merge develop',
    ].join('\n'),
  },
  {
    key: 'timeline',
    label: '时间线',
    source: [
      'timeline',
      '  title 发展历程',
      '  2024 : 立项',
      '  2025 : 上线',
      '  2026 : 迭代',
    ].join('\n'),
  },
  {
    key: 'quadrant',
    label: '四象限图',
    source: [
      'quadrantChart',
      '  title 任务优先级',
      '  x-axis 低重要性 --> 高重要性',
      '  y-axis 低紧急度 --> 高紧急度',
      '  quadrant-1 立即做',
      '  quadrant-2 计划做',
      '  quadrant-3 不做',
      '  quadrant-4 委托做',
      '  任务 A: [0.8, 0.9]',
      '  任务 B: [0.3, 0.6]',
    ].join('\n'),
  },
  {
    key: 'xychart',
    label: 'XY 图表',
    source: [
      'xychart-beta',
      '  title "月度销量"',
      '  x-axis ["一月", "二月", "三月", "四月"]',
      '  y-axis "销量" 0 --> 100',
      '  bar [30, 45, 60, 80]',
      '  line [28, 43, 58, 78]',
    ].join('\n'),
  },
  {
    key: 'sankey',
    label: '桑基图',
    source: [
      'sankey-beta',
      '  A,B,10',
      '  A,C,5',
      '  B,D,8',
      '  C,D,5',
    ].join('\n'),
  },
  {
    key: 'architecture',
    label: '架构图',
    source: [
      'architecture-beta',
      '  group api(cloud)[API]',
      '  service db(database)[数据库] in api',
      '  service server(server)[服务] in api',
      '  db:L -- R:server',
    ].join('\n'),
  },
  {
    key: 'kanban',
    label: '看板图',
    source: [
      'kanban',
      '  todo[待办]',
      '    task1[任务一]',
      '    task2[任务二]',
      '  doing[进行中]',
      '    task3[任务三]',
      '  done[已完成]',
      '    task4[任务四]',
    ].join('\n'),
  },
  {
    key: 'block',
    label: '块图',
    source: [
      'block-beta',
      '  columns 3',
      '  a["前端"] b["接口"] c["存储"]',
      '  a --> b --> c',
    ].join('\n'),
  },
  {
    key: 'packet',
    label: '报文图',
    source: [
      'packet-beta',
      '  title TCP 报文',
      '  0-15: "源端口"',
      '  16-31: "目的端口"',
      '  32-63: "序列号"',
    ].join('\n'),
  },
];

export function mermaidTemplateBlock(key: string): string | null {
  const template = MERMAID_TEMPLATES.find((item) => item.key === key);
  if (!template) return null;
  return ['```mermaid', template.source, '```'].join('\n');
}
