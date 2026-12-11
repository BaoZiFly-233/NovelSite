/**
 * 首屏阻塞主题脚本。
 * SSR 只能输出默认主题，这段脚本在浏览器首次绘制前读取 localStorage，
 * 先设置 dark class / data-theme / color-scheme，避免「先默认主题再闪回」。
 */
export const THEME_SCRIPT = `(function(){try{var raw=localStorage.getItem('zhiyuan-ui');var state=raw?JSON.parse(raw).state||{}:{};var mode=state.theme||'light';var dark=mode==='dark'||(mode==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var root=document.documentElement;root.classList.toggle('dark',dark);root.dataset.theme=state.colorTheme||'sky';root.style.colorScheme=dark?'dark':'light';}catch(e){}})();`
