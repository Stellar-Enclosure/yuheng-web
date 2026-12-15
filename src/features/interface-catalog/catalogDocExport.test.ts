import { describe, expect, it } from 'vitest'
import type { CatalogExportOperation } from '../../api/types'
import {
  assembleJpegPagesToPdf,
  buildCatalogDocumentModel,
  generateCatalogDocxBytes,
  generateCatalogPdfBlob,
  renderCatalogMarkdown,
} from './catalogDocExport'

const exportFixture: CatalogExportOperation[] = [
  {
    item: {
      id: '501',
      applicationId: '101',
      bizCode: 'xingyuan',
      applicationCode: 'yuheng-admin',
      applicationDisplayName: '玉衡网关管理服务',
      env: 'test',
      namespace: 'ziwei-test',
      businessCode: 'xingyuan',
      businessName: '平台治理域',
      entityCode: 'yuheng-admin',
      entityName: 'Gateway Admin 管理实体域',
      interfaceGroupId: '401',
      interfaceGroupCode: 'yuheng-admin',
      interfaceGroupName: 'GatewayCatalogController',
      sourceType: 'OPENAPI31',
      protocol: 'HTTP',
      operationKey: 'yuheng-admin:http:GET:/api/v1/yuheng/admin/catalog',
      methodIdentity: 'GET /api/v1/yuheng/admin/catalog',
      externalAccessible: true,
      lifecycleStatus: 'ACTIVE',
      revision: 1,
    },
    providerServiceIdentity: {
      serviceName: 'yuheng-admin:8080',
    },
    definition: {
      id: '901',
      operationId: '501',
      definitionVersion: 1,
      definitionSha256: 'abc123',
      summary: '分页查询接口目录操作列表',
      tags: ['yuheng-admin'],
      requestSchema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        'x-egon-schema-model': 'yuheng-operation-request/v2',
        type: 'object',
        properties: {
          query: {
            type: 'object',
            description: '查询参数',
            properties: {
              applicationIds: {
                type: 'array',
                items: { type: 'string' },
                description: '多选应用 ID 列表',
              },
              keyword: {
                type: 'string',
                description: '搜索关键字',
              },
              page: {
                type: 'integer',
                default: 1,
                minimum: 1,
              },
            },
            required: ['page'],
          },
        },
        required: ['query'],
      },
      responseSchema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        'x-egon-schema-model': 'yuheng-operation-response/v2',
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { $ref: '#/$defs/GatewayCatalogOperationVO' },
            description: '分页接口列表',
          },
          total: {
            type: 'integer',
            format: 'int64',
            description: '总条数',
          },
        },
        required: ['items', 'total'],
        $defs: {
          GatewayCatalogOperationVO: {
            type: 'object',
            properties: {
              id: { type: 'string', description: '操作 ID' },
              methodIdentity: { type: 'string', description: '方法与路径标识' },
            },
            required: ['id', 'methodIdentity'],
          },
        },
      },
      errorSchema: [
        {
          status: '401',
          description: '未认证或令牌失效',
        },
        {
          status: '403',
          description: '缺少 yuheng:read 权限',
        },
      ],
      attributes: {
        httpMethod: 'GET',
        path: '/api/v1/yuheng/admin/catalog',
        consumes: [],
        produces: ['application/json'],
      },
      externalAccessible: true,
      createdAt: '2026-12-15T08:00:00Z',
      createdBy: 'system',
    },
  },
]

