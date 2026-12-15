import { useCallback, useEffect, useState } from 'react'
import { LOGIN_OTP_RESEND_SECONDS } from '../config/login-otp.config'

// Only a display deadline survives refresh. The server enforces every send.
const key = 'access-suite:otp-resend-at'

function remaining(deadline: number) {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
}

export function useOtpResend() {
  const [deadline, setDeadline] = useState(0)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    try {
      const saved = Number(sessionStorage.getItem(key))
      if (remaining(saved) > 0 && remaining(saved) <= LOGIN_OTP_RESEND_SECONDS) {
        setDeadline(saved)
        setSeconds(remaining(saved))
      }
    } catch {
      // Storage is optional, including in private browsing.
    }
  }, [])

  useEffect(() => {
    if (!deadline) return
    const update = () => {
      const left = remaining(deadline)
      setSeconds(left)
      if (!left) setDeadline(0)
    }
    const timer = window.setInterval(update, 1000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [deadline])

  const start = useCallback((delay = LOGIN_OTP_RESEND_SECONDS) => {
    const until = Date.now() + delay * 1000
    setDeadline(until)
    setSeconds(delay)
    try {
      sessionStorage.setItem(key, String(until))
    } catch {
      // Continue with the in-memory deadline.
    }
  }, [])

  return { countdown: seconds > 0 ? String(seconds) : null, start }
}
