/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public registration JSON, scoped to the approved HTTPS deployment. */
  readonly VITE_YUHENG_OAUTH_CONFIG?: string
  readonly VITE_PERMISSION_NAMESPACE?: string
  readonly VITE_PERMISSION_ENVIRONMENT?: string
}
