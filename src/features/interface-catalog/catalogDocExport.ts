import type { CatalogExportOperation, OperationDetail } from '../../api/types'
import { buildSchemaRows, type SchemaRow } from './schemaRows'

export type CatalogDocFormat = 'markdown' | 'docx' | 'pdf'

export type DocParamRow = {
  path: string
  location: string
  type: string
  required: boolean
  description: string
}

export type DocErrorResponseRow = {
  status: string
  description: string
}

export type DocOperationSection = {
  id: string
  protocol: string
  httpMethod: string
  urlPath: string
  endpointLabel: string
  operationKey: string
  sourceType: string
  externalLabel: string
  lifecycleStatus: string
  hierarchyLabel: string
  providerService: string
  consumes: string
  produces: string
  summary: string
  tags: string[]
  inputParams: DocParamRow[]
  outputParams: DocParamRow[]
  errorResponses: DocErrorResponseRow[]
}

export type DocApplicationGroup = {
  applicationId: string
  applicationCode: string
  applicationDisplayName: string
  bizCode: string
  env: string
  namespace: string
  title: string
  operations: DocOperationSection[]
}

export type CatalogDocumentModel = {
  title: string
  generatedAt: string
  filterSummary: string
  totalApplications: number
  totalOperations: number
  applications: DocApplicationGroup[]
}

const LOCATION_LABELS: Readonly<Record<string, string>> = {
  path: 'Path (路径参数)',
  query: 'Query (查询参数)',
  header: 'Header (请求头)',
  cookie: 'Cookie',
  body: 'Body (请求体)',
  part: 'Multipart (表单)',
}

const stringList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean)
  }
  if (typeof value === 'string' && value.trim()) {
    return [value.trim()]
  }
  return []
}

const cleanTechnicalType = (technicalType: string): string => {
  if (!technicalType) return ''
  const parts = technicalType
    .split(' · ')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith('#/$defs/'))
  return parts.join(' · ')
}

const formatTypeText = (row: SchemaRow): string => {
  const tech = cleanTechnicalType(row.technicalType)
  return tech ? `${row.type} (${tech})` : row.type
}

const formatDescriptionText = (row: SchemaRow): string => {
  const segments: string[] = []
  if (row.description?.trim()) {
    segments.push(row.description.trim())
  }
  if (row.constraints.length > 0) {
    segments.push(row.constraints.join('；'))
  }
  return segments.join('；') || '—'
}

const stripPrefix = (path: string, prefix: string): string => {
  if (path === prefix) return '$'
  if (path.startsWith(`${prefix}.`)) return path.slice(prefix.length + 1)
  return path
}

const flattenRows = (
  rows: readonly SchemaRow[],
  location: string,
  prefixToStrip?: string,
  target: DocParamRow[] = [],
): DocParamRow[] => {
  for (const row of rows) {
    const cleanPath = prefixToStrip ? stripPrefix(row.path, prefixToStrip) : row.path
    target.push({
      path: cleanPath,
      location,
      type: formatTypeText(row),
      required: row.required,
      description: formatDescriptionText(row),
    })
    if (row.children && row.children.length > 0) {
      flattenRows(row.children, location, prefixToStrip, target)
    }
  }
  return target
}

export const extractInputParamRows = (
  requestSchema: Record<string, unknown> | undefined,
  protocol: string,
): DocParamRow[] => {
  if (!requestSchema || Object.keys(requestSchema).length === 0) {
    return []
  }
  const rows = buildSchemaRows(requestSchema)
  if (rows.length === 0) return []

  if (requestSchema['x-egon-schema-model'] === 'yuheng-operation-request/v2') {
    const result: DocParamRow[] = []
    for (const topRow of rows) {
      const locationLabel = LOCATION_LABELS[topRow.name]
      if (locationLabel) {
        if (topRow.children && topRow.children.length > 0) {
          flattenRows(topRow.children, locationLabel, topRow.name, result)
        } else if (topRow.name === 'body' || topRow.name === 'part') {
          if (topRow.type !== 'null' && topRow.type !== 'never') {
            result.push({
              path: '$ (请求体)',
              location: locationLabel,
              type: formatTypeText(topRow),
              required: topRow.required,
              description: formatDescriptionText(topRow),
            })
          }
        }
      } else {
        flattenRows([topRow], 'Request', undefined, result)
      }
    }
    return result
  }

  if (
    rows.length === 1
    && rows[0]?.path === '$'
    && (rows[0].type === 'null' || ((rows[0].type === 'object' || rows[0].type === 'any') && !rows[0].children?.length))
  ) {
    return []
  }

  const defaultLocation = protocol === 'RPC' ? 'RPC Message' : 'Request'
  if (rows.length === 1 && rows[0]?.path === '$' && rows[0].children?.length) {
    return flattenRows(rows[0].children, defaultLocation)
  }
  return flattenRows(rows, defaultLocation)
}

export const extractOutputParamRows = (
  responseSchema: Record<string, unknown> | undefined,
): DocParamRow[] => {
  if (!responseSchema || Object.keys(responseSchema).length === 0) {
    return []
  }
  const rows = buildSchemaRows(responseSchema)
  if (rows.length === 0) return []
  if (
    rows.length === 1
    && rows[0]?.path === '$'
    && (rows[0].type === 'null' || ((rows[0].type === 'object' || rows[0].type === 'any') && !rows[0].children?.length))
  ) {
    return []
  }
  if (rows.length === 1 && rows[0]?.path === '$' && rows[0].children?.length) {
    return flattenRows(rows[0].children, 'Response')
  }
  return flattenRows(rows, 'Response')
}

