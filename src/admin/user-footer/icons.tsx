'use client'

import type { FooterIconName } from '../footer/types'

export function AccountIcon() {
  return (
    <svg
      aria-hidden
      className='icon icon--account'
      height='1em'
      viewBox='0 0 24 24'
      width='1em'
      xmlns='http://www.w3.org/2000/svg'
    >
      <path d='M0 0h24v24H0z' fill='none' />
      <path
        d='M19.652 19.405c.552-.115.882-.693.607-1.187c-.606-1.087-1.56-2.043-2.78-2.771C15.907 14.509 13.98 14 12 14s-3.907.508-5.479 1.447c-1.22.728-2.174 1.684-2.78 2.771c-.275.494.055 1.072.607 1.187a37.5 37.5 0 0 0 15.303 0'
        fill='currentColor'
      />
      <circle cx='12' cy='8' fill='currentColor' r='5' />
    </svg>
  )
}

export function LogoutIcon() {
  return (
    <svg
      aria-hidden
      className='icon icon--logout'
      fill='none'
      height='18'
      viewBox='0 0 15 15'
      width='18'
      xmlns='http://www.w3.org/2000/svg'
    >
      <path
        d='M8.167 1.944h3.11c.983 0 1.779.796 1.779 1.778v7.556c0 .982-.796 1.777-1.778 1.777H8.167M5.056 4.389l-3.112 3.11 3.112 3.112M1.944 7.5h6.667'
        stroke='currentColor'
        strokeLinecap='round'
        strokeLinejoin='round'
        strokeWidth='1.5'
      />
    </svg>
  )
}

/** Plugin-provided icons for custom footer links and actions. */
export function FooterIcon({ name }: { readonly name: FooterIconName }) {
  if (name === 'external') {
    return (
      <svg
        aria-hidden
        className='icon icon--external'
        fill='none'
        height='1em'
        viewBox='0 0 24 24'
        width='1em'
        xmlns='http://www.w3.org/2000/svg'
      >
        <path
          d='M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'
          stroke='currentColor'
          strokeLinecap='round'
          strokeLinejoin='round'
          strokeWidth='1.5'
        />
      </svg>
    )
  }
  return (
    <svg
      aria-hidden
      className='icon icon--life-buoy'
      fill='none'
      height='1em'
      viewBox='0 0 24 24'
      width='1em'
      xmlns='http://www.w3.org/2000/svg'
    >
      <circle cx='12' cy='12' r='9' stroke='currentColor' strokeWidth='1.5' />
      <circle cx='12' cy='12' r='4' stroke='currentColor' strokeWidth='1.5' />
      <path
        d='M5.6 5.6l3.3 3.3M15.1 15.1l3.3 3.3M18.4 5.6l-3.3 3.3M8.9 15.1l-3.3 3.3'
        stroke='currentColor'
        strokeLinecap='round'
        strokeWidth='1.5'
      />
    </svg>
  )
}
