import {Result, Spin} from 'antd'
import {Navigate, useLocation} from 'react-router-dom'
import type {PropsWithChildren} from 'react'
import {useAuth} from './AuthContext'
import {LoginPage} from './LoginPage'
import {workspaceAuth} from './authTransport'
import {workspaceLoginPath} from './workspaceResource'
import {type Capability, useCapability} from '../app/capabilities'

export const RequireAuth = ({ children }: PropsWithChildren) => {
  const auth = useAuth()
  const location = useLocation()
  if (auth.loading) return <div role="status" aria-live="polite" style={{padding: 24}}><Spin description="校验登录态" /></div>
  if (!auth.authorization) {
    if (workspaceAuth[auth.workspace].isEmbedded()) return <LoginPage />
    return <Navigate replace to={workspaceLoginPath(auth.workspace)} state={{ from: location.pathname }} />
  }
  return children
}

export const RequireCapability = ({
  capability,
  children,
}: PropsWithChildren<{ capability: Capability }>) => {
  const allowed = useCapability(capability)
  if (!allowed) {
    return (
      <Result
        status="403"
        title="403"
        subTitle={`当前账号缺少 ${capability} 能力`}
      />
    )
  }
  return children
}