const extractErrorResponses = (
  errorSchema: Array<Record<string, unknown>> | undefined,
): DocErrorResponseRow[] => {
  if (!Array.isArray(errorSchema) || errorSchema.length === 0) return []
  return errorSchema
    .map((entry) => ({
      status: String(entry.status ?? entry.code ?? 'Error').trim(),
      description: String(entry.description ?? entry.message ?? '—').trim() || '—',
    }))
    .filter((entry) => entry.status.length > 0)
}

const resolveMethodAndUrl = (
  protocol: string,
  methodIdentity: string,
  attributes: Record<string, unknown>,
): { httpMethod: string; urlPath: string; endpointLabel: string } => {
  if (protocol === 'HTTP') {
    const attrMethod = typeof attributes.httpMethod === 'string' ? attributes.httpMethod.trim() : ''
    const attrPath = typeof attributes.path === 'string' ? attributes.path.trim() : ''
    const identityMatch = /^([A-Za-z]+)\s+(.+)$/.exec(methodIdentity.trim())
    const httpMethod = (attrMethod || identityMatch?.[1] || 'HTTP').toUpperCase()
    const urlPath = attrPath || identityMatch?.[2]?.trim() || methodIdentity.trim()
    return {
      httpMethod,
      urlPath,
      endpointLabel: `${httpMethod} ${urlPath}`,
    }
  }
  return {
    httpMethod: 'RPC',
    urlPath: methodIdentity.trim(),
    endpointLabel: `RPC ${methodIdentity.trim()}`,
  }
}

export const toExportOperationFromDetail = (
  detail: OperationDetail,
  meta?: {
    bizCode?: string
    applicationCode?: string
    applicationDisplayName?: string
    env?: string
    namespace?: string
  },
): CatalogExportOperation => {
  const { operation, definitions } = detail
  const current = definitions.find((item) => item.id === operation.currentDefinitionId) ?? definitions[0] ?? null
  const identity = operation.providerServiceIdentity ?? {}
  const bizCode = meta?.bizCode ?? String(identity.bizCode ?? '—')
  const applicationCode = meta?.applicationCode ?? String(identity.appCode ?? operation.applicationId)
  const env = meta?.env ?? String(identity.env ?? '—')
  const namespace = meta?.namespace ?? String(identity.namespace ?? '—')
  return {
    item: {
      id: operation.id,
      applicationId: operation.applicationId,
      bizCode,
      applicationCode,
      applicationDisplayName: meta?.applicationDisplayName ?? applicationCode,
      env,
      namespace,
      businessCode: bizCode,
      businessName: bizCode,
      entityCode: applicationCode,
      entityName: applicationCode,
      interfaceGroupId: operation.interfaceGroupId,
      interfaceGroupCode: operation.interfaceGroupId,
      interfaceGroupName: String(current?.attributes?.openapiGroup ?? operation.interfaceGroupId),
      sourceType: operation.sourceType,
      protocol: operation.protocol,
      operationKey: operation.operationKey,
      methodIdentity: operation.methodIdentity,
      externalAccessible: operation.externalAccessible,
      lifecycleStatus: operation.lifecycleStatus,
      revision: operation.revision,
    },
    providerServiceIdentity: identity,
    definition: current,
  }
}

export const buildCatalogDocumentModel = (
  entries: readonly CatalogExportOperation[],
  options: {
    title?: string
    filterSummary?: string
    generatedAt?: string
  } = {},
): CatalogDocumentModel => {
  const groupsMap = new Map<string, DocApplicationGroup>()
  for (const entry of entries) {
    const { item, providerServiceIdentity, definition } = entry
    let appGroup = groupsMap.get(item.applicationId)
    if (!appGroup) {
      appGroup = {
        applicationId: item.applicationId,
        applicationCode: item.applicationCode,
        applicationDisplayName: item.applicationDisplayName || item.applicationCode,
        bizCode: item.bizCode,
        env: item.env,
        namespace: item.namespace,
        title: `${item.applicationDisplayName || item.applicationCode} (${item.bizCode} / ${item.applicationCode} / ${item.env} / ${item.namespace})`,
        operations: [],
      }
      groupsMap.set(item.applicationId, appGroup)
    }

    const attributes = definition?.attributes ?? {}
    const { httpMethod, urlPath, endpointLabel } = resolveMethodAndUrl(
      item.protocol,
      item.methodIdentity,
      attributes,
    )
    const providerService = String(
      providerServiceIdentity?.serviceName
        ?? providerServiceIdentity?.appCode
        ?? item.applicationCode,
    )
    const consumes = stringList(attributes.consumes).join(', ')
      || (item.protocol === 'RPC' ? 'application/grpc' : '—')
    const produces = stringList(attributes.produces).join(', ')
      || (item.protocol === 'RPC' ? 'application/grpc' : 'application/json')

    appGroup.operations.push({
      id: item.id,
      protocol: item.protocol,
      httpMethod,
      urlPath,
      endpointLabel,
      operationKey: item.operationKey,
      sourceType: item.sourceType,
      externalLabel: item.externalAccessible ? '允许外部访问' : '仅集群内部',
      lifecycleStatus: item.lifecycleStatus,
      hierarchyLabel: `${item.businessName} (${item.businessCode}) / ${item.entityName} (${item.entityCode}) / ${item.interfaceGroupName} (${item.interfaceGroupCode})`,
      providerService,
      consumes,
      produces,
      summary: definition?.summary?.trim() || '—',
      tags: definition?.tags ?? [],
      inputParams: extractInputParamRows(definition?.requestSchema, item.protocol),
      outputParams: extractOutputParamRows(definition?.responseSchema),
      errorResponses: extractErrorResponses(definition?.errorSchema),
    })
  }

  const applications = [...groupsMap.values()]
  return {
    title: options.title ?? '玉衡网关接口目录文档',
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    filterSummary: options.filterSummary?.trim() || '全部应用（当前筛选范围）',
    totalApplications: applications.length,
    totalOperations: entries.length,
    applications,
  }
}

