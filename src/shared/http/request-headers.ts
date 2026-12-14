export const requestHeaders = (req: { headers?: HeadersInit }) =>
  req.headers instanceof Headers ? req.headers : new Headers(req.headers)