describe('catalogDocExport (Markdown, Word .docx, and PDF .pdf)', () => {
  it('extracts URL, input parameters (with Path/Query/Body locations), output parameters (with $ref expansion), and error responses into Markdown', () => {
    const model = buildCatalogDocumentModel(exportFixture, {
      filterSummary: '应用=yuheng-admin',
      generatedAt: '2026-12-15T08:00:00Z',
    })
    expect(model.totalApplications).toBe(1)
    expect(model.totalOperations).toBe(1)
    const op = model.applications[0]!.operations[0]!
    expect(op.httpMethod).toBe('GET')
    expect(op.urlPath).toBe('/api/v1/yuheng/admin/catalog')
    expect(op.inputParams.map((p) => [p.path, p.location, p.required])).toEqual([
      ['applicationIds', 'Query (查询参数)', false],
      ['keyword', 'Query (查询参数)', false],
      ['page', 'Query (查询参数)', true],
    ])
    expect(op.outputParams.map((p) => p.path)).toEqual([
      'items',
      'items.id',
      'items.methodIdentity',
      'total',
    ])

    const md = renderCatalogMarkdown(model)
    expect(md).toContain('# 玉衡网关接口目录文档')
    expect(md).toContain('`GET /api/v1/yuheng/admin/catalog`')
    expect(md).toContain('#### 入参说明')
    expect(md).toContain('| `applicationIds` | Query (查询参数) | `array<string>` | 否 | 多选应用 ID 列表 |')
    expect(md).toContain('#### 出参说明')
    expect(md).toContain('| `items.methodIdentity` | `string` | 是 | 方法与路径标识 |')
    expect(md).toContain('#### 错误响应')
    expect(md).toContain('| `403` | 缺少 yuheng:read 权限 |')
  })

  it('builds a valid ECMA-376 OpenXML Word (.docx) ZIP archive containing [Content_Types].xml and word/document.xml with URL, 入参说明, and 出参说明', () => {
    const model = buildCatalogDocumentModel(exportFixture, {
      generatedAt: '2026-12-15T08:00:00Z',
    })
    const zipBytes = generateCatalogDocxBytes(model)
    // Verify PKZIP Local File Header signature 'PK\x03\x04'
    expect(zipBytes[0]).toBe(0x50)
    expect(zipBytes[1]).toBe(0x4b)
    expect(zipBytes[2]).toBe(0x03)
    expect(zipBytes[3]).toBe(0x04)
    // Verify End of Central Directory signature 'PK\x05\x06' at offset zipBytes.length - 22
    const eocdOffset = zipBytes.length - 22
    expect(zipBytes[eocdOffset]).toBe(0x50)
    expect(zipBytes[eocdOffset + 1]).toBe(0x4b)
    expect(zipBytes[eocdOffset + 2]).toBe(0x05)
    expect(zipBytes[eocdOffset + 3]).toBe(0x06)

    const decodedText = new TextDecoder().decode(zipBytes)
    expect(decodedText).toContain('[Content_Types].xml')
    expect(decodedText).toContain('word/document.xml')
    expect(decodedText).toContain('word/styles.xml')
    expect(decodedText).toContain('/api/v1/yuheng/admin/catalog')
    expect(decodedText).toContain('入参说明')
    expect(decodedText).toContain('applicationIds')
    expect(decodedText).toContain('出参说明')
    expect(decodedText).toContain('items.methodIdentity')
  })

  it('assembles standards-compliant %PDF-1.4 multi-page binary with DCTDecode image objects and %%EOF', async () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
    const pdfBytes = assembleJpegPagesToPdf([
      { widthPx: 1240, heightPx: 1754, jpegBytes: fakeJpeg },
      { widthPx: 1240, heightPx: 1754, jpegBytes: fakeJpeg },
    ])
    const text = new TextDecoder('latin1').decode(pdfBytes)
    expect(text.startsWith('%PDF-1.4\n')).toBe(true)
    expect(text).toContain('/Type /Pages /Count 2')
    expect(text).toContain('/Filter /DCTDecode')
    expect(text).toContain('xref\n0 9\n')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)

    const model = buildCatalogDocumentModel(exportFixture, {
      generatedAt: '2026-12-15T08:00:00Z',
    })
    const blob = await generateCatalogPdfBlob(model)
    expect(blob.type).toBe('application/pdf')
    const blobText = new TextDecoder('latin1').decode(await blob.arrayBuffer())
    expect(blobText.startsWith('%PDF-1.4')).toBe(true)
    expect(blobText.trimEnd().endsWith('%%EOF')).toBe(true)
  })
})
