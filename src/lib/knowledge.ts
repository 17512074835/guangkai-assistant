/** 知识点归类（题干关键词 → 知识点名）：薄弱分析、冒险地图共用 */
const KEYWORDS: { re: RegExp; label: string }[] = [
  { re: /电子商务|B2C|C2C|B2B|O2O|跨境电商|网络零售|电商/, label: '电子商务模式与概念' },
  { re: /市场调查|问卷调查|抽样|样本|访问法|观察法|实验法|市场预测|时间序列|回归分析|德尔菲|专家预测|定量预测|定性预测/, label: '市场调查与预测方法' },
  { re: /营销|4P|产品策略|定价|渠道|促销|品牌|广告|消费者行为|市场细分|目标市场|定位/, label: '市场营销' },
  { re: /人力资源|招聘|培训|绩效|薪酬|福利|员工|劳动关系|岗位分析|甄选|考核/, label: '人力资源管理与开发' },
  { re: /客户|服务|投诉|满意度|忠诚|关系管理|CRM|服务补救/, label: '客户关系与服务管理' },
  { re: /经济|GDP|GNP|需求|供给|弹性|均衡|价格|货币|通胀|失业|边际|财政|宏观|微观|贸易/, label: '经济学基础' },
  { re: /统计|概率|分布|均值|方差|标准差|中位数|抽样误差|假设检验|相关|回归|指数|描述统计/, label: '统计基础与统计方法' },
  { re: /财务|会计|资产|负债|所有者权益|利润表|资产负债表|现金流|股利|资本|投资|融资|成本|折旧|存货/, label: '财务管理与会计基础' },
]

export const UNCATEGORIZED = '其他综合'

export function inferKnowledgePoint(q: { content: string; explanation?: string; knowledgePoint?: string }): string {
  if (q.knowledgePoint && q.knowledgePoint.trim()) return q.knowledgePoint.trim()
  const exp = q.explanation ?? ''
  const chapter = /第[一二三四五六七八九十\d]+章\s*([^。；;，,\n]{2,14})/.exec(exp)
  if (chapter && chapter[1]) return chapter[1].trim()
  for (const k of KEYWORDS) if (k.re.test(q.content)) return k.label
  return UNCATEGORIZED
}