const mdCell = (value: string): string =>
  value.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br/>').trim() || '—'

export const renderCatalogMarkdown = (doc: CatalogDocumentModel): string => {
  const lines: string[] = []
  lines.push(`# ${doc.title}`)
  lines.push('')
  lines.push(`- **导出时间 (UTC)**：\`${doc.generatedAt}\``)
  lines.push(`- **筛选范围**：${doc.filterSummary}`)
  lines.push(`- **统计**：共 **${doc.totalApplications}** 个应用，**${doc.totalOperations}** 个接口`)
  lines.push('')
  lines.push('## 目录')
  lines.push('')
  doc.applications.forEach((app, appIndex) => {
    lines.push(`${appIndex + 1}. **${app.title}**（${app.operations.length} 个接口）`)
    app.operations.forEach((op, opIndex) => {
      const summarySuffix = op.summary !== '—' ? ` — ${op.summary}` : ''
      lines.push(`   - ${appIndex + 1}.${opIndex + 1} \`${op.endpointLabel}\`${summarySuffix}`)
    })
  })
  lines.push('')

  doc.applications.forEach((app, appIndex) => {
    lines.push('---')
    lines.push('')
    lines.push(`## ${appIndex + 1}. ${app.title}`)
    lines.push('')

    app.operations.forEach((op, opIndex) => {
      lines.push(`### ${appIndex + 1}.${opIndex + 1} \`${op.endpointLabel}\``)
      lines.push('')
      lines.push('| 属性 | 说明 |')
      lines.push('| --- | --- |')
      lines.push(`| **请求方式** | \`${mdCell(op.httpMethod)}\` |`)
      lines.push(`| **URL / 方法路径** | \`${mdCell(op.urlPath)}\` |`)
      lines.push(`| **Operation Key** | \`${mdCell(op.operationKey)}\` |`)
      lines.push(`| **接口摘要** | ${mdCell(op.summary)} |`)
      lines.push(`| **所属应用** | ${mdCell(`${app.applicationDisplayName} (${app.applicationCode})`)} |`)
      lines.push(`| **三级目录** | ${mdCell(op.hierarchyLabel)} |`)
      lines.push(`| **协议 / 来源** | \`${mdCell(op.protocol)}\` / \`${mdCell(op.sourceType)}\` |`)
      lines.push(`| **外部可见 / 生命周期** | ${mdCell(op.externalLabel)} / \`${mdCell(op.lifecycleStatus)}\` |`)
      lines.push(`| **请求 / 响应类型** | 入参 \`${mdCell(op.consumes)}\` · 出参 \`${mdCell(op.produces)}\` |`)
      lines.push(`| **提供方服务** | \`${mdCell(op.providerService)}\` |`)
      if (op.tags.length > 0) {
        lines.push(`| **标签** | ${mdCell(op.tags.join(', '))} |`)
      }
      lines.push('')

      lines.push('#### 入参说明')
      lines.push('')
      if (op.inputParams.length === 0) {
        lines.push('_无入参_')
      } else {
        lines.push('| 参数名 / 路径 | 位置 | 类型 | 必填 | 说明与约束 |')
        lines.push('| --- | --- | --- | :---: | --- |')
        for (const param of op.inputParams) {
          lines.push(
            `| \`${mdCell(param.path)}\` | ${mdCell(param.location)} | \`${mdCell(param.type)}\` | ${param.required ? '是' : '否'} | ${mdCell(param.description)} |`,
          )
        }
      }
      lines.push('')

      lines.push('#### 出参说明')
      lines.push('')
      if (op.outputParams.length === 0) {
        lines.push('_无返回体_')
      } else {
        lines.push('| 字段名 / 路径 | 类型 | 必填 | 说明与约束 |')
        lines.push('| --- | --- | :---: | --- |')
        for (const param of op.outputParams) {
          lines.push(
            `| \`${mdCell(param.path)}\` | \`${mdCell(param.type)}\` | ${param.required ? '是' : '否'} | ${mdCell(param.description)} |`,
          )
        }
      }
      lines.push('')

      if (op.errorResponses.length > 0) {
        lines.push('#### 错误响应')
        lines.push('')
        lines.push('| 状态码 | 说明 |')
        lines.push('| :---: | --- |')
        for (const err of op.errorResponses) {
          lines.push(`| \`${mdCell(err.status)}\` | ${mdCell(err.description)} |`)
        }
        lines.push('')
      }
    })
  })

  return lines.join('\n')
}

// ============================================================================
// ECMA-376 OpenXML Word (.docx) Generator (Pure TypeScript, Zero Dependencies)
// ============================================================================

const stripInvalidXmlChars = (raw: string): string => {
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    if (code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      out += raw[i]!
    }
  }
  return out
}

const escapeXml = (raw: string): string =>
  stripInvalidXmlChars(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

const docxRun = (
  text: string,
  opts: { bold?: boolean; color?: string; sizeHalfPt?: number; mono?: boolean } = {},
): string => {
  const rPr: string[] = []
  if (opts.mono) {
    rPr.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="PingFang SC" w:cs="Consolas"/>')
  }
  if (opts.bold) rPr.push('<w:b/>')
  if (opts.color) rPr.push(`<w:color w:val="${opts.color}"/>`)
  if (opts.sizeHalfPt) {
    rPr.push(`<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>`)
  }
  const props = rPr.length > 0 ? `<w:rPr>${rPr.join('')}</w:rPr>` : ''
  const lines = text.split(/\r?\n/)
  const content = lines
    .map((line, index) => `${index > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(line)}</w:t>`)
    .join('')
  return `<w:r>${props}${content}</w:r>`
}

const docxParagraph = (
  runsXml: string,
  opts: { style?: string; spacingBefore?: number; spacingAfter?: number; shadingFill?: string } = {},
): string => {
  const pPr: string[] = []
  if (opts.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`)
  if (opts.spacingBefore !== undefined || opts.spacingAfter !== undefined) {
    const before = opts.spacingBefore ?? 0
    const after = opts.spacingAfter ?? 80
    pPr.push(`<w:spacing w:before="${before}" w:after="${after}"/>`)
  }
  if (opts.shadingFill) {
    pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${opts.shadingFill}"/>`)
  }
  const props = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''
  return `<w:p>${props}${runsXml}</w:p>`
}

