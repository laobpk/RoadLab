// Keep a useful message visible even on browsers without WebGL2.
import('./main.js').then(({boot})=>boot()).catch(error=>{
 console.error(error);
 document.querySelector('#loading span').textContent='加载失败，请使用最新版 Edge 或 Chrome，开启硬件加速后重试。'+error.message;
});
