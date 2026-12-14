export type LoginViewLabels = {
  email: string
  password: string
  title: string
  login: string
  loggingIn: string
  forgotPassword: string
  revealShow: string
  revealHide: string
  unauthorized: string
  success: string
  accessDenied: string
  otpTitle: string
  otpDescription: string
  otpCode: string
  /** Template with `__CURRENT__` and `__TOTAL__`; a string because labels cross into a client component. */
  otpDigitLabel: string
  otpVerify: string
  otpInvalid: string
  otpSendFailed: string
  otpBack: string
  otpResend: string
  otpResendWait: string
}

export type LoginTranslate = (key: string, options?: Record<string, string | number>) => string

/** Admin login copy — override via host `i18n.translations.<locale>.accessSuite.views`. */
export function getLoginViewLabels(t: LoginTranslate): LoginViewLabels {
  return {
    email: t('accessSuite:views:common:email'),
    password: t('accessSuite:views:common:password'),
    title: t('accessSuite:views:login:title'),
    login: t('accessSuite:views:login:submit'),
    loggingIn: t('accessSuite:views:login:submitting'),
    forgotPassword: t('accessSuite:views:login:forgotPassword'),
    revealShow: t('accessSuite:views:password:revealShow'),
    revealHide: t('accessSuite:views:password:revealHide'),
    unauthorized: t('accessSuite:views:common:unauthorized'),
    success: t('accessSuite:views:common:success'),
    accessDenied: t('accessSuite:views:login:accessDenied'),
    otpTitle: t('accessSuite:views:otp:title'),
    otpDescription: t('accessSuite:views:otp:description'),
    otpCode: t('accessSuite:views:otp:code'),
    otpDigitLabel: t('accessSuite:views:otp:digitLabel', {
      label: t('accessSuite:views:otp:code'),
      current: '__CURRENT__',
      total: '__TOTAL__',
    }),
    otpVerify: t('accessSuite:views:otp:verify'),
    otpInvalid: t('accessSuite:views:otp:invalid'),
    otpSendFailed: t('accessSuite:views:otp:sendFailed'),
    otpBack: t('accessSuite:views:otp:back'),
    otpResend: t('accessSuite:views:otp:resend'),
    otpResendWait: t('accessSuite:views:otp:resendWait', { seconds: '__SECONDS__' }),
  }
}