const docxTableCell = (
  text: string,
  widthDxa: number,
  opts: { header?: boolean; fill?: string; mono?: boolean; bold?: boolean; alignCenter?: boolean } = {},
): string => {
  const shd = opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : ''
  const jc = opts.alignCenter ? '<w:jc w:val="center"/>' : ''
  const run = docxRun(text || '—', {
    bold: opts.header || opts.bold,
    mono: opts.mono,
    sizeHalfPt: 19,
    color: opts.header ? '1D39C4' : '1F2937',
  })
  return `<w:tc><w:tcPr><w:tcW w:w="${widthDxa}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="70" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="20" w:after="20"/>${jc}</w:pPr>${run}</w:p></w:tc>`
}

const docxTable = (colWidths: readonly number[], rowsXml: readonly string[]): string => {
  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0)
  const grid = colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="D0D7DE"/><w:left w:val="single" w:sz="4" w:space="0" w:color="D0D7DE"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="D0D7DE"/><w:right w:val="single" w:sz="4" w:space="0" w:color="D0D7DE"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E5E7EB"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E5E7EB"/></w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowsXml.join('')}</w:tbl>`
}

const buildWordStylesXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="PingFang SC" w:cs="Calibri"/>
        <w:sz w:val="21"/>
        <w:szCs w:val="21"/>
        <w:color w:val="1F2937"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:qFormat/>
    <w:pPr><w:spacing w:before="120" w:after="160"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="0"/><w:spacing w:before="280" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1D39C4"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="1"/><w:spacing w:before="220" w:after="90"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="2"/><w:spacing w:before="140" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="334155"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>
  </w:style>
</w:styles>`

