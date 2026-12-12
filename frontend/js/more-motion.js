// More motion: parallax, particles, tilt, reveal stagger, count-up.
// Progressive enhancement only; respects prefers-reduced-motion.
(function(){'use strict';
var reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
if(reduced)return;
var fine=matchMedia('(pointer: fine)').matches;
/* particles / leaves */
function particles(host,n){if(!host||host.querySelector('.mm-particles'))return;
 var w=document.createElement('div');w.className='mm-particles';w.setAttribute('aria-hidden','true');
 for(var i=0;i<n;i++){var p=document.createElement('i');p.className='mm-p'+(i%3?'':' dot');
  var s=5+Math.random()*9;p.style.width=s+'px';p.style.height=s+'px';
  p.style.left=(Math.random()*100)+'%';p.style.setProperty('--mm-dx',((Math.random()*90)-45)+'px');
  p.style.animationDuration=(9+Math.random()*10)+'s';p.style.animationDelay=(-Math.random()*14)+'s';
  w.appendChild(p);}
 host.appendChild(w);}
particles(document.querySelector('.hero'),18);
particles(document.querySelector('.quote-band'),12);
/* parallax on scroll (rAF-throttled) */
var hero=document.querySelector('.hero'),quote=document.querySelector('.quote-band'),ticking=false;
function parallax(){if(ticking)return;ticking=true;requestAnimationFrame(function(){ticking=false;
 var vh=innerHeight;
 if(hero){var r=hero.getBoundingClientRect();if(r.bottom>0&&r.top<vh){
  hero.style.setProperty('--mm-py',((r.top)*-0.08).toFixed(1)+'px');
  hero.style.setProperty('--mm-cy',((r.top)*-0.03).toFixed(1)+'px');}}
 if(quote){var q=quote.getBoundingClientRect();if(q.bottom>0&&q.top<vh){
  quote.style.setProperty('--mm-qy',(((q.top+q.height/2)-vh/2)*-0.05).toFixed(1)+'px');}}
});}
addEventListener('scroll',parallax,{passive:true});addEventListener('resize',parallax,{passive:true});parallax();
/* reveal stagger + divider draw */
if('IntersectionObserver' in window){
 var io=new IntersectionObserver(function(es){es.forEach(function(e){
  if(e.isIntersecting){e.target.classList.add('mm-in');io.unobserve(e.target);}});},
  {threshold:.1,rootMargin:'0px 0px -6% 0px'});
 var SEL='.service-card,.home-stat,.quote-band blockquote,.home-services .eyebrow,.home-services h2,.chip-bar';
 function watch(root){(root.querySelectorAll?root.querySelectorAll(SEL):[]).forEach(function(el,i){
   if(el.dataset.mm)return;el.dataset.mm='1';
   el.classList.add('mm-reveal',i%3===1?'mm-left':i%3===2?'mm-right':'');
   el.style.setProperty('--mm-delay',((i%4)*90)+'ms');io.observe(el);});
  document.querySelectorAll('.section-head,.home-services h2').forEach(function(el){
   if(!el.dataset.mmDiv){el.dataset.mmDiv='1';el.classList.add('mm-divider');io.observe(el);}});}
 watch(document);
 new MutationObserver(function(){watch(document);}).observe(document.body,{childList:true,subtree:true});
}
/* card tilt (fine pointers only, delegated) */
if(fine){var cur=null;
 document.addEventListener('pointermove',function(e){
  var card=e.target.closest?e.target.closest('.book,.service-card'):null;
  if(cur&&cur!==card){cur.style.setProperty('--mm-rx','0deg');cur.style.setProperty('--mm-ry','0deg');cur=null;}
  if(!card)return;cur=card;var r=card.getBoundingClientRect();
  var x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;
  card.style.setProperty('--mm-ry',(x*7).toFixed(2)+'deg');
  card.style.setProperty('--mm-rx',(-y*6).toFixed(2)+'deg');},{passive:true});
 document.addEventListener('pointerleave',function(){
  if(cur){cur.style.setProperty('--mm-rx','0deg');cur.style.setProperty('--mm-ry','0deg');cur=null;}},{passive:true});
}
/* stats count-up when scrolled into view (handles late API numbers) */
var stats=[].slice.call(document.querySelectorAll('.home-stat'));
function countUp(box){var el=box.querySelector('strong');if(!el||box.dataset.mmCounted)return;
 var m=(el.textContent||'').trim().match(/^([\d,]+)$/);if(!m)return;
 var target=parseInt(m[1].replace(/,/g,''),10);if(!target)return;
 box.dataset.mmCounted='1';var start=performance.now(),dur=1300;
 (function frame(now){var t=Math.min((now-start)/dur,1),e=1-Math.pow(1-t,3);
  el.textContent=Math.round(target*e).toLocaleString('en-US');
  if(t<1)requestAnimationFrame(frame);
  else{el.textContent=target.toLocaleString('en-US');box.classList.add('mm-counted');}})(start);}
if('IntersectionObserver' in window&&stats.length){
 var visible=false;
 new IntersectionObserver(function(es){es.forEach(function(e){
  if(e.isIntersecting){visible=true;stats.forEach(countUp);}});},{threshold:.35})
  .observe(document.querySelector('.home-stats')||stats[0]);
 new MutationObserver(function(){if(visible)stats.forEach(countUp);})
  .observe(document.querySelector('.home-stats')||document.body,{childList:true,subtree:true,characterData:true});
}
/* smooth in-page anchors (skip hash-router #/ routes) */
document.addEventListener('click',function(e){
 var a=e.target.closest?e.target.closest('a[href^="#"]'):null;if(!a)return;
 var id=a.getAttribute('href');if(id.length<2||id.charAt(1)==='/')return;
 var t=document.getElementById(id.slice(1));if(!t)return;
 e.preventDefault();t.scrollIntoView({behavior:'smooth',block:'start'});});
})();
