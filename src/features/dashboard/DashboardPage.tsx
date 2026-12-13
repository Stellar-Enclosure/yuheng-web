import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Button, Input, Space, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { GatewayGroup } from '../../api/types'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { StatusTag } from '../../components/StatusTag'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'

export const DashboardPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = readScopeSearchParams(searchParams, ['namespace', 'env'])
  const [draftKeyword, setDraftKeyword] = useState('')
  const [keyword, setKeyword] = useState('')
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const query = useQuery({
    queryKey: ['yuheng-groups'],
    queryFn: ({ signal }) => gatewayApi.groups(signal),
  })

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['namespace', 'env'],
    value: filter,
    onChange: (value) => {
      setPageNo(1)
      setSearchParams(writeScopeSearchParams(searchParams, value, ['namespace', 'env']))
    },
  })

  const groups = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    return (query.data ?? []).filter((group) =>
      (!filter.namespace || group.namespace === filter.namespace)
        && (!filter.env || group.env === filter.env)
        && (!needle || `${group.displayName} ${group.gatewayGroupCode} ${group.namespace} ${group.env}`.toLowerCase().includes(needle)),
    )
  }, [filter.env, filter.namespace, keyword, query.data])

  const pagedGroups = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return groups.slice(start, start + pageSize)
  }, [groups, pageNo, pageSize])

  const groupPath = (group: GatewayGroup) => `/yuheng-groups/${encodeURIComponent(group.id)}`

  return (
    <section
      style={{
        flex: '1 1 0%',
        width: '100%',
        height: '100%',
        minHeight: 0,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {!embedded && (
        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 12, flex: '0 0 auto' }}>
          接入总览
        </Typography.Title>
      )}
      {scopeFilter.errorAlert}
      <WorkspaceList
        ariaLabel="接入总览"
        preserveTableOnEmpty
        search={{
          onSearch: () => {
            setKeyword(draftKeyword.trim())
            setPageNo(1)
          },
          onReset: () => {
            setDraftKeyword('')
            setKeyword('')
            setPageNo(1)
            setSearchParams(writeScopeSearchParams(searchParams, {}, ['namespace', 'env']))
          },
          loading: query.isFetching,
          items: [
            ...scopeFilter.items,
            <Input
              key="keyword"
              allowClear
              placeholder="搜索接入分组"
              aria-label="搜索接入分组"
              value={draftKeyword}
              onChange={(event) => {
                const value = event.target.value
                setDraftKeyword(value)
                if (!value) {
                  setKeyword('')
                  setPageNo(1)
                }
              }}
            />,
          ],
        }}
        actions={(
          <Space wrap>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              刷新
            </Button>
          </Space>
        )}
        pageState={{
          loading: query.isLoading,
          error: query.error ?? null,
          empty: false,
          onRetry: () => void query.refetch(),
        }}
        pagination={{
          mode: 'page',
          current: pageNo,
          pageSize,
          total: groups.length,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          onChange: (nextPage, nextSize) => {
            if (nextSize !== pageSize) {
              setPageSize(nextSize)
              setPageNo(1)
            } else {
              setPageNo(nextPage)
            }
          },
        }}
        table={(
          <WorkspaceTable<GatewayGroup>
            rowKey="id"
            loading={query.isLoading}
            locale={{ emptyText: '暂无接入分组' }}
            dataSource={pagedGroups}
            columns={[
              {
                title: '接入分组',
                dataIndex: 'displayName',
                fieldType: 'text',
                width: 220,
                render: (_, group) => <Link to={`${groupPath(group)}/overview`}>{group.displayName}</Link>,
              },
              { title: '环境', dataIndex: 'env', fieldType: 'enum', width: 120 },
              { title: '命名空间', dataIndex: 'namespace', fieldType: 'text', width: 160 },
              {
                title: '草稿启用状态',
                dataIndex: 'enabled',
                fieldType: 'enum',
                width: 130,
                filterOptions: [
                  { value: true, label: '启用' },
                  { value: false, label: '停用' },
                ],
                render: (_, group) => <StatusTag status={group.enabled ? 'ACTIVE' : 'DISABLED'} />,
              },
              {
                title: '操作',
                key: 'actions',
                isAction: true,
                width: 160,
                render: (_, group) => (
                  <Link to={`${groupPath(group)}/releases`}>查看发布与观测</Link>
                ),
              },
            ]}
          />
        )}
      />
    </section>
  )
}
