import { site } from '../kiem.config.json'

const pages = [
  { href: '/', label: 'Home', title: 'Field notebook', noindex: false },
  { href: '/notes/', label: 'Notes', title: 'The first seedlings', noindex: true },
] as const

export function page(href: typeof pages[number]['href']) {
  const page = pages.find(item => item.href === href)!
  return {
    ...page,
    canonical: new URL(href, site).href,
    links: pages.map(item => ({ ...item, current: item === page ? 'page' : null })),
  }
}
