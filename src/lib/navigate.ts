/** 在 React 组件之外跳转路由（服务层 toast 里使用） */
export function navigateTo(link: string) {
  if (/^https?:\/\//.test(link)) {
    window.open(link, '_blank', 'noopener')
    return
  }
  window.history.pushState({}, '', link)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
