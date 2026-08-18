// يضبط الثيم قبل الرسم لتجنّب الوميض. يقرأ من localStorage أو تفضيل النظام.
export function ThemeScript() {
  const code = `(function(){try{var t=localStorage.getItem('ft-theme');var d=t==='dark'||((!t||t==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}
