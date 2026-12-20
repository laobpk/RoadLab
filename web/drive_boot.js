// This classic script runs before even the first module has been parsed.
(function () {
 'use strict';
 var screen=document.getElementById('load'),stage=document.getElementById('boot');
 var detail=document.getElementById('bootDetail'),help=document.getElementById('bootHelp');
 var modules=document.currentScript.hasAttribute('data-modules');
 var failed=false;
 help.hidden=true;
 help.querySelector('a').onclick=function(e){e.preventDefault();location.reload()};
 function problem(reason){
  if(screen.hidden||failed)return;
  failed=true;
  var msg=String(reason&&reason.message||reason||'未知错误');
  var step=stage.textContent.replace(/…$/,'');
  stage.textContent='启动未完成 · '+step;
  detail.hidden=help.hidden=false;
  detail.textContent=msg.substring(0,330);
  if(/WebGL|graphics context/i.test(msg)){
   detail.textContent+='　浏览器未能创建三维图形环境。请用独立的 Chrome 或 Edge 窗口打开。';
  }
 }
 function startupError(e){if(e.message)problem(e.error||e.message)}
 window.addEventListener('error',startupError);
 window.setTimeout(function(){
  window.removeEventListener('error',startupError);
  if(!screen.hidden&&!failed){
   detail.hidden=help.hidden=false;
   detail.textContent='启动超过 15 秒。可以继续等待或重新加载。';
  }
 },15000);
 if(!Object.hasOwn)Object.defineProperty(Object,'hasOwn',{configurable:true,writable:true,
  value:function(obj,key){return Object.prototype.hasOwnProperty.call(obj,key)}});
 if(!Array.prototype.at)Object.defineProperty(Array.prototype,'at',{configurable:true,writable:true,
  value:function(i){i=Math.trunc(Number(i))||0;return this[i<0?this.length+i:i]}});
 stage.textContent='正在载入驾驶程序…';
 if(modules){
  if(location.protocol==='file:'){
   problem('此文件是开发入口。请双击项目中的 RoadLab.cmd，或直接打开 build/RoadLab-1.5.html。');
   return;
  }
  import('./drive.js').catch(problem);
 }
}());
