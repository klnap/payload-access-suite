export type AuthHttpMethod = 'GET' | 'POST'

export type AuthRouteRule = {
  method: AuthHttpMethod
  path: string
}
