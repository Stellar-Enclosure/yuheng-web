import {Button, Result} from 'antd'
import {useEffect, useState} from 'react'
import {Link, useNavigate, useParams} from 'react-router-dom'
import {workspaceOAuth} from './authTransport'

export function OAuthCallbackPage({popup = false}: {readonly popup?: boolean}) {
  const [url] = useState(() => window.location.href)
  const [status, setStatus] = useState<'pending' | 'done' | 'failed'>('pending')
  const navigate = useNavigate()
  useEffect(() => {
    let active = true
    void workspaceOAuth.completeCallback(url, popup).then(returnTo => {
      if (!active) return
      if (returnTo) void navigate(returnTo, {replace: true})
      else setStatus('done')
    }, () => {if (active) setStatus('failed')})
    return () => {active = false}
  }, [url, popup, navigate])
  const title = status === 'failed' ? '统一身份回调失败' : status === 'done' ? '授权完成，可以关闭此窗口' : '正在完成统一身份授权'
  return <Result status={status === 'failed' ? 'error' : 'info'} title={title}
    extra={status === 'failed' && !popup ? <Link to="/login">返回玉衡</Link> : undefined} />
}

export function StandaloneAuthorizationPage() {
  const {registrationId = ''} = useParams()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const start = async () => {
    setFailed(false)
    setPending(true)
    try { await workspaceOAuth.loginStandalone(registrationId) }
    catch { setFailed(true) }
    finally { setPending(false) }
  }
  return <Result status={failed ? 'error' : 'info'} title={failed ? '统一身份登录失败' : '登录玉衡管理端'}
    extra={<Button type="primary" loading={pending} onClick={() => void start()}>使用统一身份登录</Button>} />
}
