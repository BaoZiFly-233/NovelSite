/**
 * 首屏阻塞主题脚本。
 * SSR 只能输出默认主题，这段脚本在浏览器首次绘制前读取 localStorage，
 * 先设置 dark class / data-theme / color-scheme，避免「先默认主题再闪回」。
 */
import { paperPreferences } from '@/lib/reader-paper'
import { colorThemes, defaultColorTheme } from '@/lib/color-themes'

export const THEME_SCRIPT = `(function(){
  function read(key){try{return JSON.parse(localStorage.getItem(key))?.state || {}}catch{return {}}}
  var state=read('zhiyuan-ui');
  var dark=state.theme==='dark'||(state.theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  var paper=(${paperPreferences.toString()})(read('zhiyuan-reader').settings);
  var root=document.documentElement;
  var shelf=location.pathname==='/shelf'||location.pathname==='/shelf/';
  if(shelf||location.pathname.startsWith('/read/')){
    try{
      var records=JSON.parse(localStorage.getItem('zhiyuan-guest-progress')||'{}')||{};
      if(shelf){
        if(Object.values(records).some(function(record){return record?.chapterId}))root.dataset.guestResume='';
      }else{
        var path=location.pathname.split('/');
        var current=records[decodeURIComponent(path[2])];
        if(current?.chapterId===decodeURIComponent(path[3])&&current.paraIndex>0)root.dataset.guestResume='';
      }
    }catch{}
  }
  var motionPreference=['system','full','off'].includes(state.motion)?state.motion:'system';
  root.dataset.motion=motionPreference==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches?'off':'full';
  root.dataset.motionPreference=motionPreference;
  root.classList.toggle('dark',dark);
  root.dataset.theme=${JSON.stringify(colorThemes.map(option => option.id))}.includes(state.colorTheme)?state.colorTheme:'${defaultColorTheme}';
  root.dataset.paper=dark?paper.nightPaper:paper.dayPaper;
  root.style.colorScheme=dark?'dark':'light';
  if(typeof state.backdrop==='number')root.style.setProperty('--backdrop-opacity',state.backdrop/100);
})();`
