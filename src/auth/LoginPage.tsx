import {Alert, Button, Card, Result, Spin, Typography} from 'antd'
import {Navigate, useLocation} from 'react-router-dom'
import {useState} from 'react'
import {useAuth} from './AuthContext'
import {workspaceAuth} from './authTransport'
import {workspaceResource} from './workspaceResource'

export const LoginPage = () => {
  const auth = useAuth()
  const location = useLocation()
  const [pending, setPending] = useState(false)
  const from: unknown = location.state?.from
  const destination = typeof from === 'string' && /^\/[A-Za-z0-9/._~-]*$/.test(from)
    && !from.startsWith('//') && !from.split('/').some(segment => segment === '.' || segment === '..')
    && from !== '/login' && workspaceResource(from) === auth.workspace
    ? from : auth.workspace === 'yaoguang' ? '/knowledge' : '/dashboard'
  if (auth.authorization && !auth.loading) return <Navigate replace to={destination} />
  const login = async () => {
    setPending(true)
    try { await auth.login(destination) } finally { setPending(false) }
  }
  if (auth.permissionExpired) return <Result status="warning" title="页面权限已过期"
    extra={<Button type="primary" onClick={() => void auth.refreshAuthorization().catch(() => undefined)}>刷新权限</Button>} />
  const grant = workspaceAuth[auth.workspace]
  if (grant.isEmbedded()) {
    if (auth.loading) return <Spin fullscreen description="正在进入应用" />
    const denied = auth.error === 'AUTHORIZATION_REJECTED' || auth.error === '当前身份无权访问此工作区'
    const expired = !auth.error || auth.error === 'AUTHORIZATION_REQUIRED'
    return <Result status={denied ? '403' : 'warning'}
      title={denied ? '当前身份无权访问' : expired ? '当前登录已失效' : '暂时无法打开应用'}
      subTitle={expired ? '请返回门户重新登录。' : undefined}
      extra={!denied && !expired && <Button onClick={() => void auth.refreshAuthorization().catch(() => undefined)}>重试</Button>} />
  }
  const standaloneUrl = grant.standaloneUrl()
  return (
    <main className="login-shell">
      <Card className="login-card">
        <Typography.Title level={2}>{auth.workspace === 'yaoguang' ? '知识库与 Wiki' : 'Yuheng Admin'}</Typography.Title>
        <Typography.Paragraph type="secondary">
          使用统一身份登录当前工作区。
        </Typography.Paragraph>
        {auth.error && <Alert type="warning" showIcon title={auth.error} />}
        <Button block type="primary" loading={auth.loading || pending} onClick={() => void login()}>
          使用统一身份登录
        </Button>
        {auth.error && <Button type="link" onClick={() => void auth.refreshAuthorization().catch(() => undefined)}>重新检查权限</Button>}
        {standaloneUrl && <Button type="link" href={standaloneUrl} target="_blank" rel="noopener">打开独立授权入口</Button>}
      </Card>
    </main>
  )
}
