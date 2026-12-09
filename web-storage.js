/* V10 Web Edition: browser storage only. No Electron or network calls. */
const kpWebPath=location.pathname.replace(/\/(?:index|legacy-recovery)\.html$/i,'/');
const kpStorage={getItem(key){return localStorage.getItem(key);},setItem(key,value){localStorage.setItem(key,value);}};
function kpAskText(message,initial=''){return Promise.resolve(window.prompt(message,initial));}