const buildWordDocumentXml = (doc: CatalogDocumentModel): string => {
  const body: string[] = []
  body.push(docxParagraph(docxRun(doc.title, { bold: true, sizeHalfPt: 36 }), { style: 'Title' }))
  body.push(
    docxParagraph(
      docxRun(
        `导出时间 (UTC)：${doc.generatedAt}    |    筛选范围：${doc.filterSummary}    |    统计：${doc.totalApplications} 个应用 / ${doc.totalOperations} 个接口`,
        { color: '475569', sizeHalfPt: 19 },
      ),
      { spacingBefore: 0, spacingAfter: 180 },
    ),
  )

  doc.applications.forEach((app, appIndex) => {
    body.push(
      docxParagraph(docxRun(`${appIndex + 1}. ${app.title}`, { bold: true, sizeHalfPt: 28 }), {
        style: 'Heading1',
      }),
    )

    app.operations.forEach((op, opIndex) => {
      body.push(
        docxParagraph(
          docxRun(`${appIndex + 1}.${opIndex + 1} [${op.httpMethod}] `, {
            bold: true,
            color: '1D39C4',
            sizeHalfPt: 24,
          }) + docxRun(op.urlPath, { bold: true, mono: true, sizeHalfPt: 23 }),
          { style: 'Heading2' },
        ),
      )

      const metaPairs: Array<[string, string, boolean]> = [
        ['请求方式', op.httpMethod, true],
        ['请求 URL / 方法路径', op.urlPath, true],
        ['Operation Key', op.operationKey, true],
        ['接口摘要', op.summary, false],
        ['所属应用', `${app.applicationDisplayName} (${app.applicationCode})`, false],
        ['三级目录', op.hierarchyLabel, false],
        ['协议 / 来源', `${op.protocol} / ${op.sourceType}`, true],
        ['外部可见 / 生命周期', `${op.externalLabel} / ${op.lifecycleStatus}`, false],
        ['Content-Type', `入参 ${op.consumes} · 出参 ${op.produces}`, true],
        ['提供方服务', op.providerService, true],
      ]
      if (op.tags.length > 0) {
        metaPairs.push(['标签', op.tags.join(', '), false])
      }
      const metaRows = metaPairs.map(
        ([label, val, mono]) =>
          `<w:tr>${docxTableCell(label, 2100, { fill: 'F8FAFC', bold: true })}${docxTableCell(val, 7300, { mono })}</w:tr>`,
      )
      body.push(docxTable([2100, 7300], metaRows))

      body.push(docxParagraph(docxRun('入参说明', { bold: true, sizeHalfPt: 21 }), { style: 'Heading3' }))
      if (op.inputParams.length === 0) {
        body.push(docxParagraph(docxRun('无入参', { color: '64748B', sizeHalfPt: 19 }), { spacingAfter: 100 }))
      } else {
        const widths = [2300, 1450, 1750, 700, 3200]
        const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${docxTableCell('参数名 / 路径', widths[0]!, { header: true, fill: 'EFF6FF' })}${docxTableCell('位置', widths[1]!, { header: true, fill: 'EFF6FF' })}${docxTableCell('类型', widths[2]!, { header: true, fill: 'EFF6FF' })}${docxTableCell('必填', widths[3]!, { header: true, fill: 'EFF6FF', alignCenter: true })}${docxTableCell('说明与约束', widths[4]!, { header: true, fill: 'EFF6FF' })}</w:tr>`
        const dataRows = op.inputParams.map(
          (p) =>
            `<w:tr>${docxTableCell(p.path, widths[0]!, { mono: true })}${docxTableCell(p.location, widths[1]!)}${docxTableCell(p.type, widths[2]!, { mono: true })}${docxTableCell(p.required ? '是' : '否', widths[3]!, { alignCenter: true, bold: p.required })}${docxTableCell(p.description, widths[4]!)}</w:tr>`,
        )
        body.push(docxTable(widths, [headerRow, ...dataRows]))
      }

      body.push(docxParagraph(docxRun('出参说明', { bold: true, sizeHalfPt: 21 }), { style: 'Heading3' }))
      if (op.outputParams.length === 0) {
        body.push(docxParagraph(docxRun('无返回体', { color: '64748B', sizeHalfPt: 19 }), { spacingAfter: 100 }))
      } else {
        const widths = [2700, 2100, 700, 3900]
        const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${docxTableCell('字段名 / 路径', widths[0]!, { header: true, fill: 'EFF6FF' })}${docxTableCell('类型', widths[1]!, { header: true, fill: 'EFF6FF' })}${docxTableCell('必填', widths[2]!, { header: true, fill: 'EFF6FF', alignCenter: true })}${docxTableCell('说明与约束', widths[3]!, { header: true, fill: 'EFF6FF' })}</w:tr>`
        const dataRows = op.outputParams.map(
          (p) =>
            `<w:tr>${docxTableCell(p.path, widths[0]!, { mono: true })}${docxTableCell(p.type, widths[1]!, { mono: true })}${docxTableCell(p.required ? '是' : '否', widths[2]!, { alignCenter: true, bold: p.required })}${docxTableCell(p.description, widths[3]!)}</w:tr>`,
        )
        body.push(docxTable(widths, [headerRow, ...dataRows]))
      }

      if (op.errorResponses.length > 0) {
        body.push(docxParagraph(docxRun('错误响应', { bold: true, sizeHalfPt: 21 }), { style: 'Heading3' }))
        const widths = [1600, 7800]
        const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${docxTableCell('状态码', widths[0]!, { header: true, fill: 'FEF2F2', alignCenter: true })}${docxTableCell('说明', widths[1]!, { header: true, fill: 'FEF2F2' })}</w:tr>`
        const dataRows = op.errorResponses.map(
          (err) =>
            `<w:tr>${docxTableCell(err.status, widths[0]!, { mono: true, alignCenter: true, bold: true })}${docxTableCell(err.description, widths[1]!)}</w:tr>`,
        )
        body.push(docxTable(widths, [headerRow, ...dataRows]))
      }

      body.push(docxParagraph('', { spacingAfter: 120 }))
    })
  })

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${body.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1080" w:right="1250" w:bottom="1080" w:left="1250" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

const buildZipArchive = (files: ReadonlyArray<{ name: string; data: Uint8Array }>): Uint8Array => {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.name)
    const checksum = crc32(file.data)
    const size = file.data.length

    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, 0, true) // STORE (method 0)
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0x21, true)
    lv.setUint32(14, checksum, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, file.data)

    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(centralHeader.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0x21, true)
    cv.setUint32(16, checksum, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    centralHeader.set(nameBytes, 46)
    centralParts.push(centralHeader)

    offset += localHeader.length + size
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const totalLength = offset + centralSize + eocd.length
  const archive = new Uint8Array(totalLength)
  let pos = 0
  for (const part of localParts) {
    archive.set(part, pos)
    pos += part.length
  }
  for (const part of centralParts) {
    archive.set(part, pos)
    pos += part.length
  }
  archive.set(eocd, pos)
  return archive
}

export const generateCatalogDocxBytes = (doc: CatalogDocumentModel): Uint8Array => {
  const encoder = new TextEncoder()
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  return buildZipArchive([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'word/_rels/document.xml.rels', data: encoder.encode(docRels) },
    { name: 'word/styles.xml', data: encoder.encode(buildWordStylesXml()) },
    { name: 'word/document.xml', data: encoder.encode(buildWordDocumentXml(doc)) },
  ])
}

export const generateCatalogDocxBlob = (doc: CatalogDocumentModel): Blob => {
  const bytes = generateCatalogDocxBytes(doc)
  return new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}

// ============================================================================
// Multi-Page A4 PDF (.pdf) Generator (High-DPI Canvas Raster + PDF 1.4 Writer)
// ============================================================================

export type PdfJpegPage = {
  widthPx: number
  heightPx: number
  jpegBytes: Uint8Array
}

const concatByteChunks = (chunks: readonly Uint8Array[]): Uint8Array => {
  const total = chunks.reduce((sum, item) => sum + item.length, 0)
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  return merged
}

export const assembleJpegPagesToPdf = (pages: readonly PdfJpegPage[]): Uint8Array => {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  const offsets: number[] = [0]
  let length = 0

  const pushText = (text: string) => {
    const bytes = encoder.encode(text)
    chunks.push(bytes)
    length += bytes.length
  }
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes)
    length += bytes.length
  }

  pushText('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')

  // Object 1: Catalog, Object 2: Pages
  // For each page i (0..N-1):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imageObj = 5 + i * 3
  const pageRefs = pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ')

  offsets[1] = length
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  offsets[2] = length
  pushText(`2 0 obj\n<< /Type /Pages /Count ${pages.length} /Kids [ ${pageRefs} ] >>\nendobj\n`)

  const pageWidthPt = '595.28'
  const pageHeightPt = '841.89'

  pages.forEach((page, index) => {
    const pageObj = 3 + index * 3
    const contentObj = pageObj + 1
    const imageObj = pageObj + 2
    const contentStream = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im1 Do\nQ\n`
    const contentBytes = encoder.encode(contentStream)

    offsets[pageObj] = length
    pushText(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${pageWidthPt} ${pageHeightPt} ] /Resources << /XObject << /Im1 ${imageObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`,
    )

    offsets[contentObj] = length
    pushText(`${contentObj} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`)
    pushBytes(contentBytes)
    pushText('endstream\nendobj\n')

    offsets[imageObj] = length
    pushText(
      `${imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`,
    )
    pushBytes(page.jpegBytes)
    pushText('\nendstream\nendobj\n')
  })

  const totalObjects = 2 + pages.length * 3
  const xrefOffset = length
  pushText(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`)
  for (let id = 1; id <= totalObjects; id++) {
    const off = String(offsets[id] ?? 0).padStart(10, '0')
    pushText(`${off} 00000 n \n`)
  }
  pushText(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  return concatByteChunks(chunks)
}

const buildFallbackAsciiPdf = (doc: CatalogDocumentModel): Uint8Array => {
  const encoder = new TextEncoder()
  const safeAscii = (text: string) =>
    text
      .replace(/[^\x20-\x7E]/g, '?')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
  const summaryLines = [
    `Yuheng Interface Catalog (${doc.totalOperations} operations)`,
    `Generated At: ${doc.generatedAt}`,
    ...doc.applications.flatMap((app) =>
      app.operations.slice(0, 25).map((op) => `${op.endpointLabel} [${op.operationKey}]`),
    ),
  ]
  const streamBody = summaryLines
    .slice(0, 35)
    .map((line, idx) => `BT /F1 10 Tf 40 ${790 - idx * 20} Td (${safeAscii(line)}) Tj ET`)
    .join('\n')
  const streamBytes = encoder.encode(streamBody)
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Count 1 /Kids [ 3 0 R ] >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 595.28 841.89 ] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of objects) {
    offsets.push(pdf.length)
    pdf += obj
  }
  const xrefStart = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  return encoder.encode(pdf)
}

const dataUrlToBytes = (dataUrl: string): Uint8Array => {
  const commaIdx = dataUrl.indexOf(',')
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

const SANS_STACK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif'
const MONO_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "PingFang SC", monospace'

const wrapTextLines = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] => {
  const rawParagraphs = (text || '—').split(/\r?\n/)
  const lines: string[] = []
  for (const paragraph of rawParagraphs) {
    if (!paragraph) {
      lines.push('')
      continue
    }
    let current = ''
    for (const ch of paragraph) {
      const candidate = current + ch
      if (current.length > 0 && ctx.measureText(candidate).width > maxWidth) {
        lines.push(current)
        current = ch
      } else {
        current = candidate
      }
    }
    if (current) lines.push(current)
  }
  return lines.length > 0 ? lines : ['—']
}

export const generateCatalogPdfBlob = async (doc: CatalogDocumentModel): Promise<Blob> => {
  if (typeof document === 'undefined') {
    const fallback = buildFallbackAsciiPdf(doc)
    return new Blob([fallback.buffer as ArrayBuffer], { type: 'application/pdf' })
  }
  const probeCanvas = document.createElement('canvas')
  let probeCtx: CanvasRenderingContext2D | null
  try {
    probeCtx = probeCanvas.getContext('2d')
  } catch {
    probeCtx = null
  }
  if (!probeCtx) {
    const fallback = buildFallbackAsciiPdf(doc)
    return new Blob([fallback.buffer as ArrayBuffer], { type: 'application/pdf' })
  }

  const PAGE_W = 1240
  const PAGE_H = 1754
  const MARGIN_X = 72
  const CONTENT_W = PAGE_W - MARGIN_X * 2
  const TOP_Y = 72
  const BOTTOM_Y = PAGE_H - 92

  const canvases: HTMLCanvasElement[] = []
  let currentCanvas = document.createElement('canvas')
  let ctx!: CanvasRenderingContext2D
  let cursorY = TOP_Y

  const startNewPage = () => {
    currentCanvas = document.createElement('canvas')
    currentCanvas.width = PAGE_W
    currentCanvas.height = PAGE_H
    const context = currentCanvas.getContext('2d')!
    context.fillStyle = '#FFFFFF'
    context.fillRect(0, 0, PAGE_W, PAGE_H)
    context.textBaseline = 'top'
    canvases.push(currentCanvas)
    ctx = context
    cursorY = TOP_Y
  }

  const ensureSpace = (neededHeight: number, onAfterBreak?: () => void) => {
    if (cursorY + neededHeight > BOTTOM_Y) {
      startNewPage()
      onAfterBreak?.()
    }
  }

  type PdfTableColumn = {
    title: string
    width: number
    mono?: boolean
    alignCenter?: boolean
  }

  const drawTableRow = (
    cols: readonly PdfTableColumn[],
    cells: readonly string[],
    opts: { header?: boolean; headerFill?: string } = {},
  ) => {
    const fontSize = opts.header ? 19 : 18
    const lineHeight = 26
    const padX = 12
    const padY = 10

    const wrappedPerCol = cols.map((col, idx) => {
      ctx.font = `${opts.header ? '600' : '400'} ${fontSize}px ${col.mono && !opts.header ? MONO_STACK : SANS_STACK}`
      return wrapTextLines(ctx, cells[idx] ?? '—', col.width - padX * 2)
    })
    const maxLines = Math.max(1, ...wrappedPerCol.map((lines) => lines.length))
    const rowHeight = maxLines * lineHeight + padY * 2

    let x = MARGIN_X
    cols.forEach((col, idx) => {
      ctx.fillStyle = opts.header ? (opts.headerFill ?? '#EFF6FF') : '#FFFFFF'
      ctx.fillRect(x, cursorY, col.width, rowHeight)
      ctx.strokeStyle = '#CBD5E1'
      ctx.lineWidth = 1
      ctx.strokeRect(x, cursorY, col.width, rowHeight)

      ctx.font = `${opts.header ? '600' : '400'} ${fontSize}px ${col.mono && !opts.header ? MONO_STACK : SANS_STACK}`
      ctx.fillStyle = opts.header ? '#1E3A8A' : '#1E293B'
      const lines = wrappedPerCol[idx]!
      lines.forEach((line, lineIdx) => {
        const lineY = cursorY + padY + lineIdx * lineHeight
        if (col.alignCenter) {
          const measured = ctx.measureText(line).width
          ctx.fillText(line, x + Math.max(padX, (col.width - measured) / 2), lineY)
        } else {
          ctx.fillText(line, x + padX, lineY)
        }
      })
      x += col.width
    })
    cursorY += rowHeight
  }

  const measureRowHeight = (
    cols: readonly PdfTableColumn[],
    cells: readonly string[],
    header = false,
  ): number => {
    const fontSize = header ? 19 : 18
    const lineHeight = 26
    const padX = 12
    const padY = 10
    let maxLines = 1
    cols.forEach((col, idx) => {
      ctx.font = `${header ? '600' : '400'} ${fontSize}px ${col.mono && !header ? MONO_STACK : SANS_STACK}`
      const lines = wrapTextLines(ctx, cells[idx] ?? '—', col.width - padX * 2)
      if (lines.length > maxLines) maxLines = lines.length
    })
    return maxLines * lineHeight + padY * 2
  }

  const drawPaginatedTable = (
    cols: readonly PdfTableColumn[],
    rows: ReadonlyArray<readonly string[]>,
    headerFill = '#EFF6FF',
  ) => {
    const headerCells = cols.map((c) => c.title)
    const headerH = measureRowHeight(cols, headerCells, true)
    const firstRowH = rows.length > 0 ? measureRowHeight(cols, rows[0]!, false) : 0
    ensureSpace(Math.min(BOTTOM_Y - TOP_Y, headerH + firstRowH))
    drawTableRow(cols, headerCells, { header: true, headerFill })

    for (const row of rows) {
      const h = measureRowHeight(cols, row, false)
      if (cursorY + h > BOTTOM_Y && h <= BOTTOM_Y - TOP_Y - headerH) {
        startNewPage()
        drawTableRow(cols, headerCells, { header: true, headerFill })
      } else if (cursorY + 60 > BOTTOM_Y) {
        startNewPage()
        drawTableRow(cols, headerCells, { header: true, headerFill })
      }
      drawTableRow(cols, row, { header: false })
    }
  }

  startNewPage()

  // Title Banner
  ctx.fillStyle = '#0F172A'
  ctx.font = `700 38px ${SANS_STACK}`
  ctx.fillText(doc.title, MARGIN_X, cursorY)
  cursorY += 54

  ctx.fillStyle = '#475569'
  ctx.font = `400 20px ${SANS_STACK}`
  const metaSummary = `导出时间 (UTC)：${doc.generatedAt}   |   筛选范围：${doc.filterSummary}   |   共 ${doc.totalApplications} 个应用 / ${doc.totalOperations} 个接口`
  for (const line of wrapTextLines(ctx, metaSummary, CONTENT_W)) {
    ctx.fillText(line, MARGIN_X, cursorY)
    cursorY += 28
  }
  cursorY += 12
  ctx.strokeStyle = '#CBD5E1'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(MARGIN_X, cursorY)
  ctx.lineTo(MARGIN_X + CONTENT_W, cursorY)
  ctx.stroke()
  cursorY += 24

  let renderedOps = 0
  for (let appIndex = 0; appIndex < doc.applications.length; appIndex++) {
    const app = doc.applications[appIndex]!
    ensureSpace(120)
    ctx.fillStyle = '#EFF6FF'
    ctx.fillRect(MARGIN_X, cursorY, CONTENT_W, 48)
    ctx.fillStyle = '#1D4ED8'
    ctx.fillRect(MARGIN_X, cursorY, 6, 48)
    ctx.font = `700 25px ${SANS_STACK}`
    ctx.fillStyle = '#1E3A8A'
    ctx.fillText(`${appIndex + 1}. ${app.title}`, MARGIN_X + 18, cursorY + 11)
    cursorY += 66

    for (let opIndex = 0; opIndex < app.operations.length; opIndex++) {
      const op = app.operations[opIndex]!
      ensureSpace(190)

      // Endpoint Heading
      ctx.font = `700 23px ${MONO_STACK}`
      const endpointText = `${appIndex + 1}.${opIndex + 1} [${op.httpMethod}] ${op.urlPath}`
      const endpointLines = wrapTextLines(ctx, endpointText, CONTENT_W)
      ctx.fillStyle = '#0F172A'
      for (const line of endpointLines) {
        ctx.fillText(line, MARGIN_X, cursorY)
        cursorY += 32
      }
      cursorY += 6

      const metaCols: PdfTableColumn[] = [
        { title: '属性', width: 230 },
        { title: '内容', width: CONTENT_W - 230, mono: true },
      ]
      const metaRows: string[][] = [
        ['请求方式 & URL', `${op.httpMethod} ${op.urlPath}`],
        ['Operation Key', op.operationKey],
        ['接口摘要', op.summary],
        ['三级目录', op.hierarchyLabel],
        ['协议 / 来源 / 可见性', `${op.protocol} · ${op.sourceType} · ${op.externalLabel} · ${op.lifecycleStatus}`],
        ['Content-Type / 服务', `入参 ${op.consumes} · 出参 ${op.produces} · 服务 ${op.providerService}`],
      ]
      for (const row of metaRows) {
        const h = measureRowHeight(metaCols, row, false)
        ensureSpace(h)
        drawTableRow(metaCols, row, { header: false })
      }
      cursorY += 16

      // Input Params
      ensureSpace(80)
      ctx.font = `700 20px ${SANS_STACK}`
      ctx.fillStyle = '#1E293B'
      ctx.fillText('入参说明', MARGIN_X, cursorY)
      cursorY += 30
      if (op.inputParams.length === 0) {
        ctx.font = `400 18px ${SANS_STACK}`
        ctx.fillStyle = '#64748B'
        ctx.fillText('无入参', MARGIN_X + 8, cursorY)
        cursorY += 32
      } else {
        const inputCols: PdfTableColumn[] = [
          { title: '参数名 / 路径', width: 270, mono: true },
          { title: '位置', width: 170 },
          { title: '类型', width: 200, mono: true },
          { title: '必填', width: 80, alignCenter: true },
          { title: '说明与约束', width: CONTENT_W - 720 },
        ]
        drawPaginatedTable(
          inputCols,
          op.inputParams.map((p) => [
            p.path,
            p.location,
            p.type,
            p.required ? '是' : '否',
            p.description,
          ]),
        )
        cursorY += 14
      }

      // Output Params
      ensureSpace(80)
      ctx.font = `700 20px ${SANS_STACK}`
      ctx.fillStyle = '#1E293B'
      ctx.fillText('出参说明', MARGIN_X, cursorY)
      cursorY += 30
      if (op.outputParams.length === 0) {
        ctx.font = `400 18px ${SANS_STACK}`
        ctx.fillStyle = '#64748B'
        ctx.fillText('无返回体', MARGIN_X + 8, cursorY)
        cursorY += 32
      } else {
        const outputCols: PdfTableColumn[] = [
          { title: '字段名 / 路径', width: 310, mono: true },
          { title: '类型', width: 240, mono: true },
          { title: '必填', width: 80, alignCenter: true },
          { title: '说明与约束', width: CONTENT_W - 630 },
        ]
        drawPaginatedTable(
          outputCols,
          op.outputParams.map((p) => [
            p.path,
            p.type,
            p.required ? '是' : '否',
            p.description,
          ]),
        )
        cursorY += 14
      }

      if (op.errorResponses.length > 0) {
        ensureSpace(80)
        ctx.font = `700 20px ${SANS_STACK}`
        ctx.fillStyle = '#1E293B'
        ctx.fillText('错误响应', MARGIN_X, cursorY)
        cursorY += 30
        const errCols: PdfTableColumn[] = [
          { title: '状态码', width: 160, mono: true, alignCenter: true },
          { title: '说明', width: CONTENT_W - 160 },
        ]
        drawPaginatedTable(
          errCols,
          op.errorResponses.map((e) => [e.status, e.description]),
          '#FEF2F2',
        )
        cursorY += 14
      }

      cursorY += 22
      renderedOps += 1
      if (renderedOps % 15 === 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0)
        })
      }
    }
  }

  // Stamp footers ("第 X / N 页") and encode each canvas to JPEG
  const totalPages = canvases.length
  const pdfPages: PdfJpegPage[] = []
  for (let i = 0; i < totalPages; i++) {
    const pageCanvas = canvases[i]!
    const pCtx = pageCanvas.getContext('2d')!
    pCtx.strokeStyle = '#E2E8F0'
    pCtx.lineWidth = 1
    pCtx.beginPath()
    pCtx.moveTo(MARGIN_X, PAGE_H - 64)
    pCtx.lineTo(MARGIN_X + CONTENT_W, PAGE_H - 64)
    pCtx.stroke()

    pCtx.font = `400 17px ${SANS_STACK}`
    pCtx.fillStyle = '#64748B'
    pCtx.fillText(`${doc.title}`, MARGIN_X, PAGE_H - 48)
    const pageLabel = `第 ${i + 1} / ${totalPages} 页`
    const labelW = pCtx.measureText(pageLabel).width
    pCtx.fillText(pageLabel, MARGIN_X + CONTENT_W - labelW, PAGE_H - 48)

    const dataUrl = pageCanvas.toDataURL('image/jpeg', 0.9)
    if (!dataUrl.startsWith('data:image/jpeg')) {
      const fallback = buildFallbackAsciiPdf(doc)
      return new Blob([fallback.buffer as ArrayBuffer], { type: 'application/pdf' })
    }
    pdfPages.push({
      widthPx: PAGE_W,
      heightPx: PAGE_H,
      jpegBytes: dataUrlToBytes(dataUrl),
    })
  }

  const pdfBytes = assembleJpegPagesToPdf(pdfPages)
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
}

export const triggerBlobDownload = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob)
  const anchor = window.document.createElement('a')
  anchor.href = url
  anchor.download = filename
  window.document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}

export const exportCatalogDocumentFile = async (
  entries: readonly CatalogExportOperation[],
  format: CatalogDocFormat,
  options: {
    filenamePrefix?: string
    title?: string
    filterSummary?: string
  } = {},
): Promise<{ filename: string; count: number }> => {
  const doc = buildCatalogDocumentModel(entries, {
    title: options.title,
    filterSummary: options.filterSummary,
  })
  const stamp = doc.generatedAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-')
  const prefix = options.filenamePrefix ?? 'yuheng-interface-catalog'

  if (format === 'markdown') {
    const markdown = renderCatalogMarkdown(doc)
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const filename = `${prefix}-${stamp}.md`
    triggerBlobDownload(blob, filename)
    return { filename, count: entries.length }
  }
  if (format === 'docx') {
    const blob = generateCatalogDocxBlob(doc)
    const filename = `${prefix}-${stamp}.docx`
    triggerBlobDownload(blob, filename)
    return { filename, count: entries.length }
  }
  const blob = await generateCatalogPdfBlob(doc)
  const filename = `${prefix}-${stamp}.pdf`
  triggerBlobDownload(blob, filename)
  return { filename, count: entries.length }
}
