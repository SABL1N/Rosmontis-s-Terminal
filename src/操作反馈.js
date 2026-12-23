'use strict';

// 两个窗口共用的说明页落款，随正文滚动。
const guideCredit=`<div class="guideCredit">
  <span class="creditMark" aria-hidden="true">
    <svg viewBox="0 0 26 21" width="22" height="18">
      <path d="M13 1C20 1 25 6.6 25 13C25 18 20 20 13 20S1 18 1 13C1 6.6 6 1 13 1Z" fill="var(--dango)" stroke="var(--dango-line)"/>
      <path d="M10 8v4.3M16 8v4.3" stroke="var(--dango-eye)" stroke-width="1.65" stroke-linecap="round"/>
    </svg>
  </span>
  <span lang="en">AncientPot × GPT</span>
  <span>共同设计与开发</span>
</div>`;

// 只拆分明确提供的键位。文件名、链接说明和其他用户文本始终按原样显示。
function keycaps(chord){
  const combo=document.createElement('span');
  combo.className='keyCombo';
  const names={Control:'Ctrl',Escape:'Esc',Click:'单击',Space:'空格'};
  for(const part of chord.split(/\s*\+\s*/)){
    if(!part)continue;
    if(combo.childElementCount)combo.append(' + ');
    const key=document.createElement('kbd');
    key.textContent=names[part]||part;
    combo.append(key);
  }
  return combo;
}
function keyHTML(chord){return keycaps(chord).outerHTML}

function hintShortcut(owner){
  const {shortcut,tipKeys}=owner.dataset;
  if(shortcut)return shortcuts.label(shortcut);
  if(tipKeys==='source')return typeof docSettings==='undefined'?'Alt+Click':docSettings.get('source');
  return tipKeys||owner.getAttribute('aria-keyshortcuts')||'';
}

// 图标复用无障碍名称，其余提示由 data-tip 显式指定，不读取正文、账号或密码。
function bindHoverHints(hint){
  const caption=hint.querySelector('.hintLabel'),detail=hint.querySelector('.hintDetail');
  const selector='[data-tip],button.icon[aria-label]';
  const firstDelay=180,nextDelay=55;
  let owner,timer,quickUntil=0;
  // 列表按需重绘，指针未移动时原按钮也可能已被卸载。
  const visibility=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.target===owner&&!e.isIntersecting))hide();
  });
  const changes=new MutationObserver(show);
  function hide(continueHover=false){
    if(!continueHover)quickUntil=0;
    if(!owner)return;
    const previous=owner;
    owner=null;
    clearTimeout(timer);
    // 划过时只取消等待。真正看过提示后，短时间内查看相邻按钮才加速。
    if(hint.getAttribute('aria-hidden')==='true')return;
    if(continueHover)quickUntil=performance.now()+420;
    visibility.disconnect();
    changes.disconnect();
    if(previous.getAttribute('aria-describedby')===hint.id)previous.removeAttribute('aria-describedby');
    hint.setAttribute('aria-hidden','true');
  }
  function show(){
    if(!owner?.isConnected||!owner.matches(':hover'))return hide();
    const label=owner.getAttribute('aria-label');
    const text=owner.dataset.tip||label;
    if(!text)return hide();
    const shortcut=hintShortcut(owner);
    hint.classList.toggle('compact',owner.id==='storage');
    if(caption.textContent!==text)caption.textContent=text;
    detail.replaceChildren();
    if(shortcut)detail.append(keycaps(shortcut));
    if(owner.dataset.tipAction)detail.append(owner.dataset.tipAction);

    const rect=owner.getBoundingClientRect(),gap=7,margin=10;
    const width=hint.offsetWidth,height=hint.offsetHeight;
    const clamp=(x,max)=>Math.max(margin,Math.min(x,max-margin));
    const above=rect.top>=height+gap+margin;
    const x=Math.round(clamp(rect.left+(rect.width-width)/2,innerWidth-width));
    const y=Math.round(clamp(above?rect.top-height-gap:rect.bottom+gap,innerHeight-height));
    hint.style.transform=`translate(${x}px,${y}px)`;
    hint.setAttribute('aria-hidden','false');
    if((text!==label||owner.dataset.tipAction)&&!owner.hasAttribute('aria-describedby'))owner.setAttribute('aria-describedby',hint.id);
    visibility.observe(owner);
    changes.observe(owner,{attributeFilter:['aria-label','data-tip','aria-keyshortcuts','data-shortcut','data-tip-keys','data-tip-action']});
  }
  root.addEventListener('pointerover',e=>{
    if(e.pointerType==='touch'||e.buttons)return;
    const next=e.target.closest(selector);
    if(!next||next===owner||next.contains(e.relatedTarget))return;
    hide(true);
    owner=next;
    timer=setTimeout(show,performance.now()<quickUntil?nextDelay:firstDelay);
  });
  root.addEventListener('pointerout',e=>{
    if(owner&&!owner.contains(e.relatedTarget))hide(!!e.relatedTarget);
  });
  for(const event of ['pointerdown','pointercancel','keydown','scroll','resize','blur'])
    window.addEventListener(event,()=>hide(),true);
  return hide;
}

function bindFeedback(){
  const toastBox=$('#toast'),hoverHint=$('#hoverHint'),locate=$('#locate');
  const hideHoverHint=bindHoverHints(hoverHint);
  let toastHandle;
  function hideToast(){
    clearTimeout(toastHandle);
    toastBox.inert=true;
    locate.onclick=null;
  }
  // 模态框会屏蔽外部控件。提示跟随当前界面，始终脱离文档流。
  function syncFeedbackHost(){
    const host=photos.viewer.open?photos.viewer:modal.open?modal:root;
    if(toastBox.parentNode===host)return;
    hideToast();
    hideHoverHint();
    host.append(hoverHint,toastBox);
  }
  function toast(text,canUndo=false,item){
    syncFeedbackHost();
    clearTimeout(toastHandle);
    $('#toast span').textContent=text;
    $('#undo').hidden=!canUndo;
    locate.hidden=!item;
    locate.onclick=item?()=>{
      hideToast();
      if(item.state!=='open'||!current().items.includes(item))return;
      folded.delete(item.priority);
      if(view!=='pool'||selected||$search.value||root.classList.contains('searching'))go('pool');
      else if(!listRenderer.findRow(item.id))paintList();
      listRenderer.reveal(item,true);
    }:null;
    toastBox.inert=false;
    toastHandle=setTimeout(hideToast,item?3000:canUndo||text.length>15?2200:1300);
  }
  $('#undo').onclick=undoHistory.undo;
  modal.addEventListener('pointerdown',e=>{
    if(!toastBox.contains(e.target))hideToast();
  });
  return {toast,hideToast,syncFeedbackHost};
}
